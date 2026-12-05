/** @jest-environment node */

import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "fs/promises";
import os from "os";
import path from "path";
import { deleteFile } from "@/lib/storage/local";
import { logger } from "@/lib/logger";
import { deletePrivateStorageFile } from "../../scripts/private-file-storage";

describe("private file cleanup", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "campus-private-files-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("deletes only an inventoried key under the configured category", async () => {
    const category = path.join(root, "resources");
    const filename = "00000000-0000-4000-8000-000000000001.pdf";
    await mkdir(category);
    await writeFile(path.join(category, filename), "test file");

    await deletePrivateStorageFile(`resources/${filename}`, root);

    await expect(readFile(path.join(category, filename))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("deletes generated upload keys as well as migrated UUID-only keys", async () => {
    const category = path.join(root, "resources");
    const filename =
      "00000000-0000-4000-8000-000000000004-0123456789abcdef-notes.pdf";
    await mkdir(category);
    await writeFile(path.join(category, filename), "test file");

    await deletePrivateStorageFile(`resources/${filename}`, root);

    await expect(readFile(path.join(category, filename))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("rejects traversal-shaped and absolute storage keys", async () => {
    await expect(
      deletePrivateStorageFile("../secret.txt", root),
    ).rejects.toThrow("Invalid private storage key");
    await expect(
      deletePrivateStorageFile("resources/../../secret.txt", root),
    ).rejects.toThrow("Invalid private storage key");
    await expect(
      deletePrivateStorageFile("resources\\secret.pdf", root),
    ).rejects.toThrow("Invalid private storage key");
  });

  it("treats a previously removed file as an idempotent retry", async () => {
    const filename = "00000000-0000-4000-8000-000000000002.pdf";
    await mkdir(path.join(root, "resources"));

    await expect(
      deletePrivateStorageFile(`resources/${filename}`, root),
    ).resolves.toBeUndefined();
  });

  it("fails closed when the configured storage root is missing", async () => {
    await expect(
      deletePrivateStorageFile(
        "resources/00000000-0000-4000-8000-000000000005.pdf",
        path.join(root, "missing"),
      ),
    ).rejects.toThrow("Private storage root is missing");
    await expect(
      deletePrivateStorageFile(
        "resources/00000000-0000-4000-8000-000000000005.pdf",
        undefined,
      ),
    ).rejects.toThrow("Private storage root is not configured");
  });

  it("redacts private paths and provider details from local delete logs", async () => {
    const marker = "synthetic-private-object-marker";
    const logError = jest.spyOn(logger, "error").mockImplementation(() => {});

    try {
      await deleteFile(`${marker}.pdf`);

      expect(logError).toHaveBeenCalledWith(
        "storage.local.delete_failed",
        expect.any(Error),
        expect.objectContaining({
          operation: "delete_private_file",
          stage: "unlink",
          errorCategory: "ENOENT",
        }),
      );
      const output = JSON.stringify(logError.mock.calls);
      expect(output).not.toContain(marker);
      expect(output).not.toContain("C:\\private");
    } finally {
      logError.mockRestore();
    }
  });

  it("refuses to follow a category symlink outside the storage root", async () => {
    const external = await mkdtemp(path.join(os.tmpdir(), "campus-private-outside-"));
    try {
      await symlink(
        external,
        path.join(root, "resources"),
        process.platform === "win32" ? "junction" : "dir",
      );
      await expect(
        deletePrivateStorageFile(
          "resources/00000000-0000-4000-8000-000000000003.pdf",
          root,
        ),
      ).rejects.toThrow("Private storage category");
    } finally {
      await rm(external, { recursive: true, force: true });
    }
  });
});
