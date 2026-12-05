/** @jest-environment node */

import { createHash, randomUUID } from "crypto";
import { execFileSync } from "child_process";
import { mkdir, readFile, rm, unlink, writeFile } from "fs/promises";
import { Pool } from "pg";
import path from "path";
import { NextRequest } from "next/server";
jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
}));
import { generateJWT, getJWTExpirationDate, signOut } from "@/lib/auth/self-hosted";
import { closePool, query, transaction } from "@/lib/database/client";
import type { PrivateFileAsset } from "@/lib/storage/assets";
import { uploadPrivateFile, deletePrivateFile } from "@/lib/storage/local";
import { cleanupExpiredPrivateFiles } from "../../scripts/private-file-storage";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { GET as getSession } from "@/app/api/auth/session/route";
import { GET as getLostItem } from "@/app/api/lost-items/[id]/route";
import {
  GET as getResource,
  PATCH as updateResource,
} from "@/app/api/resources/[id]/route";
import { PATCH as updateProfile } from "@/app/api/profile/route";
import {
  DELETE as deleteTemporaryUpload,
  POST as uploadFile,
} from "@/app/api/upload/route";
import { POST as createResource } from "@/app/api/resources/route";
import { POST as createLostItem } from "@/app/api/lost-items/route";
import {
  DELETE as deleteLostItem,
  PATCH as updateLostItem,
} from "@/app/api/lost-items/[id]/route";

const storageRoot = process.env.UPLOAD_STORAGE_DIR;
const integrationEnabled =
  process.env.PRIVATE_UPLOADS_DATABASE_TEST === "true" &&
  Boolean(storageRoot) &&
  path.basename(storageRoot || "").startsWith("campus-private-integration-");
const integrationDescribe = integrationEnabled ? describe : describe.skip;

