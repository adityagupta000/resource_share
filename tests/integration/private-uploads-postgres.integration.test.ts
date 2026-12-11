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
import {
  digestAuthToken,
  generateJWT,
  getJWTExpirationDate,
  signOut,
} from "@/lib/auth/self-hosted";
import { closePool, query, transaction } from "@/lib/database/client";
import type { PrivateFileAsset } from "@/lib/storage/assets";
import { uploadPrivateFile, deletePrivateFile } from "@/lib/storage/local";
import { cleanupExpiredPrivateFiles } from "../../scripts/private-file-storage";
import { GET as serveFile } from "@/app/api/files/[id]/route";
import { GET as getSession } from "@/app/api/auth/session/route";
import { GET as getLostItem } from "@/app/api/lost-items/[id]/route";
import { GET as getResource } from "@/app/api/resources/[id]/route";
import { PATCH as updateProfile } from "@/app/api/profile/route";
import {
  DELETE as deleteTemporaryUpload,
  POST as uploadFile,
} from "@/app/api/upload/route";
import { POST as createResource } from "@/app/api/resources/route";
import { POST as createLostItem } from "@/app/api/lost-items/route";
import { DELETE as deleteLostItem } from "@/app/api/lost-items/[id]/route";
import { assertRequiredPostgresIntegration } from "./required-postgres-env";

const storageRoot = process.env.UPLOAD_STORAGE_DIR;
assertRequiredPostgresIntegration("PRIVATE_UPLOADS_DATABASE_TEST", [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "DB_CRON_PASSWORD",
  "UPLOAD_STORAGE_DIR",
]);
if (
  process.env.CAMPUSCONNECT_REQUIRE_POSTGRES_INTEGRATION === "true" &&
  !path
    .basename(storageRoot || "")
    .startsWith("campus-private-integration-")
) {
  throw new Error(
    "UPLOAD_STORAGE_DIR must use the disposable campus-private-integration- prefix.",
  );
}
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
      [id, digestAuthToken(token), getJWTExpirationDate(token)],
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

    const updateResponse = await updateProfile(
      authenticatedJsonMutation(
        "http://localhost/api/profile",
        newUserToken,
        { profile_picture_asset_id: uploaded.assetId },
        "PATCH",
      ),
    );
    expect(updateResponse.status).toBe(200);
    const updateBody = await updateResponse.json();
    expect(updateBody.data.profile_picture).toBe(uploaded.reference);

    const persistedProfile = await ownerFixturePool.query(
      "SELECT profile_picture FROM public.profiles WHERE id = $1",
      [newUserId],
    );
    expect(persistedProfile.rows).toEqual([
      { profile_picture: uploaded.reference },
    ]);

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
