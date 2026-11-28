/** @jest-environment node */

import { createHash } from "crypto";
import { mkdtemp, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";

describe("encrypted backup package validation", () => {
  let root: string;
  let manifestPath: string;
  let validateBackupSet: (manifestPath: string) => Promise<{
    backupId: string;
    files: string[];
  }>;
  const backupId = "backup_2026-11-28T13-53-40-000Z_12345678";
  const sql = Buffer.from("synthetic database archive");
  const uploads = Buffer.from("synthetic private objects archive");

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "campus-backup-package-"));
    manifestPath = path.join(root, `${backupId}.manifest.json`);
    await writeFile(path.join(root, `${backupId}.sql.gz`), sql);
    await writeFile(path.join(root, `${backupId}.uploads.tar.gz`), uploads);
    ({ validateBackupSet } = require("../../scripts/package-encrypted-backup"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("accepts only a complete paired set with matching archive checksums", async () => {
    await writeFile(
      manifestPath,
      JSON.stringify({
        backupId,
        database: {
          filename: `${backupId}.sql.gz`,
          sha256: createHash("sha256").update(sql).digest("hex"),
        },
        uploads: {
          filename: `${backupId}.uploads.tar.gz`,
          sha256: createHash("sha256").update(uploads).digest("hex"),
        },
      }),
    );

    await expect(validateBackupSet(manifestPath)).resolves.toEqual({
      backupId,
      files: [
        `${backupId}.sql.gz`,
        `${backupId}.uploads.tar.gz`,
        `${backupId}.manifest.json`,
      ],
    });
  });

  it("rejects a tampered archive before encryption or upload", async () => {
    await writeFile(
      manifestPath,
      JSON.stringify({
        backupId,
        database: {
          filename: `${backupId}.sql.gz`,
          sha256: "0".repeat(64),
        },
        uploads: {
          filename: `${backupId}.uploads.tar.gz`,
          sha256: createHash("sha256").update(uploads).digest("hex"),
        },
      }),
    );

    await expect(validateBackupSet(manifestPath)).rejects.toThrow(
      /checksum verification/i,
    );
  });
});
