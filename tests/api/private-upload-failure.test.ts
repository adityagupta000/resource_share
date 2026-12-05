/** @jest-environment node */

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: jest.fn().mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000001",
  }),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));
jest.mock("@/lib/api-utils", () => ({
  ...jest.requireActual("@/lib/api-utils"),
  withRateLimit: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: <Handler extends (...args: never[]) => unknown>(
    handler: Handler,
  ) => handler,
}));
jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));
jest.mock("@/lib/file-validation", () => ({
  ...jest.requireActual("@/lib/file-validation"),
  validateUploadedFile: jest.fn().mockResolvedValue({ valid: true }),
}));
jest.mock("@/lib/storage/local", () => ({
  deletePrivateFile: jest.fn().mockResolvedValue(undefined),
  uploadPrivateFile: jest.fn().mockResolvedValue({
    id: "00000000-0000-4000-8000-000000000002",
    storageKey: "resources/00000000-0000-4000-8000-000000000002.pdf",
    sha256: "a".repeat(64),
    sizeBytes: 18,
    originalName: "notes.pdf",
  }),
  validateFileSize: jest.fn().mockReturnValue(true),
  validateFileType: jest.fn().mockReturnValue(true),
  isAllowedExtension: jest.fn().mockReturnValue(true),
}));

import { NextRequest } from "next/server";
import { File as NodeFile } from "buffer";
import { logger } from "@/lib/logger";
import { query } from "@/lib/database/client";
import { deletePrivateFile, uploadPrivateFile } from "@/lib/storage/local";
import {
  validateFileType,
  isAllowedExtension,
} from "@/lib/storage/local";
import {
  IMAGE_MAX_BYTES,
  validateUploadedFile,
} from "@/lib/file-validation";
import { POST } from "@/app/api/upload/route";

