#!/usr/bin/env node

const { createHash, randomUUID } = require("crypto");
const { createReadStream } = require("fs");
const { constants: fsConstants } = require("fs");
const fs = require("fs/promises");
const path = require("path");
const { Client } = require("pg");
const { getDirectDatabaseConfig } = require("./database-connection");
const {
  deletePrivateObject,
  getPrivateStorageConfig,
  putPrivateObject,
} = require("./private-object-storage");

const STORAGE_CATEGORIES = {
  resources: "resource",
  "lost-items": "lost_item",
  profiles: "profile",
};
const MIME_TYPES = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".txt": "text/plain",
};

function samePath(left, right) {
  const normalizedLeft = path.normalize(left);
  const normalizedRight = path.normalize(right);
  return process.platform === "win32"
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function getLegacyFilePath(reference) {
  if (typeof reference !== "string") {
    return null;
  }

  let pathname;
  try {
    pathname = new URL(reference, "http://localhost").pathname;
  } catch {
    return null;
  }
  const rawSegments = pathname.split("/");
  if (rawSegments.length !== 5 || rawSegments[1] !== "uploads") {
    return null;
  }

  let [, , category, ownerId, filename] = rawSegments;
  try {
    category = decodeURIComponent(category);
    ownerId = decodeURIComponent(ownerId);
    filename = decodeURIComponent(filename);
  } catch {
    return null;
  }
  if (
    !Object.prototype.hasOwnProperty.call(STORAGE_CATEGORIES, category) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId) ||
    filename === "." ||
    filename === ".." ||
    /[\\/\0]/.test(filename)
  ) {
    return null;
  }

  const extension = path.extname(filename).toLowerCase();
  if (!MIME_TYPES[extension]) {
    return null;
  }
  return { category, ownerId, filename, extension };
}

async function assertRegularPath(root, category, ownerId, filename) {
  const rootInfo = await fs.lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new Error("Storage root is not a regular directory");
  }
  const rootRealPath = await fs.realpath(root);
  if (!samePath(rootRealPath, root)) {
    throw new Error("Storage root resolves through a symbolic link");
  }
  const categoryPath = path.join(root, category);
  const ownerPath = path.join(categoryPath, ownerId);
  const sourcePath = path.join(ownerPath, filename);
  for (const directory of [categoryPath, ownerPath]) {
    const info = await fs.lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("Legacy storage directory is not a regular directory");
    }
    const realDirectory = await fs.realpath(directory);
    if (!realDirectory.startsWith(`${rootRealPath}${path.sep}`)) {
      throw new Error("Legacy storage directory escaped its root");
    }
  }
  const sourceInfo = await fs.lstat(sourcePath);
  if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink() || sourceInfo.size <= 0) {
    throw new Error("Legacy storage object is not a nonempty regular file");
  }
  const sourceRealPath = await fs.realpath(sourcePath);
  if (!sourceRealPath.startsWith(`${rootRealPath}${path.sep}`)) {
    throw new Error("Legacy storage object escaped its root");
  }
  return { sourcePath, size: sourceInfo.size };
}