integrationDescribe("private uploads with disposable PostgreSQL", () => {
  const ownerFixturePool = new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME,
    user: process.env.DB_USER || "campusconnect_owner",
    password: process.env.DB_PASSWORD,
  });
  const cronFixturePool = new Pool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME,
    user: "campusconnect_cron_login",
    password: process.env.DB_CRON_PASSWORD,
  });
  const ownerId = randomUUID();
  const memberId = randomUUID();
  const moderatorId = randomUUID();
  const adminId = randomUUID();
  const resourceId = randomUUID();
  const lostItemId = randomUUID();
  const resourceIds = [resourceId];
  const lostItemIds = [lostItemId];
  const storageKeys: string[] = [];
  const createdFileIds: string[] = [];
  const additionalUserIds: string[] = [];
  const legacyFiles: string[] = [];
  const testStorageRoot = storageRoot!;
  const previousStorageRoot = process.env.UPLOAD_STORAGE_DIR;
  const ownerEmail = `private-owner-${randomUUID()}@example.test`;
  const memberEmail = `private-member-${randomUUID()}@example.test`;
  const moderatorEmail = `private-moderator-${randomUUID()}@example.test`;
  const adminEmail = `private-admin-${randomUUID()}@example.test`;
  let ownerToken: string;
  let memberToken: string;
  let moderatorToken: string;
  let adminToken: string;
  let activeAsset: PrivateFileAsset;
  let activeImageAsset: PrivateFileAsset;
  let temporaryAsset: PrivateFileAsset;
  let activeFileSize = 0;
  let testRootCreated = false;

  function authenticatedRequest(token: string, range?: string): NextRequest {
    const request = new NextRequest("http://localhost/api/files/test", {
      headers: range ? { range } : undefined,
    });
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) =>
          name === "campusconnect_session" ? { value: token } : undefined,
      },
    });
    return request;
  }

  function authenticatedResourceRequest(token: string): NextRequest {
    const request = new NextRequest(
      `http://localhost/api/resources/${resourceId}`,
    );
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) =>
          name === "campusconnect_session" ? { value: token } : undefined,
      },
    });
    return request;
  }

  function authenticatedJsonMutation(
    url: string,
    token: string,
    body: Record<string, unknown>,
    method: "POST" | "PATCH" = "POST",
  ): NextRequest {
    const csrfToken = randomUUID();
    const request = new NextRequest(url, {
      method,
      headers: {
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify(body),
    });
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) => {
          if (name === "campusconnect_session") return { value: token };
          if (name === "csrf_token") return { value: csrfToken };
          return undefined;
        },
      },
    });
    return request;
  }

  function authenticatedUploadMutation(
    token: string,
    bytes: Buffer,
    fileName: string,
    contentType: string,
    type: "resource" | "image" | "profile",
  ): NextRequest {
    const csrfToken = randomUUID();
    const fileBuffer = new ArrayBuffer(bytes.length);
    new Uint8Array(fileBuffer).set(bytes);
    const formData = new FormData();
    formData.set("file", new File([fileBuffer], fileName, { type: contentType }));
    formData.set("type", type);
    const request = new NextRequest("http://localhost/api/upload", {
      method: "POST",
      headers: { "x-csrf-token": csrfToken },
      body: formData,
    });
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) => {
          if (name === "campusconnect_session") return { value: token };
          if (name === "csrf_token") return { value: csrfToken };
          return undefined;
        },
      },
    });
    return request;
  }

  function authenticatedDeleteMutation(
    url: string,
    token: string,
  ): NextRequest {
    const csrfToken = randomUUID();
    const request = new NextRequest(url, {
      method: "DELETE",
      headers: { "x-csrf-token": csrfToken },
    });
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) => {
          if (name === "campusconnect_session") return { value: token };
          if (name === "csrf_token") return { value: csrfToken };
          return undefined;
        },
      },
    });
    return request;
  }

  function authenticatedDeleteRequest(
    token: string,
    fileId: string,
    csrfToken: string,
  ): NextRequest {
    const request = new NextRequest(
      `http://localhost/api/upload?fileId=${encodeURIComponent(fileId)}`,
      {
        method: "DELETE",
        headers: { "x-csrf-token": csrfToken },
      },
    );
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) => {
          if (name === "campusconnect_session") {
            return { value: token };
          }
          if (name === "csrf_token") {
            return { value: csrfToken };
          }
          return undefined;
        },
      },
    });
    return request;
  }

  function legacyPathDeleteRequest(
    token: string,
    legacyPath: string,
    csrfToken: string,
  ): NextRequest {
    const request = new NextRequest(
      `http://localhost/api/upload?path=${encodeURIComponent(legacyPath)}`,
      {
        method: "DELETE",
        headers: { "x-csrf-token": csrfToken },
      },
    );
    Object.defineProperty(request, "cookies", {
      value: {
        get: (name: string) => {
          if (name === "campusconnect_session") {
            return { value: token };
          }
          if (name === "csrf_token") {
            return { value: csrfToken };
          }
          return undefined;
        },
      },
    });
    return request;
  }

  async function createIdentity(
    id: string,
    email: string,
    token: string,
    role: "student" | "moderator" | "admin" = "student",
  ) {
    await ownerFixturePool.query(
      `INSERT INTO auth.users
       (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, 'disposable-test-hash', NOW(), $3)`,
      [id, email, JSON.stringify({ name: "Disposable Test User" })],
    );
    if (role !== "student") {
      await ownerFixturePool.query("UPDATE public.profiles SET role = $1 WHERE id = $2", [role, id]);
    }
    await ownerFixturePool.query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [id, token, getJWTExpirationDate(token)],
    );
  }

  beforeAll(async () => {
    process.env.UPLOAD_STORAGE_DIR = testStorageRoot;
    await mkdir(testStorageRoot);
    testRootCreated = true;
    ownerToken = await generateJWT(ownerId, ownerEmail);
    memberToken = await generateJWT(memberId, memberEmail);
    moderatorToken = await generateJWT(moderatorId, moderatorEmail);
    adminToken = await generateJWT(adminId, adminEmail);
    await createIdentity(ownerId, ownerEmail, ownerToken);
    await createIdentity(memberId, memberEmail, memberToken);
    await createIdentity(moderatorId, moderatorEmail, moderatorToken, "moderator");
    await createIdentity(adminId, adminEmail, adminToken, "admin");

    const pdf = Buffer.from("%PDF-1.4\nsynthetic private file\n%%EOF");
    activeFileSize = pdf.length;
    const activeFile = await uploadPrivateFile(pdf, "notes.pdf", "resources");
    createdFileIds.push(activeFile.id);
    storageKeys.push(activeFile.storageKey);
    activeAsset = {
      id: activeFile.id,
      owner_id: ownerId,
      purpose: "resource",
      storage_key: activeFile.storageKey,
      original_name: "notes.pdf",
      content_type: "application/pdf",
      size_bytes: pdf.length,
      sha256: activeFile.sha256,
      status: "active",
      resource_id: resourceId,
      lost_item_id: null,
    };

    const imageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
    const imageFile = await uploadPrivateFile(
      imageBytes,
      "item.png",
      "lost-items",
    );
    createdFileIds.push(imageFile.id);
    storageKeys.push(imageFile.storageKey);
    activeImageAsset = {
      id: imageFile.id,
      owner_id: ownerId,
      purpose: "lost_item",
      storage_key: imageFile.storageKey,
      original_name: "item.png",
      content_type: "image/png",
      size_bytes: imageBytes.length,
      sha256: imageFile.sha256,
      status: "active",
      resource_id: null,
      lost_item_id: lostItemId,
    };

    const temporaryFile = await uploadPrivateFile(
      Buffer.from([1, 2, 3, 4]),
      "item.png",
      "lost-items",
    );
    createdFileIds.push(temporaryFile.id);
    storageKeys.push(temporaryFile.storageKey);
    temporaryAsset = {
      id: temporaryFile.id,
      owner_id: ownerId,
      purpose: "lost_item",
      storage_key: temporaryFile.storageKey,
      original_name: "item.png",
      content_type: "image/png",
      size_bytes: 4,
      sha256: temporaryFile.sha256,
      status: "temporary",
      resource_id: null,
      lost_item_id: null,
    };

    await transaction(async (client) => {
      await client.query(
        `INSERT INTO public.resources
         (id, title, category, subject, file_url, file_name, file_size, file_type, uploaded_by)
         VALUES ($1, 'Disposable file access test', 'notes', 'Test', $2, 'notes.pdf', $3, 'application/pdf', $4)`,
        [resourceId, `/api/files/${activeFile.id}`, pdf.length, ownerId],
      );
      await client.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status, resource_id)
         VALUES ($1, $2, 'resource', $3, $4, $5, $6, $7, 'active', $8)`,
        [
          activeFile.id,
          ownerId,
          activeFile.storageKey,
          "notes.pdf",
          "application/pdf",
          pdf.length,
          activeFile.sha256,
          resourceId,
        ],
      );
      await client.query(
        `INSERT INTO public.lost_items
         (id, user_id, title, description, category, location, item_image_url)
         VALUES ($1, $2, 'Disposable private image test', 'Synthetic fixture',
                 'other', 'Test location', $3)`,
        [lostItemId, ownerId, `/api/files/${imageFile.id}`],
      );
      await client.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status, lost_item_id)
         VALUES ($1, $2, 'lost_item', $3, 'item.png', 'image/png',
                 $4, $5, 'active', $6)`,
        [
          imageFile.id,
          ownerId,
          imageFile.storageKey,
          imageBytes.length,
          imageFile.sha256,
          lostItemId,
        ],
      );
      await client.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status, expires_at)
         VALUES ($1, $2, 'lost_item', $3, 'item.png', 'image/png', 4, $4,
                 'temporary', NOW() + INTERVAL '1 hour')`,
        [temporaryFile.id, ownerId, temporaryFile.storageKey, temporaryFile.sha256],
      );
    });
  });

  afterAll(async () => {
    try {
      if (createdFileIds.length > 0) {
        await query("DELETE FROM public.file_assets WHERE id = ANY($1::uuid[])", [
          createdFileIds,
        ]);
      }
      await query("DELETE FROM public.resources WHERE id = ANY($1::uuid[])", [
        resourceIds,
      ]);
      await query("DELETE FROM public.lost_items WHERE id = ANY($1::uuid[])", [
        lostItemIds,
      ]);
      await query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
        [ownerId, memberId, moderatorId, adminId, ...additionalUserIds],
      ]);
      if (testRootCreated) {
        for (const storageKey of storageKeys) {
          await deletePrivateFile(storageKey);
        }
      }
    } finally {
      await closePool();
      await ownerFixturePool.end();
      await cronFixturePool.end();
      if (previousStorageRoot === undefined) {
        delete process.env.UPLOAD_STORAGE_DIR;
      } else {
        process.env.UPLOAD_STORAGE_DIR = previousStorageRoot;
      }
      if (testRootCreated) {
        for (const legacyFile of legacyFiles) {
          await unlink(legacyFile);
        }
        await rm(testStorageRoot, { recursive: true, force: true });
      }
    }
  });

  it("serves an active linked resource to authenticated campus members with ranges", async () => {
    const response = await serveFile(
      authenticatedRequest(memberToken, "bytes=0-7"),
      { params: Promise.resolve({ id: activeAsset.id }) },
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(`bytes 0-7/${activeFileSize}`);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe("%PDF-1.4");

    for (const roleToken of [moderatorToken, adminToken]) {
      const roleResponse = await serveFile(authenticatedRequest(roleToken), {
        params: Promise.resolve({ id: activeAsset.id }),
      });
      expect(roleResponse.status).toBe(200);
      expect(await roleResponse.text()).toContain("%PDF-1.4");
    }
  });

  it("allows resource edits only to the owner and staff without changing denied rows", async () => {
    const before = await ownerFixturePool.query(
      `SELECT title, description, semester, branch, tags,
              file_url, downloads, views, verified
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    expect(before.rows).toHaveLength(1);

    const invalidEdit = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        ownerToken,
        { category: "invalid-category" },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(invalidEdit.status).toBe(400);
    const afterInvalidEdit = await ownerFixturePool.query(
      `SELECT title, description, semester, branch, tags,
              file_url, downloads, views, verified
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    expect(afterInvalidEdit.rows).toEqual(before.rows);
    await expect(
      readFile(path.join(testStorageRoot, activeAsset.storage_key)),
    ).resolves.toEqual(
      Buffer.from("%PDF-1.4\nsynthetic private file\n%%EOF"),
    );

    const denied = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        memberToken,
        { title: "unauthorized edit" },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(denied.status).toBe(404);
    const immutableFileEdit = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        ownerToken,
        { file_url: "/api/files/forged-reference" },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(immutableFileEdit.status).toBe(400);
    const afterDenied = await ownerFixturePool.query(
      `SELECT title, description, semester, branch, tags,
              file_url, downloads, views, verified
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    expect(afterDenied.rows).toEqual(before.rows);

    const ownerEdit = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        ownerToken,
        { title: "owner resource edit" },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(ownerEdit.status).toBe(200);

    const clearNullableFields = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        ownerToken,
        { description: null, semester: null, branch: null, tags: null },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(clearNullableFields.status).toBe(200);
    const nullableState = await ownerFixturePool.query(
      `SELECT title, description, semester, branch, tags
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    expect(nullableState.rows[0]).toMatchObject({
      title: "owner resource edit",
      description: null,
      semester: null,
      branch: null,
      tags: null,
    });

    const moderatorEdit = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        moderatorToken,
        { title: "moderator resource edit" },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(moderatorEdit.status).toBe(200);

    const adminVerification = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        adminToken,
        { verified: true },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(adminVerification.status).toBe(200);

    const finalResource = await ownerFixturePool.query(
      `SELECT title, file_url, downloads, views, verified
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    expect(finalResource.rows[0]).toMatchObject({
      title: "moderator resource edit",
      file_url: before.rows[0].file_url,
      downloads: before.rows[0].downloads,
      views: before.rows[0].views,
      verified: true,
    });
  });

  it("validates profile updates before SQL and preserves nullable profile fields", async () => {
    const invalidUpdate = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        ownerToken,
        { semester: 9 },
        "PATCH",
      ),
    );
    expect(invalidUpdate.status).toBe(400);

    const unchanged = await ownerFixturePool.query(
      "SELECT name, roll_number, semester, branch FROM public.profiles WHERE id = $1",
      [ownerId],
    );
    expect(unchanged.rows[0]).toMatchObject({
      name: "Disposable Test User",
      roll_number: null,
      semester: null,
      branch: null,
    });

    const normalUpdate = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        ownerToken,
        {
          name: "Synthetic AI/ML Student",
          roll_number: "CC-2026-001",
          semester: 2,
          branch: "AI/ML",
        },
        "PATCH",
      ),
    );
    expect(normalUpdate.status).toBe(200);
    const storedUpdate = await ownerFixturePool.query(
      "SELECT name, roll_number, semester, branch FROM public.profiles WHERE id = $1",
      [ownerId],
    );
    expect(storedUpdate.rows[0]).toMatchObject({
      name: "Synthetic AI/ML Student",
      roll_number: "CC-2026-001",
      semester: 2,
      branch: "AI/ML",
    });

    const clearNullableFields = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        ownerToken,
        { roll_number: null, semester: null, branch: null },
        "PATCH",
      ),
    );
    expect(clearNullableFields.status).toBe(200);
    const cleared = await ownerFixturePool.query(
      "SELECT name, roll_number, semester, branch FROM public.profiles WHERE id = $1",
      [ownerId],
    );
    expect(cleared.rows[0]).toMatchObject({
      name: "Synthetic AI/ML Student",
      roll_number: null,
      semester: null,
      branch: null,
    });

    const restoreFixture = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        ownerToken,
        { name: "Disposable Test User" },
        "PATCH",
      ),
    );
    expect(restoreFixture.status).toBe(200);
  });

  it("retries pending deletions and expired temporary files with the cron database role", async () => {
    const expiredFile = await uploadPrivateFile(
      Buffer.from("%PDF-expired"),
      "expired.pdf",
      "resources",
    );
    const pendingFile = await uploadPrivateFile(
      Buffer.from("%PDF-pending"),
      "pending.pdf",
      "resources",
    );
    createdFileIds.push(expiredFile.id, pendingFile.id);
    storageKeys.push(expiredFile.storageKey, pendingFile.storageKey);

    await ownerFixturePool.query(
      `INSERT INTO public.file_assets
       (id, owner_id, purpose, storage_key, original_name, content_type,
        size_bytes, sha256, status, expires_at)
       VALUES
       ($1, $2, 'resource', $3, 'expired.pdf', 'application/pdf',
        $4, $5, 'temporary', NOW() - INTERVAL '1 minute'),
       ($6, $2, 'resource', $7, 'pending.pdf', 'application/pdf',
        $8, $9, 'pending_deletion', NULL)`,
      [
        expiredFile.id,
        ownerId,
        expiredFile.storageKey,
        expiredFile.sizeBytes,
        expiredFile.sha256,
        pendingFile.id,
        pendingFile.storageKey,
        pendingFile.sizeBytes,
        pendingFile.sha256,
      ],
    );

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBe(2);
    } finally {
      cronClient.release();
    }

    const remaining = await ownerFixturePool.query(
      "SELECT id FROM public.file_assets WHERE id = ANY($1::uuid[])",
      [[expiredFile.id, pendingFile.id]],
    );
    expect(remaining.rows).toHaveLength(0);
    await expect(deletePrivateFile(expiredFile.storageKey)).resolves.toBeUndefined();
    await expect(deletePrivateFile(pendingFile.storageKey)).resolves.toBeUndefined();
  });

  it("uses current eligible identities when a same-count preflight scope changes", async () => {
    async function registerAsset(
      name: string,
      status: "active" | "pending_deletion",
    ) {
      const bytes = Buffer.from(`%PDF-${name}`);
      const file = await uploadPrivateFile(bytes, `${name}.pdf`, "resources");
      createdFileIds.push(file.id);
      storageKeys.push(file.storageKey);
      await ownerFixturePool.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status)
         VALUES ($1, $2, 'resource', $3, $4, 'application/pdf', $5, $6, $7)`,
        [
          file.id,
          ownerId,
          file.storageKey,
          `${name}.pdf`,
          file.sizeBytes,
          file.sha256,
          status,
        ],
      );
      return file;
    }

    const originalCandidates = [
      await registerAsset("preflight-original-a", "pending_deletion"),
      await registerAsset("preflight-original-b", "pending_deletion"),
    ];
    const preflight = await ownerFixturePool.query<{ id: string }>(
      `SELECT id FROM public.file_assets
       WHERE status = 'pending_deletion'
         AND id = ANY($1::uuid[])`,
      [originalCandidates.map((file) => file.id)],
    );
    expect(preflight.rows).toHaveLength(2);

    await ownerFixturePool.query(
      `UPDATE public.file_assets
       SET status = 'active'
       WHERE id = ANY($1::uuid[])`,
      [originalCandidates.map((file) => file.id)],
    );
    const replacementCandidates = [
      await registerAsset("preflight-replacement-a", "pending_deletion"),
      await registerAsset("preflight-replacement-b", "pending_deletion"),
    ];
    const currentScope = await ownerFixturePool.query<{ id: string }>(
      `SELECT id FROM public.file_assets
       WHERE status = 'pending_deletion'
         AND id = ANY($1::uuid[])`,
      [replacementCandidates.map((file) => file.id)],
    );
    expect(currentScope.rows).toHaveLength(preflight.rows.length);
    expect(currentScope.rows.map((row) => row.id).sort()).not.toEqual(
      preflight.rows.map((row) => row.id).sort(),
    );

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBe(2);
    } finally {
      cronClient.release();
    }

    const remaining = await ownerFixturePool.query<{
      id: string;
      status: string;
    }>(
      `SELECT id, status FROM public.file_assets
       WHERE id = ANY($1::uuid[])
       ORDER BY id`,
      [[
        ...originalCandidates.map((file) => file.id),
        ...replacementCandidates.map((file) => file.id),
      ]],
    );
    expect(remaining.rows).toHaveLength(2);
    expect(remaining.rows.map((row) => row.id).sort()).toEqual(
      originalCandidates.map((file) => file.id).sort(),
    );
    expect(remaining.rows.every((row) => row.status === "active")).toBe(true);
    for (const [index, file] of originalCandidates.entries()) {
      await expect(
        readFile(path.join(testStorageRoot, file.storageKey)),
      ).resolves.toEqual(
        Buffer.from(`%PDF-preflight-original-${index === 0 ? "a" : "b"}`),
      );
    }
    for (const file of replacementCandidates) {
      await expect(
        readFile(path.join(testStorageRoot, file.storageKey)),
      ).rejects.toMatchObject({ code: "ENOENT" });
    }
  });

  it("deletes only the named identities when the preflight count is replaced", async () => {
    const expectedContents = new Map<string, Buffer>();

    async function registerAsset(
      name: string,
      purpose: "resource" | "lost_item",
      status: "active" | "pending_deletion",
    ) {
      const bytes = Buffer.from(`%PDF-${name}`);
      const file = await uploadPrivateFile(
        bytes,
        `${name}.pdf`,
        purpose === "lost_item" ? "lost-items" : "resources",
      );
      expectedContents.set(file.storageKey, bytes);
      createdFileIds.push(file.id);
      storageKeys.push(file.storageKey);
      await ownerFixturePool.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status)
         VALUES ($1, $2, $3, $4, $5, 'application/pdf', $6, $7, $8)`,
        [
          file.id,
          ownerId,
          purpose,
          file.storageKey,
          `${name}.pdf`,
          file.sizeBytes,
          file.sha256,
          status,
        ],
      );
      return file;
    }

    const namedAssets = [
      await registerAsset("named-scope-a", "resource", "pending_deletion"),
      await registerAsset("named-scope-b", "resource", "pending_deletion"),
    ];
    const replacements = [
      await registerAsset("named-replacement-a", "resource", "pending_deletion"),
      await registerAsset("named-replacement-b", "resource", "pending_deletion"),
    ];
    const unrelatedOrphan = await registerAsset(
      "named-unrelated-orphan",
      "lost_item",
      "active",
    );

    await ownerFixturePool.query(
      `UPDATE public.file_assets SET status = 'active'
       WHERE id = ANY($1::uuid[])`,
      [namedAssets.map((file) => file.id)],
    );

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(
          cronClient,
          testStorageRoot,
          100,
          namedAssets.map((file) => file.id),
        ),
      ).rejects.toMatchObject({ code: "NAMED_CLEANUP_SCOPE_CHANGED" });
    } finally {
      cronClient.release();
    }

    const afterDrift = await ownerFixturePool.query<{
      id: string;
      status: string;
    }>(
      `SELECT id, status FROM public.file_assets
       WHERE id = ANY($1::uuid[])`,
      [[
        ...namedAssets.map((file) => file.id),
        ...replacements.map((file) => file.id),
        unrelatedOrphan.id,
      ]],
    );
    expect(afterDrift.rows).toHaveLength(5);
    expect(
      afterDrift.rows.filter(({ id }) =>
        namedAssets.some((file) => file.id === id),
      ).every(({ status }) => status === "active"),
    ).toBe(true);
    expect(
      afterDrift.rows.filter(({ id }) =>
        replacements.some((file) => file.id === id),
      ).every(({ status }) => status === "pending_deletion"),
    ).toBe(true);
    expect(
      afterDrift.rows.find(({ id }) => id === unrelatedOrphan.id)?.status,
    ).toBe("active");
    for (const file of [...namedAssets, ...replacements, unrelatedOrphan]) {
      await expect(
        readFile(path.join(testStorageRoot, file.storageKey)),
      ).resolves.toEqual(expectedContents.get(file.storageKey));
    }
  });

  it("rechecks live references before deleting named pending assets", async () => {
    const referencedBytes = Buffer.from("%PDF-referenced-named-asset");
    const referenced = await uploadPrivateFile(
      referencedBytes,
      "named-referenced.pdf",
      "lost-items",
    );
    const unreferencedBytes = Buffer.from("%PDF-unreferenced-named-asset");
    const unreferenced = await uploadPrivateFile(
      unreferencedBytes,
      "named-unreferenced.pdf",
      "resources",
    );
    createdFileIds.push(referenced.id, unreferenced.id);
    storageKeys.push(referenced.storageKey, unreferenced.storageKey);
    await ownerFixturePool.query(
      `INSERT INTO public.file_assets
       (id, owner_id, purpose, storage_key, original_name, content_type,
        size_bytes, sha256, status)
       VALUES
       ($1, $2, 'lost_item', $3, 'named-referenced.pdf', 'application/pdf',
        $4, $5, 'pending_deletion'),
       ($6, $2, 'resource', $7, 'named-unreferenced.pdf', 'application/pdf',
        $8, $9, 'pending_deletion')`,
      [
        referenced.id,
        ownerId,
        referenced.storageKey,
        referenced.sizeBytes,
        referenced.sha256,
        unreferenced.id,
        unreferenced.storageKey,
        unreferenced.sizeBytes,
        unreferenced.sha256,
      ],
    );
    const referencedItemId = randomUUID();
    lostItemIds.push(referencedItemId);
    const preflightReference = await ownerFixturePool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.lost_items
         WHERE item_image_url = ('/api/files/' || $1::text)
       ) AS exists`,
      [referenced.id],
    );
    expect(preflightReference.rows[0].exists).toBe(false);
    await ownerFixturePool.query(
      `INSERT INTO public.lost_items
       (id, user_id, title, description, category, location, item_image_url)
       VALUES ($1, $2, 'Synthetic retained reference',
               'Disposable cleanup test', 'other', 'Test campus', $3)`,
      [referencedItemId, ownerId, `/api/files/${referenced.id}`],
    );

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(
          cronClient,
          testStorageRoot,
          100,
          [referenced.id, unreferenced.id],
        ),
      ).rejects.toMatchObject({ code: "NAMED_CLEANUP_SCOPE_CHANGED" });
    } finally {
      cronClient.release();
    }

    const remaining = await ownerFixturePool.query<{
      id: string;
      status: string;
    }>(
      `SELECT id, status FROM public.file_assets
       WHERE id = ANY($1::uuid[])`,
      [[referenced.id, unreferenced.id]],
    );
    expect(remaining.rows).toHaveLength(2);
    expect(remaining.rows.every((row) => row.status === "pending_deletion")).toBe(
      true,
    );
    await expect(
      readFile(path.join(testStorageRoot, referenced.storageKey)),
    ).resolves.toEqual(referencedBytes);
    await expect(
      readFile(path.join(testStorageRoot, unreferenced.storageKey)),
    ).resolves.toEqual(unreferencedBytes);
  });

  it("retries named cleanup after storage deletion and a database rollback", async () => {
    const assets: Array<{
      id: string;
      storageKey: string;
      sizeBytes: number;
      sha256: string;
    }> = [];
    for (const name of ["named-retry-a", "named-retry-b"]) {
      const bytes = Buffer.from(`%PDF-${name}`);
      const file = await uploadPrivateFile(bytes, `${name}.pdf`, "resources");
      assets.push(file);
      createdFileIds.push(file.id);
      storageKeys.push(file.storageKey);
      await ownerFixturePool.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status)
         VALUES ($1, $2, 'resource', $3, $4, 'application/pdf',
                 $5, $6, 'pending_deletion')`,
        [
          file.id,
          ownerId,
          file.storageKey,
          `${name}.pdf`,
          file.sizeBytes,
          file.sha256,
        ],
      );
    }

    const functionName = `phase_named_cleanup_fail_${randomUUID().replace(/-/g, "")}`;
    const triggerName = `${functionName}_trigger`;
    await ownerFixturePool.query(
      `CREATE FUNCTION public.${functionName}()
       RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF OLD.id = '${assets[0].id}'::uuid THEN
           RAISE EXCEPTION 'synthetic named cleanup delete failure';
         END IF;
         RETURN OLD;
       END $$`,
    );
    await ownerFixturePool.query(
      `CREATE TRIGGER ${triggerName}
       BEFORE DELETE ON public.file_assets
       FOR EACH ROW EXECUTE FUNCTION public.${functionName}()`,
    );

    const assetIds = assets.map((file) => file.id);
    let cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(
          cronClient,
          testStorageRoot,
          100,
          assetIds,
        ),
      ).rejects.toThrow();
    } finally {
      cronClient.release();
      await ownerFixturePool.query(
        `DROP TRIGGER IF EXISTS ${triggerName} ON public.file_assets`,
      );
      await ownerFixturePool.query(
        `DROP FUNCTION IF EXISTS public.${functionName}()`,
      );
    }

    const afterRollback = await ownerFixturePool.query<{ id: string }>(
      "SELECT id FROM public.file_assets WHERE id = ANY($1::uuid[])",
      [assetIds],
    );
    expect(afterRollback.rows).toHaveLength(2);
    for (const file of assets) {
      await expect(
        readFile(path.join(testStorageRoot, file.storageKey)),
      ).rejects.toMatchObject({ code: "ENOENT" });
    }

    cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(
          cronClient,
          testStorageRoot,
          100,
          assetIds,
        ),
      ).resolves.toBe(2);
    } finally {
      cronClient.release();
    }
    const afterRetry = await ownerFixturePool.query(
      "SELECT id FROM public.file_assets WHERE id = ANY($1::uuid[])",
      [assetIds],
    );
    expect(afterRetry.rows).toHaveLength(0);
  });

  it("reconciles and removes a stale orphan lost-item asset retryably", async () => {
    const orphanFile = await uploadPrivateFile(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 9, 9]),
      "orphan-item.png",
      "lost-items",
    );
    createdFileIds.push(orphanFile.id);
    storageKeys.push(orphanFile.storageKey);

    await ownerFixturePool.query(
      `INSERT INTO public.file_assets
       (id, owner_id, purpose, storage_key, original_name, content_type,
        size_bytes, sha256, status)
       VALUES ($1, $2, 'lost_item', $3, 'orphan-item.png', 'image/png',
               $4, $5, 'active')`,
      [
        orphanFile.id,
        ownerId,
        orphanFile.storageKey,
        orphanFile.sizeBytes,
        orphanFile.sha256,
      ],
    );

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBeGreaterThanOrEqual(1);
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBe(0);
    } finally {
      cronClient.release();
    }

    const remaining = await ownerFixturePool.query(
      "SELECT id FROM public.file_assets WHERE id = $1",
      [orphanFile.id],
    );
    expect(remaining.rows).toHaveLength(0);
    await expect(
      readFile(path.join(testStorageRoot, orphanFile.storageKey)),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("uploads, validates ownership, and transactionally attaches resource and lost-item files", async () => {
    const pdf = Buffer.from("%PDF-1.4\nroute-created private resource\n%%EOF");
    const uploadResponse = await uploadFile(
      authenticatedUploadMutation(
        ownerToken,
        pdf,
        "route-notes.pdf",
        "application/pdf",
        "resource",
      ),
    );
    expect(uploadResponse.status).toBe(200);
    const uploadBody = await uploadResponse.json();
    const resourceAssetId = uploadBody.data.assetId as string;
    expect(uploadBody.data).toMatchObject({
      assetId: resourceAssetId,
      reference: `/api/files/${resourceAssetId}`,
      fileName: "route-notes.pdf",
      fileSize: pdf.length,
      fileType: "application/pdf",
    });
    const resourceAssetResult = await query<{ storage_key: string }>(
      "SELECT storage_key FROM public.file_assets WHERE id = $1 AND owner_id = $2",
      [resourceAssetId, ownerId],
    );
    createdFileIds.push(resourceAssetId);
    storageKeys.push(resourceAssetResult.rows[0].storage_key);

    const resourcePayload = {
      title: "Route-created private resource",
      description: "Created through the upload and resource APIs",
      category: "notes",
      subject: "Private file journey",
      file_url: `/api/files/${resourceAssetId}`,
      file_name: "forged-name.txt",
      file_size: 1,
      file_type: "text/plain",
      downloads: 97,
      views: 81,
    };
    const deniedAttach = await createResource(
      authenticatedJsonMutation(
        "http://localhost/api/resources",
        memberToken,
        resourcePayload,
      ),
    );
    expect(deniedAttach.status).toBe(404);
    expect(
      (
        await query<{ status: string; resource_id: string | null }>(
          "SELECT status, resource_id FROM public.file_assets WHERE id = $1",
          [resourceAssetId],
        )
      ).rows[0],
    ).toEqual({ status: "temporary", resource_id: null });

    const createdResponse = await createResource(
      authenticatedJsonMutation(
        "http://localhost/api/resources",
        ownerToken,
        resourcePayload,
      ),
    );
    expect(createdResponse.status).toBe(201);
    const resourceBody = await createdResponse.json();
    const createdResource = resourceBody.data;
    resourceIds.push(createdResource.id);
    expect(createdResource).toMatchObject({
      file_url: `/api/files/${resourceAssetId}`,
      file_name: "route-notes.pdf",
      file_size: pdf.length,
      file_type: "application/pdf",
      downloads: 0,
      views: 0,
    });

    const linkedAsset = await query<{
      status: string;
      resource_id: string;
      owner_id: string;
    }>(
      "SELECT status, resource_id, owner_id FROM public.file_assets WHERE id = $1",
      [resourceAssetId],
    );
    expect(linkedAsset.rows[0]).toEqual({
      status: "active",
      resource_id: createdResource.id,
      owner_id: ownerId,
    });
    const memberFile = await serveFile(
      authenticatedRequest(memberToken, "bytes=0-7"),
      { params: Promise.resolve({ id: resourceAssetId }) },
    );
    expect(memberFile.status).toBe(206);
    expect(await memberFile.text()).toBe("%PDF-1.4");

    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=",
      "base64",
    );
    const imageUpload = await uploadFile(
      authenticatedUploadMutation(
        ownerToken,
        png,
        "route-item.png",
        "image/png",
        "image",
      ),
    );
    expect(imageUpload.status).toBe(200);
    const imageUploadBody = await imageUpload.json();
    const imageAssetId = imageUploadBody.data.assetId as string;
    const imageAssetResult = await query<{ storage_key: string }>(
      "SELECT storage_key FROM public.file_assets WHERE id = $1 AND owner_id = $2",
      [imageAssetId, ownerId],
    );
    createdFileIds.push(imageAssetId);
    storageKeys.push(imageAssetResult.rows[0].storage_key);

    const lostItemPayload = {
      title: "Route-created private photo",
      description: "This photo was attached through the actual API",
      category: "other",
      location: "Library",
      status: "lost",
      item_image_url: `/api/files/${imageAssetId}`,
    };
    const lostItemDenied = await createLostItem(
      authenticatedJsonMutation(
        "http://localhost/api/lost-items",
        memberToken,
        lostItemPayload,
      ),
    );
    expect(lostItemDenied.status).toBe(404);
    const lostItemResponse = await createLostItem(
      authenticatedJsonMutation(
        "http://localhost/api/lost-items",
        ownerToken,
        lostItemPayload,
      ),
    );
    expect(lostItemResponse.status).toBe(201);
    const createdLostItem = await lostItemResponse.json();
    lostItemIds.push(createdLostItem.id);
    expect(createdLostItem.item_image_url).toBe(`/api/files/${imageAssetId}`);
    const linkedImage = await query<{ status: string; lost_item_id: string }>(
      "SELECT status, lost_item_id FROM public.file_assets WHERE id = $1",
      [imageAssetId],
    );
    expect(linkedImage.rows[0]).toEqual({
      status: "active",
      lost_item_id: createdLostItem.id,
    });

    const deletedLostItem = await deleteLostItem(
      authenticatedDeleteMutation(
        `http://localhost/api/lost-items/${createdLostItem.id}`,
        ownerToken,
      ),
      { params: Promise.resolve({ id: createdLostItem.id }) },
    );
    expect(deletedLostItem.status).toBe(200);
    const removedImageAsset = await ownerFixturePool.query(
      "SELECT id FROM public.file_assets WHERE id = $1",
      [imageAssetId],
    );
    expect(removedImageAsset.rows).toHaveLength(0);
    await expect(
      readFile(path.join(testStorageRoot, imageAssetResult.rows[0].storage_key)),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("replaces and removes lost-item images without retiring referenced or foreign files", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=",
      "base64",
    );
    const pdf = Buffer.from("%PDF-1.4\nsynthetic incompatible file\n%%EOF");

    async function uploadImage(token: string, name: string) {
      const response = await uploadFile(
        authenticatedUploadMutation(token, png, name, "image/png", "image"),
      );
      expect(response.status).toBe(200);
      const { data } = await response.json();
      const result = await query<{ storage_key: string }>(
        "SELECT storage_key FROM public.file_assets WHERE id = $1",
        [data.assetId],
      );
      createdFileIds.push(data.assetId);
      storageKeys.push(result.rows[0].storage_key);
      return {
        id: data.assetId as string,
        reference: data.reference as string,
        storageKey: result.rows[0].storage_key,
      };
    }

    async function uploadResourceFile() {
      const response = await uploadFile(
        authenticatedUploadMutation(
          ownerToken,
          pdf,
          "incompatible.pdf",
          "application/pdf",
          "resource",
        ),
      );
      expect(response.status).toBe(200);
      const { data } = await response.json();
      const result = await query<{ storage_key: string }>(
        "SELECT storage_key FROM public.file_assets WHERE id = $1",
        [data.assetId],
      );
      createdFileIds.push(data.assetId);
      storageKeys.push(result.rows[0].storage_key);
      return {
        id: data.assetId as string,
        reference: data.reference as string,
        storageKey: result.rows[0].storage_key,
      };
    }

    async function createImageItem(reference: string) {
      const response = await createLostItem(
        authenticatedJsonMutation(
          "http://localhost/api/lost-items",
          ownerToken,
          {
            title: "Image replacement fixture",
            description: "Synthetic image lifecycle integration fixture",
            category: "other",
            location: "Test campus",
            status: "lost",
            item_image_url: reference,
          },
        ),
      );
      expect(response.status).toBe(201);
      const item = await response.json();
      lostItemIds.push(item.id);
      return item.id as string;
    }

    async function patchItem(itemId: string, body: Record<string, unknown>) {
      return updateLostItem(
        authenticatedJsonMutation(
          `http://localhost/api/lost-items/${itemId}`,
          ownerToken,
          body,
          "PATCH",
        ),
        { params: Promise.resolve({ id: itemId }) },
      );
    }

    async function readItemImage(itemId: string) {
      const result = await query<{ item_image_url: string | null }>(
        "SELECT item_image_url FROM public.lost_items WHERE id = $1",
        [itemId],
      );
      return result.rows[0]?.item_image_url ?? null;
    }

    async function assetState(assetId: string) {
      const result = await query<{
        status: string;
        purpose: string;
        owner_id: string;
        lost_item_id: string | null;
        storage_key: string;
      }>(
        `SELECT status, purpose, owner_id, lost_item_id, storage_key
         FROM public.file_assets WHERE id = $1`,
        [assetId],
      );
      return result.rows[0] ?? null;
    }

    async function expectObject(storageKey: string, exists: boolean) {
      if (exists) {
        await expect(readFile(path.join(testStorageRoot, storageKey))).resolves.toEqual(png);
      } else {
        await expect(
          readFile(path.join(testStorageRoot, storageKey)),
        ).rejects.toMatchObject({ code: "ENOENT" });
      }
    }

    const original = await uploadImage(ownerToken, "original.png");
    const itemId = await createImageItem(original.reference);
    const invalidItemEdit = await patchItem(itemId, { status: "pending" });
    expect(invalidItemEdit.status).toBe(400);
    expect(await readItemImage(itemId)).toBe(original.reference);
    expect(await assetState(original.id)).toMatchObject({
      status: "active",
      lost_item_id: itemId,
    });
    await expectObject(original.storageKey, true);

    const foreign = await uploadImage(memberToken, "foreign.png");
    const incompatible = await uploadResourceFile();

    const foreignAttempt = await patchItem(itemId, {
      item_image_url: foreign.reference,
    });
    expect(foreignAttempt.status).toBe(404);
    expect(await readItemImage(itemId)).toBe(original.reference);
    expect(await assetState(foreign.id)).toMatchObject({
      status: "temporary",
      owner_id: memberId,
      lost_item_id: null,
    });
    await expectObject(foreign.storageKey, true);

    const incompatibleAttempt = await patchItem(itemId, {
      item_image_url: incompatible.reference,
    });
    expect(incompatibleAttempt.status).toBe(404);
    expect(await assetState(incompatible.id)).toMatchObject({
      status: "temporary",
      purpose: "resource",
      lost_item_id: null,
    });
    await expect(
      readFile(path.join(testStorageRoot, incompatible.storageKey)),
    ).resolves.toEqual(pdf);

    const historicalReferenceItemId = randomUUID();
    lostItemIds.push(historicalReferenceItemId);
    await query(
      `INSERT INTO public.lost_items
       (id, user_id, title, description, category, location, item_image_url)
       VALUES ($1, $2, 'Historical duplicate image reference',
               'Synthetic legacy reference fixture', 'other', 'Test campus', $3)`,
      [historicalReferenceItemId, memberId, original.reference],
    );

    const arbitraryReference = await patchItem(itemId, {
      item_image_url: "https://example.test/unmanaged-image.png",
    });
    expect(arbitraryReference.status).toBe(400);
    expect(await readItemImage(itemId)).toBe(original.reference);

    const replacement = await uploadImage(ownerToken, "replacement.png");
    const replaceResponse = await patchItem(itemId, {
      title: "Replacement image saved",
      item_image_url: replacement.reference,
    });
    expect(replaceResponse.status).toBe(200);
    expect((await replaceResponse.json()).data.item_image_url).toBe(
      replacement.reference,
    );
    expect(await readItemImage(itemId)).toBe(replacement.reference);
    const titleAfterReplace = await query<{ title: string }>(
      "SELECT title FROM public.lost_items WHERE id = $1",
      [itemId],
    );
    expect(titleAfterReplace.rows[0].title).toBe("Replacement image saved");
    expect(await assetState(original.id)).toMatchObject({
      status: "active",
      lost_item_id: null,
    });
    expect(await assetState(replacement.id)).toMatchObject({
      status: "active",
      purpose: "lost_item",
      owner_id: ownerId,
      lost_item_id: itemId,
    });
    await expectObject(original.storageKey, true);
    await expectObject(replacement.storageKey, true);

    await ownerFixturePool.query(
      `UPDATE public.file_assets
       SET status = 'pending_deletion'
       WHERE id = $1 AND status = 'active'`,
      [original.id],
    );
    const cleanupClient = await cronFixturePool.connect();
    try {
      await cleanupExpiredPrivateFiles(cleanupClient, testStorageRoot);
    } finally {
      cleanupClient.release();
    }
    expect(await assetState(original.id)).toMatchObject({
      status: "pending_deletion",
      lost_item_id: null,
    });
    await expectObject(original.storageKey, true);

    const retry = await patchItem(itemId, {
      item_image_url: replacement.reference,
    });
    expect(retry.status).toBe(200);
    expect(await assetState(replacement.id)).toMatchObject({
      status: "active",
      lost_item_id: itemId,
    });
    await expectObject(replacement.storageKey, true);

    const repeatedReplacement = await uploadImage(
      ownerToken,
      "second-replacement.png",
    );
    const repeatedResponse = await patchItem(itemId, {
      item_image_url: repeatedReplacement.reference,
    });
    expect(repeatedResponse.status).toBe(200);
    expect(await assetState(replacement.id)).toBeNull();
    expect(await assetState(repeatedReplacement.id)).toMatchObject({
      status: "active",
      lost_item_id: itemId,
    });
    await expectObject(replacement.storageKey, false);
    await expectObject(repeatedReplacement.storageKey, true);

    const removal = await patchItem(itemId, { item_image_url: null });
    expect(removal.status).toBe(200);
    expect(await readItemImage(itemId)).toBeNull();
    expect(await assetState(repeatedReplacement.id)).toBeNull();
    await expectObject(repeatedReplacement.storageKey, false);

    const deleteAsset = await uploadImage(ownerToken, "item-delete-image.png");
    const deleteItemId = await createImageItem(deleteAsset.reference);
    const retainedReferenceItemId = randomUUID();
    lostItemIds.push(retainedReferenceItemId);
    await query(
      `INSERT INTO public.lost_items
       (id, user_id, title, description, category, location, item_image_url)
       VALUES ($1, $2, 'Retained deleted-item image reference',
               'Synthetic shared reference fixture', 'other', 'Test campus', $3)`,
      [retainedReferenceItemId, memberId, deleteAsset.reference],
    );
    const deleteItemResponse = await deleteLostItem(
      authenticatedDeleteMutation(
        `http://localhost/api/lost-items/${deleteItemId}`,
        ownerToken,
      ),
      { params: Promise.resolve({ id: deleteItemId }) },
    );
    expect(deleteItemResponse.status).toBe(200);
    expect(await assetState(deleteAsset.id)).toMatchObject({
      status: "active",
      lost_item_id: null,
    });
    await expectObject(deleteAsset.storageKey, true);

    const legacyItemId = randomUUID();
    const legacyName = `legacy-${randomUUID()}.png`;
    const legacyDirectory = path.join(testStorageRoot, "lost-items", ownerId);
    const legacyPath = path.join(legacyDirectory, legacyName);
    const legacyReference = `/uploads/lost-items/${ownerId}/${legacyName}`;
    await mkdir(legacyDirectory, { recursive: true });
    await writeFile(legacyPath, png);
    legacyFiles.push(legacyPath);
    lostItemIds.push(legacyItemId);
    await query(
      `INSERT INTO public.lost_items
       (id, user_id, title, description, category, location, item_image_url)
       VALUES ($1, $2, 'Legacy image fixture', 'Preserve supported legacy image',
               'other', 'Test campus', $3)`,
      [legacyItemId, ownerId, legacyReference],
    );

    const legacyMetadataEdit = await patchItem(legacyItemId, {
      title: "Legacy image retained",
      item_image_url: legacyReference,
    });
    expect(legacyMetadataEdit.status).toBe(200);
    expect(await readItemImage(legacyItemId)).toBe(legacyReference);
    await expect(readFile(legacyPath)).resolves.toEqual(png);

    const unrelatedLegacyReference = `/uploads/lost-items/${memberId}/${legacyName}`;
    const legacyReferenceSwap = await patchItem(legacyItemId, {
      item_image_url: unrelatedLegacyReference,
    });
    expect(legacyReferenceSwap.status).toBe(400);
    expect(await readItemImage(legacyItemId)).toBe(legacyReference);

    const legacyReplacement = await uploadImage(ownerToken, "legacy-replacement.png");
    const legacyReplaceResponse = await patchItem(legacyItemId, {
      item_image_url: legacyReplacement.reference,
    });
    expect(legacyReplaceResponse.status).toBe(200);
    expect(await readItemImage(legacyItemId)).toBe(legacyReplacement.reference);
    await expect(readFile(legacyPath)).resolves.toEqual(png);
    await expectObject(legacyReplacement.storageKey, true);

    const rollbackOriginal = await uploadImage(ownerToken, "rollback-original.png");
    const rollbackItemId = await createImageItem(rollbackOriginal.reference);
    const rollbackCandidate = await uploadImage(ownerToken, "rollback-candidate.png");
    const functionName = `phase_private_fail_${randomUUID().replace(/-/g, "")}`;
    const triggerName = `${functionName}_trigger`;
    await ownerFixturePool.query(
      `CREATE FUNCTION public.${functionName}()
       RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF OLD.id = '${rollbackItemId}'::uuid
            AND NEW.title = 'synthetic update failure' THEN
           RAISE EXCEPTION 'synthetic lost-item update failure';
         END IF;
         RETURN NEW;
       END;
       $$`,
    );
    await ownerFixturePool.query(
      `CREATE TRIGGER ${triggerName}
       BEFORE UPDATE ON public.lost_items
       FOR EACH ROW EXECUTE FUNCTION public.${functionName}()`,
    );
    try {
      const failedUpdate = await patchItem(rollbackItemId, {
        title: "synthetic update failure",
        item_image_url: rollbackCandidate.reference,
      });
      expect(failedUpdate.status).toBe(500);
      expect(await readItemImage(rollbackItemId)).toBe(rollbackOriginal.reference);
      expect(await assetState(rollbackOriginal.id)).toMatchObject({
        status: "active",
        lost_item_id: rollbackItemId,
      });
      expect(await assetState(rollbackCandidate.id)).toMatchObject({
        status: "temporary",
        lost_item_id: null,
      });
      await expectObject(rollbackOriginal.storageKey, true);
      await expectObject(rollbackCandidate.storageKey, true);
    } finally {
      await ownerFixturePool.query(
        `DROP TRIGGER IF EXISTS ${triggerName} ON public.lost_items`,
      );
      await ownerFixturePool.query(
        `DROP FUNCTION IF EXISTS public.${functionName}()`,
      );
    }
  });

  it("allows authenticated students, moderators, and admins to read linked lost-item images", async () => {
    for (const roleToken of [memberToken, moderatorToken, adminToken]) {
      const response = await serveFile(authenticatedRequest(roleToken), {
        params: Promise.resolve({ id: activeImageAsset.id }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
    }
  });

  it("enforces owner-only visibility for expired lost-item images and JSON detail", async () => {
    const expiredItemId = randomUUID();
    const expiredImage = await uploadPrivateFile(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]),
      "expired-owner.png",
      "lost-items",
    );
    createdFileIds.push(expiredImage.id);
    storageKeys.push(expiredImage.storageKey);

    await transaction(async (client) => {
      await client.query(
        `INSERT INTO public.lost_items
         (id, user_id, title, description, category, location,
          item_image_url, created_at)
         VALUES ($1, $2, 'Expired owner fixture', 'Synthetic expired item',
                 'other', 'Test location', $3, NOW() - INTERVAL '8 days')`,
        [expiredItemId, ownerId, `/api/files/${expiredImage.id}`],
      );
      await client.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status, lost_item_id)
         VALUES ($1, $2, 'lost_item', $3, 'expired-owner.png', 'image/png',
                 $4, $5, 'active', $6)`,
        [
          expiredImage.id,
          ownerId,
          expiredImage.storageKey,
          expiredImage.sizeBytes,
          expiredImage.sha256,
          expiredItemId,
        ],
      );
    });
    lostItemIds.push(expiredItemId);

    const ownerDetail = await getLostItem(
      authenticatedRequest(ownerToken),
      { params: Promise.resolve({ id: expiredItemId }) },
    );
    expect(ownerDetail.status).toBe(200);

    const memberDetail = await getLostItem(
      authenticatedRequest(memberToken),
      { params: Promise.resolve({ id: expiredItemId }) },
    );
    expect(memberDetail.status).toBe(404);

    const ownerImage = await serveFile(
      authenticatedRequest(ownerToken),
      { params: Promise.resolve({ id: expiredImage.id }) },
    );
    expect(ownerImage.status).toBe(200);
    expect(ownerImage.headers.get("cache-control")).toContain("no-store");

    const memberImage = await serveFile(
      authenticatedRequest(memberToken),
      { params: Promise.resolve({ id: expiredImage.id }) },
    );
    expect(memberImage.status).toBe(404);

    const signedOutDetail = await getLostItem(
      authenticatedRequest(""),
      { params: Promise.resolve({ id: expiredItemId }) },
    );
    expect(signedOutDetail.status).toBe(401);

    const signedOutImage = await serveFile(
      authenticatedRequest(""),
      { params: Promise.resolve({ id: expiredImage.id }) },
    );
    expect(signedOutImage.status).toBe(401);
  });

  it("archives a live expired lost item and queues then deletes its image retryably", async () => {
    const archivedItemId = randomUUID();
    const archivedImage = await uploadPrivateFile(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 3, 4]),
      "archival-photo.png",
      "lost-items",
    );
    createdFileIds.push(archivedImage.id);
    storageKeys.push(archivedImage.storageKey);

    await transaction(async (client) => {
      await client.query(
        `INSERT INTO public.lost_items
         (id, user_id, title, description, category, location,
          item_image_url, created_at)
         VALUES ($1, $2, 'Archival fixture', 'Synthetic archive item',
                 'other', 'Test location', $3, NOW() - INTERVAL '8 days')`,
        [archivedItemId, ownerId, `/api/files/${archivedImage.id}`],
      );
      await client.query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type,
          size_bytes, sha256, status, lost_item_id)
         VALUES ($1, $2, 'lost_item', $3, 'archival-photo.png', 'image/png',
                 $4, $5, 'active', $6)`,
        [
          archivedImage.id,
          ownerId,
          archivedImage.storageKey,
          archivedImage.sizeBytes,
          archivedImage.sha256,
          archivedItemId,
        ],
      );
    });

    const firstArchive = await ownerFixturePool.query(
      "SELECT public.cleanup_expired_items() AS cleanup_expired_items",
    );
    expect(firstArchive.rows[0].cleanup_expired_items.archived_count).toBeGreaterThanOrEqual(1);

    const liveItem = await ownerFixturePool.query(
      "SELECT id FROM public.lost_items WHERE id = $1",
      [archivedItemId],
    );
    expect(liveItem.rows).toHaveLength(0);

    const archiveRow = await ownerFixturePool.query(
      "SELECT id FROM public.lost_items_archive WHERE id = $1",
      [archivedItemId],
    );
    expect(archiveRow.rows).toHaveLength(1);

    const queuedAsset = await ownerFixturePool.query(
      "SELECT status, lost_item_id FROM public.file_assets WHERE id = $1",
      [archivedImage.id],
    );
    expect(queuedAsset.rows).toEqual([
      { status: "pending_deletion", lost_item_id: null },
    ]);

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBeGreaterThanOrEqual(1);
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBe(0);
    } finally {
      cronClient.release();
    }

    const deletedAsset = await ownerFixturePool.query(
      "SELECT id FROM public.file_assets WHERE id = $1",
      [archivedImage.id],
    );
    expect(deletedAsset.rows).toHaveLength(0);
    await expect(
      readFile(path.join(testStorageRoot, archivedImage.storageKey)),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("allows an owner to read a temporary upload but denies another signed-in member", async () => {
    const ownerResponse = await serveFile(authenticatedRequest(ownerToken), {
      params: Promise.resolve({ id: temporaryAsset.id }),
    });
    expect(ownerResponse.status).toBe(200);
    expect(new Uint8Array(await ownerResponse.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );

    const unrelatedMemberResponse = await serveFile(authenticatedRequest(memberToken), {
      params: Promise.resolve({ id: temporaryAsset.id }),
    });
    expect(unrelatedMemberResponse.status).toBe(404);

    const csrfToken = randomUUID();
    const unrelatedDelete = await deleteTemporaryUpload(
      authenticatedDeleteRequest(memberToken, temporaryAsset.id, csrfToken),
    );
    expect(unrelatedDelete.status).toBe(404);

    const legacyPathDelete = await deleteTemporaryUpload(
      legacyPathDeleteRequest(
        memberToken,
        `/uploads/resources/${ownerId}/${temporaryAsset.storage_key}`,
        csrfToken,
      ),
    );
    expect(legacyPathDelete.status).toBe(400);

    const concurrentDeletes = await Promise.all([
      deleteTemporaryUpload(
        authenticatedDeleteRequest(ownerToken, temporaryAsset.id, csrfToken),
      ),
      deleteTemporaryUpload(
        authenticatedDeleteRequest(ownerToken, temporaryAsset.id, csrfToken),
      ),
    ]);
    expect(concurrentDeletes.map((response) => response.status).sort()).toEqual([
      200,
      404,
    ]);
    const deletedFileResponse = await serveFile(authenticatedRequest(ownerToken), {
      params: Promise.resolve({ id: temporaryAsset.id }),
    });
    expect(deletedFileResponse.status).toBe(404);
  });

  it("dry-runs and migrates a legacy reference transactionally while retaining its source", async () => {
    const legacyResourceId = randomUUID();
    const legacyFilename = "legacy-course-notes.pdf";
    const ownerDirectory = path.join(testStorageRoot, "resources", ownerId);
    const legacyFile = path.join(ownerDirectory, legacyFilename);
    const legacyReference = `/uploads/resources/${ownerId}/${legacyFilename}`;
    const content = Buffer.from("%PDF-1.4\ndisposable legacy fixture\n%%EOF");
    await mkdir(ownerDirectory, { recursive: true });
    await writeFile(legacyFile, content);
    legacyFiles.push(legacyFile);
    resourceIds.push(legacyResourceId);
    await query(
      `INSERT INTO public.resources
       (id, title, category, subject, file_url, file_name, file_size, file_type, uploaded_by)
       VALUES ($1, 'Disposable legacy migration test', 'notes', 'Test', $2, 'Course Notes.pdf', $3, 'application/pdf', $4)`,
      [legacyResourceId, legacyReference, content.length, ownerId],
    );

    const migrationScript = path.resolve(
      process.cwd(),
      "scripts",
      "migrate-private-uploads.js",
    );
    const migrationEnv = {
      ...process.env,
      LEGACY_UPLOAD_STORAGE_DIR: testStorageRoot,
      UPLOAD_STORAGE_DIR: testStorageRoot,
    };
    const dryRun = JSON.parse(
      execFileSync(process.execPath, [migrationScript], {
        encoding: "utf8",
        env: migrationEnv,
      }),
    );
    expect(dryRun).toMatchObject({
      mode: "dry-run",
      totalLegacyReferences: 1,
      eligible: 1,
      migrated: 0,
      rejected: 0,
      originalsRetained: true,
    });

    const unchangedResource = await query<{ file_url: string }>(
      "SELECT file_url FROM public.resources WHERE id = $1",
      [legacyResourceId],
    );
    expect(unchangedResource.rows[0].file_url).toBe(legacyReference);
    expect(
      await query(
        "SELECT id FROM public.file_assets WHERE legacy_reference = $1",
        [legacyReference],
      ),
    ).toMatchObject({ rowCount: 0 });

    const applied = JSON.parse(
      execFileSync(process.execPath, [migrationScript, "--apply", "--backup-verified"], {
        encoding: "utf8",
        env: migrationEnv,
      }),
    );
    expect(applied).toMatchObject({
      mode: "apply",
      totalLegacyReferences: 1,
      eligible: 1,
      migrated: 1,
      rejected: 0,
      originalsRetained: true,
    });

    const migratedResult = await query<{
      id: string;
      storage_key: string;
      file_url: string;
      legacy_reference: string;
      sha256: string;
    }>(
      `SELECT f.id, f.storage_key, r.file_url, f.legacy_reference, f.sha256
       FROM public.file_assets f
       JOIN public.resources r ON r.id = f.resource_id
       WHERE f.legacy_reference = $1`,
      [legacyReference],
    );
    const migrated = migratedResult.rows[0];
    expect(migrated.file_url).toBe(`/api/files/${migrated.id}`);
    expect(migrated.legacy_reference).toBe(legacyReference);
    expect(migrated.storage_key).toMatch(/^resources\/[0-9a-f-]+\.pdf$/i);
    expect(migrated.sha256).toBe(createHash("sha256").update(content).digest("hex"));
    expect(await readFile(legacyFile)).toEqual(content);
    createdFileIds.push(migrated.id);
    storageKeys.push(migrated.storage_key);

    const rerun = JSON.parse(
      execFileSync(process.execPath, [migrationScript], {
        encoding: "utf8",
        env: migrationEnv,
      }),
    );
    expect(rerun).toMatchObject({
      mode: "dry-run",
      totalLegacyReferences: 0,
      eligible: 0,
      migrated: 0,
      rejected: 0,
      originalsRetained: true,
    });

    const response = await serveFile(authenticatedRequest(memberToken), {
      params: Promise.resolve({ id: migrated.id }),
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(content.toString());
  });

  it("revokes the owner session and rejects the old token on the protected file API", async () => {
    await signOut(ownerToken);

    const response = await serveFile(authenticatedRequest(ownerToken), {
      params: Promise.resolve({ id: activeAsset.id }),
    });
    expect(response.status).toBe(401);

    const before = await ownerFixturePool.query(
      `SELECT title, file_url, downloads, views, verified
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    const revokedEdit = await updateResource(
      authenticatedJsonMutation(
        `http://localhost/api/resources/${resourceId}`,
        ownerToken,
        { title: "revoked session edit" },
        "PATCH",
      ),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(revokedEdit.status).toBe(401);
    const after = await ownerFixturePool.query(
      `SELECT title, file_url, downloads, views, verified
       FROM public.resources WHERE id = $1`,
      [resourceId],
    );
    expect(after.rows).toEqual(before.rows);
  });

  it("saves and serves a profile picture for a newly created account", async () => {
    const newUserId = randomUUID();
    const newUserEmail = `private-profile-${randomUUID()}@example.test`;
    const newUserToken = await generateJWT(newUserId, newUserEmail);
    additionalUserIds.push(newUserId);
    await createIdentity(newUserId, newUserEmail, newUserToken);

    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=",
      "base64",
    );
    const uploadResponse = await uploadFile(
      authenticatedUploadMutation(
        newUserToken,
        png,
        "new-account-profile.png",
        "image/png",
        "profile",
      ),
    );
    expect(uploadResponse.status).toBe(200);
    const { data: uploaded } = await uploadResponse.json();
    createdFileIds.push(uploaded.assetId);

    const invalidPictureUpload = await uploadFile(
      authenticatedUploadMutation(
        newUserToken,
        png,
        "invalid-update-picture.png",
        "image/png",
        "profile",
      ),
    );
    expect(invalidPictureUpload.status).toBe(200);
    const { data: invalidPicture } = await invalidPictureUpload.json();
    createdFileIds.push(invalidPicture.assetId);
    const invalidPictureAsset = await ownerFixturePool.query<{ storage_key: string }>(
      "SELECT storage_key FROM public.file_assets WHERE id = $1",
      [invalidPicture.assetId],
    );
    storageKeys.push(invalidPictureAsset.rows[0].storage_key);

    const updateResponse = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        newUserToken,
        {
          name: "Profile Update Student",
          roll_number: null,
          semester: null,
          branch: null,
          profile_picture_asset_id: uploaded.assetId,
        },
        "PATCH",
      ),
    );
    expect(updateResponse.status).toBe(200);
    const updateBody = await updateResponse.json();
    expect(updateBody.data.profile_picture).toBe(uploaded.reference);

    const persistedProfile = await ownerFixturePool.query(
      `SELECT name, roll_number, semester, branch, profile_picture
       FROM public.profiles WHERE id = $1`,
      [newUserId],
    );
    expect(persistedProfile.rows).toEqual([
      {
        name: "Profile Update Student",
        roll_number: null,
        semester: null,
        branch: null,
        profile_picture: uploaded.reference,
      },
    ]);

    const profileBeforeInvalidEdit = await ownerFixturePool.query(
      `SELECT name, roll_number, semester, branch, profile_picture
       FROM public.profiles WHERE id = $1`,
      [newUserId],
    );
    const invalidProfileEdit = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        newUserToken,
        {
          name: "Must not persist",
          semester: 0,
          profile_picture_asset_id: invalidPicture.assetId,
        },
        "PATCH",
      ),
    );
    expect(invalidProfileEdit.status).toBe(400);
    const profileAfterInvalidEdit = await ownerFixturePool.query(
      `SELECT name, roll_number, semester, branch, profile_picture
       FROM public.profiles WHERE id = $1`,
      [newUserId],
    );
    expect(profileAfterInvalidEdit.rows).toEqual(profileBeforeInvalidEdit.rows);
    const unconsumedPicture = await ownerFixturePool.query(
      `SELECT status, owner_id FROM public.file_assets WHERE id = $1`,
      [invalidPicture.assetId],
    );
    expect(unconsumedPicture.rows).toEqual([
      { status: "temporary", owner_id: newUserId },
    ]);
    await expect(
      readFile(path.join(testStorageRoot, invalidPictureAsset.rows[0].storage_key)),
    ).resolves.toEqual(png);

    const refreshedSession = await getSession(
      authenticatedRequest(newUserToken),
    );
    expect(refreshedSession.status).toBe(200);
    expect((await refreshedSession.json()).user.profile_picture).toBe(
      uploaded.reference,
    );

    const imageResponse = await serveFile(
      authenticatedRequest(newUserToken),
      { params: Promise.resolve({ id: uploaded.assetId }) },
    );
    expect(imageResponse.status).toBe(200);
    expect(imageResponse.headers.get("content-type")).toBe("image/png");
  });

  it("cascades account data while preserving uploaded resources and their files", async () => {
    const currentUploaderResponse = await getResource(
      authenticatedResourceRequest(memberToken),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(currentUploaderResponse.status).toBe(200);
    const currentUploaderBody = await currentUploaderResponse.json();
    expect(currentUploaderBody.profile_name).toBe("Disposable Test User");
    expect(currentUploaderBody).not.toHaveProperty("uploaded_by");
    expect(currentUploaderBody).not.toHaveProperty("email");
    expect(currentUploaderBody).not.toHaveProperty("profile_email");

    await ownerFixturePool.query(
      `INSERT INTO public.ratings (resource_id, user_id, rating)
       VALUES ($1, $2, 5)`,
      [resourceId, ownerId],
    );
    await ownerFixturePool.query(
      `INSERT INTO public.security_audit_log (event_type, severity, user_id)
       VALUES ('account-deletion-fixture', 'low', $1)`,
      [ownerId],
    );
    await ownerFixturePool.query(
      `INSERT INTO public.lost_items_archive
       SELECT item.*, NOW(), 'account-deletion-fixture'
       FROM public.lost_items AS item
       WHERE item.id = $1`,
      [lostItemId],
    );
    await ownerFixturePool.query(
      `INSERT INTO public.assignments (user_id, title, due_date)
       VALUES ($1, 'Disposable account deletion assignment', NOW() + INTERVAL '1 day')`,
      [ownerId],
    );

    await ownerFixturePool.query("DELETE FROM auth.users WHERE id = $1", [
      ownerId,
    ]);

    const pastUploaderResponse = await getResource(
      authenticatedResourceRequest(memberToken),
      { params: Promise.resolve({ id: resourceId }) },
    );
    expect(pastUploaderResponse.status).toBe(200);
    const pastUploaderBody = await pastUploaderResponse.json();
    expect(pastUploaderBody.profile_name).toBe("Past user");
    expect(pastUploaderBody).not.toHaveProperty("uploaded_by");
    expect(pastUploaderBody).not.toHaveProperty("email");
    expect(pastUploaderBody).not.toHaveProperty("profile_email");

    const retainedResource = await ownerFixturePool.query(
      "SELECT uploaded_by FROM public.resources WHERE id = $1",
      [resourceId],
    );
    expect(retainedResource.rows).toEqual([{ uploaded_by: null }]);

    const retainedAsset = await ownerFixturePool.query(
      `SELECT owner_id, status, resource_id
       FROM public.file_assets WHERE id = $1`,
      [activeAsset.id],
    );
    expect(retainedAsset.rows).toEqual([
      { owner_id: null, status: "active", resource_id: resourceId },
    ]);

    const deletedAccountData = await ownerFixturePool.query(
      `SELECT
         (SELECT COUNT(*) FROM public.profiles WHERE id = $1) AS profiles,
         (SELECT COUNT(*) FROM public.assignments WHERE user_id = $1) AS assignments,
         (SELECT COUNT(*) FROM public.ratings WHERE user_id = $1) AS ratings,
         (SELECT COUNT(*) FROM public.lost_items WHERE user_id = $1) AS lost_items,
         (SELECT COUNT(*) FROM public.lost_items_archive WHERE user_id = $1) AS archived_lost_items,
         (SELECT COUNT(*) FROM public.security_audit_log WHERE user_id = $1) AS security_events,
         (SELECT COUNT(*) FROM auth.sessions WHERE user_id = $1) AS sessions`,
      [ownerId],
    );
    expect(deletedAccountData.rows[0]).toEqual({
      profiles: "0",
      assignments: "0",
      ratings: "0",
      lost_items: "0",
      archived_lost_items: "0",
      security_events: "0",
      sessions: "0",
    });

    const queuedAssets = await ownerFixturePool.query(
      `SELECT id, owner_id, status, lost_item_id
       FROM public.file_assets
       WHERE id = ANY($1::uuid[])
       ORDER BY id`,
      [[activeImageAsset.id]],
    );
    expect(queuedAssets.rows).toHaveLength(1);
    expect(queuedAssets.rows).toEqual(
      expect.arrayContaining([
        {
          id: activeImageAsset.id,
          owner_id: null,
          status: "pending_deletion",
          lost_item_id: null,
        },
      ]),
    );

    const cronClient = await cronFixturePool.connect();
    try {
      await expect(
        cleanupExpiredPrivateFiles(cronClient, testStorageRoot),
      ).resolves.toBeGreaterThanOrEqual(1);
    } finally {
      cronClient.release();
    }

    const cleanedAsset = await ownerFixturePool.query(
      "SELECT id FROM public.file_assets WHERE id = $1",
      [activeImageAsset.id],
    );
    expect(cleanedAsset.rows).toHaveLength(0);
    await expect(
      readFile(path.join(testStorageRoot, activeImageAsset.storage_key)),
    ).rejects.toMatchObject({ code: "ENOENT" });

    const fileResponse = await serveFile(authenticatedRequest(memberToken), {
      params: Promise.resolve({ id: activeAsset.id }),
    });
    expect(fileResponse.status).toBe(200);
    expect(await fileResponse.text()).toContain("%PDF-1.4");
  });
});
