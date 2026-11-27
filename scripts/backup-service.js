#!/usr/bin/env node

const { spawn, execFile } = require("child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createGzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { getDirectDatabaseUrl } = require("./database-connection");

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
  uploadDir: process.env.UPLOAD_STORAGE_DIR || "/app/data/uploads",
};

function assertConfig() {
  if (!config.dbPassword) {
    throw new Error("DB_PASSWORD is required for backups.");
  }
  if (!Number.isInteger(config.retentionDays) || config.retentionDays < 1) {
    throw new Error("BACKUP_RETENTION_DAYS must be a positive integer.");
  }
  if (!fs.statSync(config.uploadDir).isDirectory()) {
    throw new Error(`Upload directory is unavailable: ${config.uploadDir}`);
  }
}

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function runPgDump(outputPath) {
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
    ],
    {
      env: { ...process.env, PGPASSWORD: config.dbPassword },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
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

function runTar(outputPath) {
  return new Promise((resolve, reject) => {
    execFile(
      "tar",
      ["-czf", outputPath, "-C", config.uploadDir, "."],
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

async function createBackup({ writePauseConfirmed = false } = {}) {
  if (!writePauseConfirmed) {
    throw new Error(
      "Stop the app and cron services before creating a paired backup, then confirm the write pause.",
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
    await runPgDump(partialPaths[0]);
    await runTar(partialPaths[1]);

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
  if (
    process.argv[2] !== "--once" ||
    process.argv[3] !== "--confirm-write-pause"
  ) {
    console.error(
      "Run with --once --confirm-write-pause only after stopping the app and cron services.",
    );
    process.exitCode = 1;
  } else {
    createBackup({ writePauseConfirmed: true })
      .then((manifest) => console.log(`Created backup set ${manifest.backupId}`))
      .catch((error) => {
        console.error("Backup failed:", error.message);
        process.exitCode = 1;
      });
  }
}