async function checksumFile(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

async function migrateOne(client, record, sourceRoot, storageConfig) {
  if (typeof storageConfig === "string") {
    storageConfig = {
      backend: "local",
      root: path.resolve(storageConfig),
    };
  }
  const legacy = getLegacyFilePath(record.reference);
  if (!legacy || legacy.ownerId !== record.owner_id) {
    throw new Error("Legacy reference is invalid or does not match its owner");
  }

  const source = await assertRegularPath(
    sourceRoot,
    legacy.category,
    legacy.ownerId,
    legacy.filename,
  );
  const sha256 = await checksumFile(source.sourcePath);
  const id = randomUUID();
  const storageKey = `${legacy.category}/${id}${legacy.extension}`;
  const targetPath =
    storageConfig.backend === "local"
      ? path.join(storageConfig.root, storageKey)
      : null;
  let stored = false;
  try {
    if (storageConfig.backend === "s3") {
      const bytes = await fs.readFile(source.sourcePath);
      if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
        throw new Error("Source object checksum changed during migration");
      }
      await putPrivateObject(
        storageKey,
        bytes,
        MIME_TYPES[legacy.extension],
        storageConfig,
      );
    } else {
      const targetCategoryPath = path.join(storageConfig.root, legacy.category);
      await fs.mkdir(storageConfig.root, { recursive: true, mode: 0o700 });
      await fs.mkdir(targetCategoryPath, { recursive: true, mode: 0o700 });
      const storageRootInfo = await fs.lstat(storageConfig.root);
      const targetInfo = await fs.lstat(targetCategoryPath);
      if (
        !storageRootInfo.isDirectory() ||
        storageRootInfo.isSymbolicLink() ||
        !targetInfo.isDirectory() ||
        targetInfo.isSymbolicLink()
      ) {
        throw new Error("Private storage category is not a regular directory");
      }
      const storageRootRealPath = await fs.realpath(storageConfig.root);
      if (
        !samePath(storageRootRealPath, storageConfig.root) ||
        !samePath(
          await fs.realpath(targetCategoryPath),
          path.join(storageRootRealPath, legacy.category),
        )
      ) {
        throw new Error("Private storage category escaped its root");
      }
      await fs.copyFile(source.sourcePath, targetPath, fsConstants.COPYFILE_EXCL);
      await fs.chmod(targetPath, 0o600);
      if ((await checksumFile(targetPath)) !== sha256) {
        throw new Error("Copied object checksum mismatch");
      }
    }
    stored = true;

    await client.query("BEGIN");
    await client.query(
      `INSERT INTO public.file_assets
       (id, owner_id, purpose, storage_key, original_name, content_type,
        size_bytes, sha256, status, resource_id, lost_item_id, legacy_reference)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9, $10, $11)`,
      [
        id,
        record.owner_id,
        STORAGE_CATEGORIES[legacy.category],
        storageKey,
        typeof record.original_name === "string" && record.original_name.trim()
          ? record.original_name
          : legacy.filename,
        MIME_TYPES[legacy.extension],
        source.size,
        sha256,
        record.kind === "resource" ? record.record_id : null,
        record.kind === "lost_item" ? record.record_id : null,
        record.reference,
      ],
    );

    let updateResult;
    if (record.kind === "resource") {
      updateResult = await client.query(
        "UPDATE public.resources SET file_url = $1 WHERE id = $2 AND file_url = $3",
        [`/api/files/${id}`, record.record_id, record.reference],
      );
    } else if (record.kind === "lost_item") {
      updateResult = await client.query(
        "UPDATE public.lost_items SET item_image_url = $1 WHERE id = $2 AND item_image_url = $3",
        [`/api/files/${id}`, record.record_id, record.reference],
      );
    } else {
      updateResult = await client.query(
        "UPDATE public.profiles SET profile_picture = $1 WHERE id = $2 AND profile_picture = $3",
        [`/api/files/${id}`, record.record_id, record.reference],
      );
    }
    if (updateResult.rowCount !== 1) {
      throw new Error("Database reference changed during migration");
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    const cleanupErrors = [];
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      cleanupErrors.push(rollbackError);
    }
    if (stored) {
      if (storageConfig.backend === "s3") {
        try {
          await deletePrivateObject(storageKey, storageConfig);
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError);
        }
      } else {
        try {
          await fs.unlink(targetPath);
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError);
        }
      }
    }
    if (cleanupErrors.length > 0) {
      throw new AggregateError(
        [error, ...cleanupErrors],
        "Private upload migration failed and compensation was incomplete",
      );
    }
    throw error;
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const backupVerified = process.argv.includes("--backup-verified");
  if (apply && !backupVerified) {
    console.error("Apply mode requires --backup-verified after a verified database and upload backup.");
    process.exitCode = 2;
    return;
  }

  const sourceRoot = path.resolve(
    process.env.LEGACY_UPLOAD_STORAGE_DIR ||
      process.env.UPLOAD_STORAGE_DIR ||
      path.join(process.cwd(), "public", "uploads"),
  );
  const storageConfig = getPrivateStorageConfig();
  const directConfig = getDirectDatabaseConfig(
    process.env,
    "DB_OWNER",
    "DB_OWNER_PASSWORD",
  );
  const client = new Client(
    directConfig || {
      host: process.env.DB_HOST || "localhost",
      port: Number.parseInt(process.env.DB_PORT || "5432", 10),
      database: process.env.DB_NAME || "campusconnect",
      user: process.env.DB_USER || "campusconnect",
      password: process.env.DB_PASSWORD,
    },
  );

  await client.connect();
  try {
    const records = await client.query(
      `SELECT 'resource' AS kind, id AS record_id, uploaded_by AS owner_id,
              file_url AS reference, file_name AS original_name
         FROM public.resources WHERE file_url LIKE '%/uploads/%'
       UNION ALL
       SELECT 'lost_item', id, user_id, item_image_url, NULL
         FROM public.lost_items WHERE item_image_url LIKE '%/uploads/%'
       UNION ALL
       SELECT 'profile', id, id, profile_picture, NULL
         FROM public.profiles WHERE profile_picture LIKE '%/uploads/%'`,
    );
    let eligible = 0;
    let migrated = 0;
    let rejected = 0;
    for (const record of records.rows) {
      try {
        const legacy = getLegacyFilePath(record.reference);
        if (!legacy || legacy.ownerId !== record.owner_id) {
          rejected += 1;
          continue;
        }
        const source = await assertRegularPath(
          sourceRoot,
          legacy.category,
          legacy.ownerId,
          legacy.filename,
        );
        await checksumFile(source.sourcePath);
        eligible += 1;
        if (apply) {
          await migrateOne(client, record, sourceRoot, storageConfig);
          migrated += 1;
        }
      } catch {
        rejected += 1;
      }
    }

    console.log(JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      totalLegacyReferences: records.rowCount,
      eligible,
      migrated,
      rejected,
      originalsRetained: true,
    }));
    if (rejected > 0) {
      process.exitCode = 2;
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    const code =
      error && typeof error === "object" && /^[A-Za-z0-9_-]{1,32}$/.test(error.code || "")
        ? error.code
        : "MIGRATION_FAILED";
    console.error(JSON.stringify({ event: "private_upload_migration_failed", code }));
    process.exitCode = 1;
  });
}

module.exports = { assertRegularPath, getLegacyFilePath, migrateOne };
