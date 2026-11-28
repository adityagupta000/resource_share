#!/usr/bin/env node

const { spawn, execFile } = require("child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createGzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { Client } = require("pg");
const {
  getDirectDatabaseConfig,
  getDirectDatabaseUrl,
} = require("./database-connection");
const {
  downloadPrivateObjectToFile,
  getPrivateStorageConfig,
  validateStorageKey,
} = require("./private-object-storage");

const privateStorageEnvironment =
  process.env.UPLOAD_STORAGE_BACKEND === "s3"
    ? {
        ...process.env,
        S3_ACCESS_KEY_ID:
          process.env.S3_BACKUP_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID,
        S3_SECRET_ACCESS_KEY:
          process.env.S3_BACKUP_SECRET_ACCESS_KEY ||
          process.env.S3_SECRET_ACCESS_KEY,
      }
    : process.env;
const privateStorageConfig = getPrivateStorageConfig(privateStorageEnvironment);

const config = {
  backupDir: process.env.BACKUP_DIR || "/backups",
  retentionDays: Number.parseInt(process.env.BACKUP_RETENTION_DAYS || "30", 10),
  databaseDirectUrl: getDirectDatabaseUrl(),
  dbHost: process.env.DB_HOST || "db",
  dbPort: process.env.DB_PORT || "5432",
  dbUser:
    process.env.DB_BACKUP_USER ||
    process.env.DB_USER ||
    "campusconnect_backup_login",
  dbName: process.env.DB_NAME || "campusconnect_demo",
  dbPassword: process.env.DB_BACKUP_PASSWORD || process.env.DB_PASSWORD,
  expectedNeonBranchId: process.env.EXPECTED_NEON_BRANCH_ID,
  privateStorage: privateStorageConfig,
};

function assertConfig() {
  if (!config.dbPassword) {
    throw new Error("DB_PASSWORD is required for backups.");
  }
  if (!Number.isInteger(config.retentionDays) || config.retentionDays < 1) {
    throw new Error("BACKUP_RETENTION_DAYS must be a positive integer.");
  }
  if (
    config.privateStorage.backend === "local" &&
    !fs.statSync(config.privateStorage.root).isDirectory()
  ) {
    throw new Error(
      `Upload directory is unavailable: ${config.privateStorage.root}`,
    );
  }
}

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function runPgDumpWithSnapshot(outputPath, snapshotId) {
  const child = spawn(
    "pg_dump",
    [
      ...(config.databaseDirectUrl
        ? ["--dbname", config.databaseDirectUrl]
        : [
            "-h",
            config.dbHost,
            "-p",
            config.dbPort,
            "-d",
            config.dbName,
          ]),
      "-U",
      config.dbUser,
      "--no-owner",
      "--no-acl",
      "--enable-row-security",
      ...(snapshotId ? [`--snapshot=${snapshotId}`] : []),
    ],
    {
      env: { ...process.env, PGPASSWORD: config.dbPassword },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (child.stderr) {
    child.stderr.resume();
  }
  const exit = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `pg_dump failed (exit ${code === null ? "null" : code}, signal ${signal || "none"}).`,
          ),
        );
      }
    });
  });

  try {
    await Promise.all([
      pipeline(child.stdout, createGzip(), fs.createWriteStream(outputPath, { flags: "wx" })),
      exit,
    ]);
  } catch (error) {
    child.kill("SIGTERM");
    await exit.catch(() => undefined);
    throw error;
  }
}

function getSnapshotDatabaseConfig() {
  const directConfig = getDirectDatabaseConfig(
    {
      ...process.env,
      DATABASE_DIRECT_URL: config.databaseDirectUrl,
      DB_BACKUP_USER: config.dbUser,
      DB_BACKUP_PASSWORD: config.dbPassword,
    },
    "DB_BACKUP_USER",
    "DB_BACKUP_PASSWORD",
  );
  if (directConfig) {
    return directConfig;
  }

  return {
    host: config.dbHost,
    port: Number(config.dbPort),
    database: config.dbName,
    user: config.dbUser,
    password: config.dbPassword,
  };
}

