/** @jest-environment node */

import { createHash } from "crypto";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";

describe("restored private object verification", () => {
  let root: string;
  let storageRoot: string;
  let manifestPath: string;
  let verifyBackupObjects: (
    storageRoot: string,
    manifestPath: string,
  ) => Promise<number | null>;
  const storageKey =
    "resources/12345678-1234-1234-1234-123456789abc-0123456789abcdef-file.pdf";

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "campus-restore-verify-"));
    storageRoot = path.join(root, "uploads");
    manifestPath = path.join(root, "backup.manifest.json");
    await mkdir(path.dirname(path.join(storageRoot, storageKey)), {
      recursive: true,
    });
    ({ verifyBackupObjects } = require("../../scripts/verify-backup-objects"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("verifies the restored object inventory and SHA-256 values", async () => {
    const bytes = Buffer.from("synthetic private pdf bytes");
    await writeFile(path.join(storageRoot, storageKey), bytes);
    await writeFile(
      manifestPath,
      JSON.stringify({
        objects: [
          {
            storageKey,
            sizeBytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          },
        ],
      }),
    );

    await expect(
      verifyBackupObjects(storageRoot, manifestPath),
    ).resolves.toBe(1);
  });

  it("rejects a restored object whose bytes differ from the manifest", async () => {
    await writeFile(path.join(storageRoot, storageKey), "corrupted bytes");
    await writeFile(
      manifestPath,
      JSON.stringify({
        objects: [
          {
            storageKey,
            sizeBytes: 16,
            sha256: "0".repeat(64),
          },
        ],
      }),
    );

    await expect(
      verifyBackupObjects(storageRoot, manifestPath),
    ).rejects.toThrow(/checksum verification/i);
  });
});
