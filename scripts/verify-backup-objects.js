#!/usr/bin/env node

"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");

const STORAGE_KEY_PATTERN =
  /^(resources|lost-items|profiles)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:-[0-9a-f]{16}-[a-z0-9._-]+)?\.[a-z0-9]{1,10}$/i;

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function verifyBackupObjects(storageRoot, manifestPath) {
  const rootInfo = await fs.promises.lstat(storageRoot);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new Error("Restored private storage root is not a regular directory.");
  }
  const root = await fs.promises.realpath(storageRoot);
  const manifest = JSON.parse(await fs.promises.readFile(manifestPath, "utf8"));
  if (manifest.objects === undefined) {
    return null;
  }
  if (!Array.isArray(manifest.objects)) {
    throw new Error("Backup manifest has an invalid private object inventory.");
  }

  for (const object of manifest.objects) {
    if (
      typeof object.storageKey !== "string" ||
      !STORAGE_KEY_PATTERN.test(object.storageKey) ||
      !/^[a-f0-9]{64}$/i.test(object.sha256) ||
      !Number.isSafeInteger(object.sizeBytes)
    ) {
      throw new Error("Backup manifest contains an invalid private object entry.");
    }

    const target = path.join(root, ...object.storageKey.split("/"));
    const targetInfo = await fs.promises.lstat(target);
    if (!targetInfo.isFile() || targetInfo.isSymbolicLink()) {
      throw new Error("A restored private object is not a regular file.");
    }
    const realTarget = await fs.promises.realpath(target);
    if (!realTarget.startsWith(`${root}${path.sep}`)) {
      throw new Error("A restored private object escaped its storage root.");
    }
    if (
      targetInfo.size !== object.sizeBytes ||
      (await hashFile(target)) !== object.sha256.toLowerCase()
    ) {
      throw new Error("A restored private object failed checksum verification.");
    }
  }

  return manifest.objects.length;
}

module.exports = { verifyBackupObjects };

if (require.main === module) {
  if (process.argv.length !== 4) {
    console.error(
      "Usage: node scripts/verify-backup-objects.js <storage-root> <manifest.json>",
    );
    process.exitCode = 2;
  } else {
    verifyBackupObjects(process.argv[2], process.argv[3])
      .then((count) => {
        if (count === null) {
          console.log("Legacy backup has no per-object inventory to verify.");
        } else {
          console.log(`Verified ${count} restored private objects.`);
        }
      })
      .catch(() => {
        console.error("Restored private object verification failed.");
        process.exitCode = 1;
      });
  }
}