describe("private upload database failure cleanup", () => {
  const originalFileConstructor = globalThis.File;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(query).mockRejectedValue(new Error("synthetic database outage"));
    Object.defineProperty(globalThis, "File", {
      configurable: true,
      value: NodeFile,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "File", {
      configurable: true,
      value: originalFileConstructor,
    });
  });

  it("removes uploaded bytes when the inventory insert fails", async () => {
    const file = new File([Buffer.from("%PDF-1.4 synthetic")], "notes.pdf", {
      type: "application/pdf",
    });
    const formData = new FormData();
    formData.set("file", file);
    formData.set("type", "resource");
    const request = new NextRequest("http://localhost/api/upload", {
      method: "POST",
      body: formData,
    });

    const response = await POST(request);

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("database outage");
    expect(query).toHaveBeenCalledTimes(1);
    expect(deletePrivateFile).toHaveBeenCalledWith(
      "resources/00000000-0000-4000-8000-000000000002.pdf",
    );
  });

  it("logs a sanitized database constraint for inventory failures", async () => {
    jest.mocked(query).mockRejectedValue(
      Object.assign(new Error("private database detail"), {
        code: "23503",
        constraint: "file_assets_owner_id_fkey",
        detail: "private row detail",
      }),
    );
    const logError = jest.spyOn(logger, "error").mockImplementation(() => {});
    const file = new File([Buffer.from("%PDF-1.4 synthetic")], "notes.pdf", {
      type: "application/pdf",
    });
    const formData = new FormData();
    formData.set("file", file);
    formData.set("type", "resource");

    try {
      const response = await POST(
        new NextRequest("http://localhost/api/upload", {
          method: "POST",
          body: formData,
        }),
      );

      expect(response.status).toBe(500);
      expect(logError).toHaveBeenCalledWith(
        "upload.failed",
        expect.any(Error),
        expect.objectContaining({
          stage: "database_record",
          errorCategory: "23503",
          errorCode: "23503",
          databaseConstraint: "file_assets_owner_id_fkey",
        }),
      );
      const serializedLog = JSON.stringify(logError.mock.calls);
      expect(serializedLog).not.toContain("private database detail");
      expect(serializedLog).not.toContain("private row detail");
    } finally {
      logError.mockRestore();
    }
  });

  it("returns an inline file error when an image exceeds the shared limit", async () => {
    const file = new File(
      [Buffer.alloc(IMAGE_MAX_BYTES + 1)],
      "too-large.png",
      { type: "image/png" },
    );
    const formData = new FormData();
    formData.set("file", file);
    formData.set("type", "image");

    const response = await POST(
      new NextRequest("http://localhost/api/upload", {
        method: "POST",
        body: formData,
      }),
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      fieldErrors: {
        file: `Image must not exceed ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB. Choose a smaller image.`,
      },
    });
    expect(uploadPrivateFile).not.toHaveBeenCalled();
  });

  it("returns the typed private asset reference from the upload API", async () => {
    jest.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as never);
    const file = new File([Buffer.from("%PDF-1.4 synthetic")], "notes.pdf", {
      type: "application/pdf",
    });
    const formData = new FormData();
    formData.set("file", file);
    formData.set("type", "resource");
    const request = new NextRequest("http://localhost/api/upload", {
      method: "POST",
      body: formData,
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        assetId: "00000000-0000-4000-8000-000000000002",
        reference: "/api/files/00000000-0000-4000-8000-000000000002",
        fileName: "notes.pdf",
        fileSize: 18,
        fileType: "application/pdf",
      },
    });
    expect(uploadPrivateFile).toHaveBeenCalledWith(
      expect.any(Buffer),
      "notes.pdf",
      "resource",
      "application/pdf",
    );
  });

  it("stores profile images as temporary profile assets", async () => {
    jest.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as never);
    const file = new File([Buffer.from("synthetic image")], "profile.png", {
      type: "image/png",
    });
    const formData = new FormData();
    formData.set("file", file);
    formData.set("type", "profile");

    const response = await POST(new NextRequest("http://localhost/api/upload", {
      method: "POST",
      body: formData,
    }));

    expect(response.status).toBe(200);
    expect(uploadPrivateFile).toHaveBeenCalledWith(
      expect.any(Buffer),
      "profile.png",
      "profile",
      "image/png",
    );
    expect(jest.mocked(query).mock.calls[0][1]?.[2]).toBe("profile");
  });

  it("logs the object-write stage and provider code without exposing error details", async () => {
    const originalEndpoint = process.env.S3_ENDPOINT;
    const originalBucket = process.env.S3_BUCKET;
    const originalAccessKey = process.env.S3_ACCESS_KEY_ID;
    const originalSecretKey = process.env.S3_SECRET_ACCESS_KEY;
    const originalBackend = process.env.UPLOAD_STORAGE_BACKEND;
    process.env.UPLOAD_STORAGE_BACKEND = "local";
    process.env.S3_ENDPOINT =
      "https://not-a-secret:secret-value@objects.example.test/path?signature=signed-value";
    process.env.S3_BUCKET = "campusconnect-files";
    process.env.S3_ACCESS_KEY_ID = "app-key-id";
    process.env.S3_SECRET_ACCESS_KEY = "app-secret-value";
    jest.mocked(uploadPrivateFile).mockRejectedValue(
      Object.assign(new Error("signed-value secret-value"), {
        name: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
      }),
    );
    const logError = jest.spyOn(logger, "error").mockImplementation(() => {});

    try {
      const file = new File([Buffer.from("%PDF-1.4 synthetic")], "notes.pdf", {
        type: "application/pdf",
      });
      const formData = new FormData();
      formData.set("file", file);
      formData.set("type", "resource");
      const response = await POST(new NextRequest("http://localhost/api/upload", {
        method: "POST",
        body: formData,
      }));

      expect(response.status).toBe(500);
      expect(logError).toHaveBeenCalledWith(
        "upload.failed",
        expect.any(Error),
        expect.objectContaining({
          stage: "object_write",
          backend: "local",
          appCredentialPairConfigured: true,
          providerErrorCode: "AccessDenied",
          providerHttpStatus: 403,
        }),
      );
      const serializedLog = JSON.stringify(logError.mock.calls);
      expect(serializedLog).not.toContain("secret-value");
      expect(serializedLog).not.toContain("signed-value");
      expect(serializedLog).not.toContain("app-secret-value");
      expect(serializedLog).not.toContain("objects.example.test");
      expect(serializedLog).not.toContain("campusconnect-files");
      expect(serializedLog).not.toContain(
        "00000000-0000-4000-8000-000000000001",
      );
    } finally {
      logError.mockRestore();
      if (originalEndpoint === undefined) delete process.env.S3_ENDPOINT;
      else process.env.S3_ENDPOINT = originalEndpoint;
      if (originalBucket === undefined) delete process.env.S3_BUCKET;
      else process.env.S3_BUCKET = originalBucket;
      if (originalAccessKey === undefined) delete process.env.S3_ACCESS_KEY_ID;
      else process.env.S3_ACCESS_KEY_ID = originalAccessKey;
      if (originalSecretKey === undefined) delete process.env.S3_SECRET_ACCESS_KEY;
      else process.env.S3_SECRET_ACCESS_KEY = originalSecretKey;
      if (originalBackend === undefined) delete process.env.UPLOAD_STORAGE_BACKEND;
      else process.env.UPLOAD_STORAGE_BACKEND = originalBackend;
    }
  });
});

it("rejects missing file and malformed upload parts", async () => {
  const missing = new NextRequest("http://localhost/api/upload", {
    method: "POST",
    body: JSON.stringify({ type: "resource" }),
    headers: { "content-type": "application/json" },
  });
  const missingResponse = await POST(missing);
  expect(missingResponse.status).toBe(400);

  const malformed = new NextRequest("http://localhost/api/upload", {
    method: "POST",
    body: "not multipart",
    headers: { "content-type": "text/plain" },
  });
  const malformedResponse = await POST(malformed);
  expect(malformedResponse.status).toBe(400);
  expect(uploadPrivateFile).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

it("returns 415 for unsupported or mismatched file formats", async () => {
  jest.mocked(validateFileType).mockReturnValue(false);
  jest.mocked(isAllowedExtension).mockReturnValue(false);

  const file = new File([Buffer.from("not a pdf")], "notes.pdf", {
    type: "text/html",
  });
  const form = new FormData();
  form.set("file", file);
  form.set("type", "resource");
  const response = await POST(new NextRequest(
    "http://localhost/api/upload",
    { method: "POST", body: form },
  ));
  expect(response.status).toBe(415);
  expect(validateUploadedFile).not.toHaveBeenCalled();
  expect(uploadPrivateFile).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});
