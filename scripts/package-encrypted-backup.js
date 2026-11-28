#!/usr/bin/env node

"use strict";

const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pipeline } = require("node:stream/promises");

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function validateBackupSet(manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const backupId = manifest.backupId;
  if (!/^backup_[a-zA-Z0-9_-]+$/.test(backupId || "")) {
    throw new Error("Backup manifest contains an invalid backup ID.");
  }

  const expectedFiles = {
    database: `${backupId}.sql.gz`,
    uploads: `${backupId}.uploads.tar.gz`,
    manifest: `${backupId}.manifest.json`,
  };
  if (path.basename(manifestPath) !== expectedFiles.manifest) {
    throw new Error("Backup manifest filename does not match its backup ID.");
  }

  for (const section of ["database", "uploads"]) {
    const filename = expectedFiles[section];
    const file = path.join(path.dirname(manifestPath), filename);
    if (
      manifest[section]?.filename !== filename ||
      !fs.statSync(file).isFile() ||
      (await hashFile(file)) !== manifest[section].sha256
    ) {
      throw new Error("Backup set is incomplete or failed checksum verification.");
    }
  }

  return { backupId, files: Object.values(expectedFiles) };
}

async function packageEncryptedBackup(
  manifestPath,
  outputDir,
  recipient = process.env.AGE_RECIPIENT,
) {
  if (!recipient) {
    throw new Error("AGE_RECIPIENT is required.");
  }

  const { backupId, files } = await validateBackupSet(manifestPath);
  const backupDir = path.dirname(manifestPath);
  await fs.promises.mkdir(outputDir, { recursive: true, mode: 0o700 });
  const encryptedName = `${backupId}.tar.gz.age`;
  const encryptedPath = path.join(outputDir, encryptedName);
  const encryptedPartial = `${encryptedPath}.partial`;
  const checksumPath = `${encryptedPath}.sha256`;
  const checksumPartial = `${checksumPath}.partial`;
  const staging = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "campusconnect-encrypted-backup-"),
  );
  const bundlePath = path.join(staging, `${backupId}.tar.gz`);
  let published = false;

  try {
    await fs.promises.access(encryptedPath).then(
      () => {
        throw new Error("Encrypted backup already exists.");
      },
      (error) => {
        if (error.code !== "ENOENT") {
          throw error;
        }
      },
    );
    execFileSync(
      "tar",
      ["-czf", bundlePath, "-C", backupDir, ...files],
      { stdio: "ignore" },
    );
    execFileSync(
      "age",
      ["--recipient", recipient, "--output", encryptedPartial, bundlePath],
      { stdio: "ignore" },
    );
    await fs.promises.rename(encryptedPartial, encryptedPath);
    published = true;
    const checksum = await hashFile(encryptedPath);
    await fs.promises.writeFile(
      checksumPartial,
      `${checksum}  ${encryptedName}\n`,
      { encoding: "utf8", flag: "wx", mode: 0o600 },
    );
    await fs.promises.rename(checksumPartial, checksumPath);
    return {
      filename: encryptedName,
      bytes: (await fs.promises.stat(encryptedPath)).size,
      checksumFilename: path.basename(checksumPath),
    };
  } catch (error) {
    await fs.promises.rm(encryptedPartial, { force: true });
    await fs.promises.rm(checksumPartial, { force: true });
    if (published) {
      await fs.promises.rm(encryptedPath, { force: true });
      await fs.promises.rm(checksumPath, { force: true });
    }
    if (error && typeof error === "object" && error.code === "ENOENT") {
      throw new Error("Backup set is incomplete.");
    }
    throw error;
  } finally {
    await fs.promises.rm(staging, { recursive: true, force: true });
  }
}

module.exports = { packageEncryptedBackup, validateBackupSet };

if (require.main === module) {
  if (process.argv.length !== 4) {
    console.error(
      "Usage: node scripts/package-encrypted-backup.js <manifest.json> <output-dir>",
    );
    process.exitCode = 2;
  } else {
    packageEncryptedBackup(process.argv[2], process.argv[3])
      .then(({ filename, bytes }) => {
        console.log(`Encrypted backup ready: ${filename} (${bytes} bytes).`);
      })
      .catch(() => {
        console.error("Could not package and encrypt the backup set.");
        process.exitCode = 1;
      });
  }
}