async function createDatabaseSnapshot(outputPath) {
  const client = new Client(getSnapshotDatabaseConfig());
  let transactionOpen = false;
  let objectRows;
  let failure;

  try {
    await client.connect();
    if (config.expectedNeonBranchId) {
      const branchResult = await client.query(
        "SELECT current_setting('neon.branch_id', true) AS branch_id",
      );
      if (branchResult.rows?.[0]?.branch_id !== config.expectedNeonBranchId) {
        throw new Error(
          "Connected Neon branch does not match the configured target.",
        );
      }
    }
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionOpen = true;
    const snapshotResult = await client.query(
      "SELECT pg_export_snapshot() AS snapshot_id",
    );
    const objectResult = await client.query(
      `SELECT storage_key, sha256, size_bytes::text AS size_bytes
       FROM public.file_assets
       ORDER BY storage_key`,
    );
    objectRows = objectResult.rows;
    await runPgDumpWithSnapshot(
      outputPath,
      snapshotResult.rows[0].snapshot_id,
    );
    await client.query("COMMIT");
    transactionOpen = false;
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        failure = new AggregateError(
          [error, rollbackError],
          "Database snapshot failed and could not be rolled back.",
        );
      }
    }
    failure = failure || error;
  }

  try {
    await client.end();
  } catch (closeError) {
    failure = failure
      ? new AggregateError(
          [failure, closeError],
          "Database snapshot and connection close both failed.",
        )
      : closeError;
  }

  if (failure) {
    throw failure;
  }
  return objectRows;
}

async function runTar(outputPath, objects) {
  return (async () => {
    let sourceDir = config.privateStorage.root;
    let temporaryDir;
    let emptyDirectory;
    const listPath = path.join(
      require("node:os").tmpdir(),
      `campusconnect-backup-${crypto.randomUUID()}.files`,
    );
    try {
      if (config.privateStorage.backend === "s3") {
        temporaryDir = await fs.promises.mkdtemp(
          path.join(require("node:os").tmpdir(), "campusconnect-s3-backup-"),
        );
        sourceDir = temporaryDir;
      }

      const objectManifest = [];
      for (const object of objects) {
        const key = validateStorageKey(object.storage_key);
        const target = path.join(sourceDir, ...key.split("/"));
        await fs.promises.mkdir(path.dirname(target), { recursive: true });

        if (config.privateStorage.backend === "s3") {
          await downloadPrivateObjectToFile(
            key,
            target,
            config.privateStorage,
          );
        }

        const fileInfo = await fs.promises.stat(target);
        const sha256 = await hashFile(target);
        const expectedSha256 = String(object.sha256).trim().toLowerCase();
        const expectedSize = Number(object.size_bytes);
        if (
          !/^[a-f0-9]{64}$/.test(expectedSha256) ||
          !Number.isSafeInteger(expectedSize) ||
          fileInfo.size !== expectedSize ||
          sha256 !== expectedSha256
        ) {
          throw new Error(
            "A private object changed or failed verification during backup.",
          );
        }
        objectManifest.push({
          storageKey: key,
          sizeBytes: fileInfo.size,
          sha256,
        });
      }

      let tarSourceDir = sourceDir;
      const tarArgs = ["-czf", outputPath, "-C"];
      if (objects.length === 0) {
        emptyDirectory = await fs.promises.mkdtemp(
          path.join(require("node:os").tmpdir(), "campusconnect-empty-backup-"),
        );
        tarSourceDir = emptyDirectory;
        await fs.promises.writeFile(listPath, ".", {
          encoding: "utf8",
          flag: "wx",
        });
      } else {
        await fs.promises.writeFile(
          listPath,
          `${objects
            .map((object) => validateStorageKey(object.storage_key))
            .join("\n")}\n`,
          { encoding: "utf8", flag: "wx" },
        );
      }
      tarArgs.push(tarSourceDir, "-T", listPath);
      await new Promise((resolve, reject) => {
        execFile(
          "tar",
          tarArgs,
          { windowsHide: true },
          (error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          },
        );
      });
      return objectManifest;
    } finally {
      await fs.promises.rm(listPath, { force: true });
      if (temporaryDir) {
        await fs.promises.rm(temporaryDir, { recursive: true, force: true });
      }
      if (emptyDirectory) {
        await fs.promises.rm(emptyDirectory, { recursive: true, force: true });
      }
    }
  })();
}

function readCompleteBackupSets() {
  return fs
    .readdirSync(config.backupDir)
    .filter((name) => /^backup_.+\.manifest\.json$/.test(name))
    .flatMap((manifestName) => {
      const manifestPath = path.join(config.backupDir, manifestName);
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        const expectedDatabase = `${manifest.backupId}.sql.gz`;
        const expectedUploads = `${manifest.backupId}.uploads.tar.gz`;
        if (
          manifestName !== `${manifest.backupId}.manifest.json` ||
          manifest.database?.filename !== expectedDatabase ||
          manifest.uploads?.filename !== expectedUploads ||
          !fs.existsSync(path.join(config.backupDir, expectedDatabase)) ||
          !fs.existsSync(path.join(config.backupDir, expectedUploads))
        ) {
          return [];
        }

        const createdAt = Date.parse(manifest.createdAt);
        if (!Number.isFinite(createdAt)) {
          return [];
        }
        return [
          {
            backupId: manifest.backupId,
            createdAt,
            files: [expectedDatabase, expectedUploads, manifestName],
          },
        ];
      } catch (error) {
        console.warn(`Skipping incomplete backup manifest ${manifestName}: ${error.message}`);
        return [];
      }
    });
}

