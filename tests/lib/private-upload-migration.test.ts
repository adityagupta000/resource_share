/** @jest-environment node */

import { mkdtemp, mkdir, readFile, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import {
  assertRegularPath,
  getLegacyFilePath,
  migrateOne,
} from "../../scripts/migrate-private-uploads";

const OWNER_ID = "00000000-0000-4000-8000-000000000001";

describe("private upload migration helpers", () => {
  it("accepts only the known owner-scoped legacy URL layout", () => {
    expect(
      getLegacyFilePath(`/uploads/resources/${OWNER_ID}/course%20notes.pdf`),
    ).toEqual({
      category: "resources",
      ownerId: OWNER_ID,
      filename: "course notes.pdf",
      extension: ".pdf",
    });
    expect(
      getLegacyFilePath(`/uploads/resources/${OWNER_ID}/%2e%2e%2fsecret.pdf`),
    ).toBeNull();
    expect(
      getLegacyFilePath(`/uploads/resources/${OWNER_ID}/%5Csecret.pdf`),
    ).toBeNull();
  });

  it.each([
    `/uploads/resources/${OWNER_ID}/../secret.pdf`,
    `/uploads/resources/${OWNER_ID}/%2e%2e%2fsecret.pdf`,
    `/uploads/resources/${OWNER_ID}/%2f..%2fsecret.pdf`,
    `/uploads/resources/${OWNER_ID}/%5c..%5csecret.pdf`,
    `/uploads//resources/${OWNER_ID}/secret.pdf`,
    `/uploads/resources/${OWNER_ID}/secret.pdf/extra`,
    `/uploads/resources/${OWNER_ID}/secret%00.pdf`,
    `C:\\uploads\\resources\\${OWNER_ID}\\secret.pdf`,
  ])("rejects malformed or traversal-shaped legacy references: %s", (reference) => {
    expect(getLegacyFilePath(reference)).toBeNull();
  });

  it("copies verified bytes, records the new link, and retains the original", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "campus-upload-migrate-"));
    const sourceRoot = path.join(root, "legacy");
    const privateRoot = path.join(root, "private");
    const filename = "legacy-file-9ab3-course-notes.pdf";
    const sourceDirectory = path.join(sourceRoot, "resources", OWNER_ID);
    const sourcePath = path.join(sourceDirectory, filename);
    const content = Buffer.from("synthetic disposable PDF fixture");
    const query = jest.fn(async (sql: string, _parameters?: unknown[]) => {
      if (sql.startsWith("UPDATE")) {
        return { rowCount: 1 };
      }
      return { rowCount: null };
    });

    try {
      await mkdir(sourceDirectory, { recursive: true });
      await writeFile(sourcePath, content);
      const migrated = await migrateOne(
        { query },
        {
          kind: "resource",
          record_id: "00000000-0000-4000-8000-000000000010",
          owner_id: OWNER_ID,
          reference: `/uploads/resources/${OWNER_ID}/${filename}`,
          original_name: "Course Notes.pdf",
        },
        sourceRoot,
        privateRoot,
      );

      expect(migrated).toBe(true);
      expect(await readFile(sourcePath)).toEqual(content);
      const insertCall = query.mock.calls.find(([sql]) => sql.startsWith("INSERT"));
      expect(insertCall).toBeDefined();
      const insertParameters = insertCall?.[1] ?? [];
      expect(insertParameters[0]).toEqual(expect.any(String));
      expect(insertParameters[2]).toBe("resource");
      expect(insertParameters[4]).toBe("Course Notes.pdf");
      expect(insertParameters[5]).toBe("application/pdf");
      expect(insertParameters[6]).toBe(content.length);
      expect(insertParameters[8]).toBe("00000000-0000-4000-8000-000000000010");
      expect(insertParameters[10]).toBe(`/uploads/resources/${OWNER_ID}/${filename}`);
      expect(await readFile(path.join(privateRoot, insertParameters[3] as string))).toEqual(content);
      expect(query).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE public.resources"),
        expect.arrayContaining([`/api/files/${insertParameters[0]}`]),
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects a missing legacy object without modifying references", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "campus-upload-symlink-"));
    try {
      await mkdir(path.join(root, "resources"), { recursive: true });
      await expect(
        assertRegularPath(root, "resources", OWNER_ID, "missing.pdf"),
      ).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
