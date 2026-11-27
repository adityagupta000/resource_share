/** @jest-environment node */

import { mkdtemp, mkdir, rm, symlink, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import type { PrivateFileAsset } from "@/lib/storage/assets";

const FILE_ID = "00000000-0000-4000-8000-000000000001";

describe("private file streaming", () => {
  let root: string;
  const originalStorageRoot = process.env.UPLOAD_STORAGE_DIR;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "campus-private-stream-"));
    process.env.UPLOAD_STORAGE_DIR = root;
    jest.resetModules();
  });

  afterEach(async () => {
    if (originalStorageRoot === undefined) {
      delete process.env.UPLOAD_STORAGE_DIR;
    } else {
      process.env.UPLOAD_STORAGE_DIR = originalStorageRoot;
    }
    await rm(root, { recursive: true, force: true });
  });

  it("streams only the requested byte range with private cache headers", async () => {
    const storageKey = "resources/00000000-0000-4000-8000-000000000002.pdf";
    await mkdir(path.join(root, "resources"));
    await writeFile(path.join(root, storageKey), "0123456789");
    const { servePrivateFile } = await import("@/lib/storage/server");
    const file: PrivateFileAsset = {
      id: FILE_ID,
      owner_id: "00000000-0000-4000-8000-000000000003",
      purpose: "resource",
      storage_key: storageKey,
      original_name: "lecture notes.pdf",
      content_type: "application/pdf",
      size_bytes: 10,
      sha256: "a".repeat(64),
      status: "active",
      resource_id: "00000000-0000-4000-8000-000000000004",
      lost_item_id: null,
    };

    const response = await servePrivateFile(file, {
      headers: new Headers({ range: "bytes=2-5" }),
    });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-disposition")).toContain("lecture_notes.pdf");
    expect(await response.text()).toBe("2345");
  });

  it("serves an image and rejects an unsatisfiable range", async () => {
    const storageKey = "lost-items/00000000-0000-4000-8000-000000000005.png";
    await mkdir(path.join(root, "lost-items"));
    await writeFile(path.join(root, storageKey), Buffer.from([1, 2, 3, 4]));
    const { servePrivateFile } = await import("@/lib/storage/server");
    const file: PrivateFileAsset = {
      id: FILE_ID,
      owner_id: "00000000-0000-4000-8000-000000000003",
      purpose: "lost_item",
      storage_key: storageKey,
      original_name: "item.png",
      content_type: "image/png",
      size_bytes: 4,
      sha256: "b".repeat(64),
      status: "active",
      resource_id: null,
      lost_item_id: "00000000-0000-4000-8000-000000000006",
    };

    const imageResponse = await servePrivateFile(file, {
      headers: new Headers(),
    });
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await imageResponse.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );

    const invalidRangeResponse = await servePrivateFile(file, {
      headers: new Headers({ range: "bytes=20-30" }),
    });
    expect(invalidRangeResponse.status).toBe(416);
    expect(invalidRangeResponse.headers.get("content-range")).toBe("bytes */4");
    expect(invalidRangeResponse.headers.get("cache-control")).toContain("no-store");
  });

  it("rejects traversal keys and refuses to follow a storage-category symlink", async () => {
    const { openPrivateFile } = await import("@/lib/storage/local");
    await expect(openPrivateFile("../secret.pdf")).rejects.toThrow(
      "Invalid private storage key",
    );

    const external = await mkdtemp(path.join(os.tmpdir(), "campus-private-outside-"));
    try {
      const filename = "00000000-0000-4000-8000-000000000007.pdf";
      await writeFile(path.join(external, filename), "synthetic");
      await symlink(
        external,
        path.join(root, "resources"),
        process.platform === "win32" ? "junction" : "dir",
      );
      await expect(
        openPrivateFile(`resources/${filename}`),
      ).rejects.toThrow("Private storage directory");
    } finally {
      await rm(external, { recursive: true, force: true });
    }
  });
});