function cleanupOldBackups(now = Date.now()) {
  const cutoff = now - config.retentionDays * 24 * 60 * 60 * 1000;
  const expiredSets = readCompleteBackupSets().filter(
    (backup) => backup.createdAt < cutoff,
  );

  for (const backup of expiredSets) {
    for (const filename of backup.files) {
      fs.unlinkSync(path.join(config.backupDir, filename));
    }
    console.log(`Removed expired backup set ${backup.backupId}`);
  }

  return expiredSets.length;
}

async function createBackup({
  writePauseConfirmed = false,
  onlineSnapshot = false,
} = {}) {
  if (!writePauseConfirmed && !onlineSnapshot) {
    throw new Error(
      "Use an online snapshot or stop app and cron services before creating a paired backup.",
    );
  }
  if (onlineSnapshot && !config.databaseDirectUrl) {
    throw new Error(
      "DATABASE_DIRECT_URL is required for an online paired backup.",
    );
  }
  if (config.databaseDirectUrl && !config.expectedNeonBranchId) {
    throw new Error(
      "EXPECTED_NEON_BRANCH_ID is required for a hosted backup.",
    );
  }

  fs.mkdirSync(config.backupDir, { recursive: true });
  assertConfig();

  const backupId = `backup_${new Date().toISOString().replace(/[:.]/g, "-")}_${crypto.randomUUID()}`;
  const databaseFilename = `${backupId}.sql.gz`;
  const uploadsFilename = `${backupId}.uploads.tar.gz`;
  const manifestFilename = `${backupId}.manifest.json`;
  const databasePath = path.join(config.backupDir, databaseFilename);
  const uploadsPath = path.join(config.backupDir, uploadsFilename);
  const manifestPath = path.join(config.backupDir, manifestFilename);
  const partialPaths = [
    `${databasePath}.partial`,
    `${uploadsPath}.partial`,
    `${manifestPath}.partial`,
  ];
  let published = false;

  try {
    const objects = await createDatabaseSnapshot(partialPaths[0]);
    const objectManifest = await runTar(partialPaths[1], objects);

    const manifest = {
      backupId,
      database: {
        filename: databaseFilename,
        sha256: await hashFile(partialPaths[0]),
      },
      uploads: {
        filename: uploadsFilename,
        sha256: await hashFile(partialPaths[1]),
      },
      objects: objectManifest,
      createdAt: new Date().toISOString(),
    };

    fs.writeFileSync(partialPaths[2], JSON.stringify(manifest, null, 2), {
      encoding: "utf8",
      flag: "wx",
    });
    fs.renameSync(partialPaths[0], databasePath);
    fs.renameSync(partialPaths[1], uploadsPath);
    fs.renameSync(partialPaths[2], manifestPath);
    published = true;

    cleanupOldBackups();
    return manifest;
  } catch (error) {
    for (const partialPath of partialPaths) {
      fs.rmSync(partialPath, { force: true });
    }
    if (!published) {
      for (const finalPath of [databasePath, uploadsPath, manifestPath]) {
        fs.rmSync(finalPath, { force: true });
      }
    }
    throw error;
  }
}

function listBackups() {
  const backups = readCompleteBackupSets().sort(
    (left, right) => right.createdAt - left.createdAt,
  );
  console.log(`Complete backup sets: ${backups.length}`);
  for (const backup of backups.slice(0, 5)) {
    console.log(`  - ${backup.backupId}`);
  }
}

module.exports = { createBackup, cleanupOldBackups, listBackups };

if (require.main === module) {
  const onlineSnapshot = process.argv[3] === "--online-snapshot";
  const writePauseConfirmed =
    process.argv[3] === "--confirm-write-pause";
  if (
    process.argv[2] !== "--once" ||
    process.argv.length !== 4 ||
    (!onlineSnapshot && !writePauseConfirmed)
  ) {
    console.error(
      "Run with --once --online-snapshot or --once --confirm-write-pause after stopping app and cron services.",
    );
    process.exitCode = 1;
  } else {
    createBackup({ writePauseConfirmed, onlineSnapshot })
      .then((manifest) => console.log(`Created backup set ${manifest.backupId}`))
      .catch(() => {
        console.error("Backup failed; details withheld from the job log.");
        process.exitCode = 1;
      });
  }
}
