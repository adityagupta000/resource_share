const fs = require("fs/promises");
const path = require("path");
const {
  deletePrivateObject,
} = require("./private-object-storage");

const STORAGE_KEY_PATTERN =
  /^(resources|lost-items|profiles)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-[0-9a-f]{16}-[a-z0-9._-]+)?\.[a-z0-9]{1,10}$/i;

function samePath(left, right) {
  const normalizedLeft = path.normalize(left);
  const normalizedRight = path.normalize(right);
  return process.platform === "win32"
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

async function deletePrivateStorageFile(storageKey, storageRoot) {
  if (typeof storageKey !== "string" || !STORAGE_KEY_PATTERN.test(storageKey)) {
    throw new Error("Invalid private storage key");
  }
  if (!storageRoot) {
    throw new Error("Private storage root is not configured");
  }

  const config =
    typeof storageRoot === "object"
      ? storageRoot
      : { backend: "local", root: storageRoot };
  if (config.backend === "s3") {
    await deletePrivateObject(storageKey, config);
    return;
  }
  const root = path.resolve(config.root);
  const [category, filename] = storageKey.split("/");
  const categoryPath = path.join(root, category);
  const filePath = path.join(categoryPath, filename);

  let rootInfo;
  try {
    rootInfo = await fs.lstat(root);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      throw new Error("Private storage root is missing");
    }
    throw error;
  }

  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new Error("Private storage root is not a regular directory");
  }

  let categoryInfo;
  try {
    categoryInfo = await fs.lstat(categoryPath);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  if (!categoryInfo.isDirectory() || categoryInfo.isSymbolicLink()) {
    throw new Error("Private storage category is not a regular directory");
  }
  const rootRealPath = await fs.realpath(root);
  const categoryRealPath = await fs.realpath(categoryPath);
  if (
    !samePath(rootRealPath, root) ||
    !samePath(categoryRealPath, path.join(rootRealPath, category))
  ) {
    throw new Error("Private storage category escaped its root");
  }

  let fileInfo;
  try {
    fileInfo = await fs.lstat(filePath);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) {
    throw new Error("Private storage target is not a regular file");
  }
  const fileRealPath = await fs.realpath(filePath);
  if (!fileRealPath.startsWith(`${categoryRealPath}${path.sep}`)) {
    throw new Error("Private storage target escaped its category");
  }

  await fs.unlink(filePath);
}

async function cleanupExpiredPrivateFiles(client, storageRoot, batchSize = 100) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
    throw new Error("Private file cleanup batch size is invalid");
  }

  await client.query("BEGIN");
  try {
    await client.query(
      `UPDATE public.file_assets AS f
       SET status = 'pending_deletion', expires_at = NULL
       WHERE f.purpose = 'lost_item'
         AND f.status = 'active'
         AND (
           f.lost_item_id IS NULL
           OR NOT EXISTS (
             SELECT 1
             FROM public.lost_items li
             WHERE li.id = f.lost_item_id
               AND li.item_image_url = ('/api/files/' || f.id::text)
           )
         )`,
    );

    const result = await client.query(
      `SELECT id, storage_key
       FROM public.file_assets
       WHERE status = 'pending_deletion'
          OR (status = 'temporary' AND expires_at <= NOW())
       ORDER BY created_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize],
    );
    const assetIds = [];
    for (const asset of result.rows) {
      await deletePrivateStorageFile(asset.storage_key, storageRoot);
      assetIds.push(asset.id);
    }

    if (assetIds.length > 0) {
      const deleted = await client.query(
        `DELETE FROM public.file_assets
         WHERE id = ANY($1::uuid[])
           AND (status = 'pending_deletion'
             OR (status = 'temporary' AND expires_at <= NOW()))`,
        [assetIds],
      );
      if (deleted.rowCount !== assetIds.length) {
        throw new Error("Private file cleanup inventory changed unexpectedly");
      }
    }

    await client.query("COMMIT");
    return assetIds.length;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Private file cleanup failed and its transaction could not be rolled back",
      );
    }
    throw error;
  }
}

module.exports = { cleanupExpiredPrivateFiles, deletePrivateStorageFile };
