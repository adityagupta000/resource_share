/** @jest-environment node */

const mockS3Send = jest.fn();
const mockS3Commands: Array<{ name: string; input: Record<string, unknown> }> = [];

function mockS3Module() {
  class Command {
    input: Record<string, unknown>;

    constructor(input: Record<string, unknown>) {
      this.input = input;
      mockS3Commands.push({ name: this.constructor.name, input });
    }
  }
  class S3Client {
    send(command: unknown) {
      return mockS3Send(command);
    }
    destroy() {}
  }
  return {
    S3Client,
    PutObjectCommand: class PutObjectCommand extends Command {},
    GetObjectCommand: class GetObjectCommand extends Command {},
    DeleteObjectCommand: class DeleteObjectCommand extends Command {},
    ListObjectsV2Command: class ListObjectsV2Command extends Command {},
  };
}

import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type { PrivateFileAsset } from "@/lib/storage/assets";
import type { uploadPrivateFile as UploadPrivateFile } from "@/lib/storage/local";
import type { servePrivateFile as ServePrivateFile } from "@/lib/storage/server";
import type { getPrivateStorageConfig as GetPrivateStorageConfig } from "../../scripts/private-object-storage";
import type { cleanupExpiredPrivateFiles as CleanupExpiredPrivateFiles } from "../../scripts/private-file-storage";

let uploadPrivateFile: typeof UploadPrivateFile;
let deletePrivateFile: typeof import("@/lib/storage/local").deletePrivateFile;
let servePrivateFile: typeof ServePrivateFile;
let getPrivateStorageConfig: typeof GetPrivateStorageConfig;
let cleanupExpiredPrivateFiles: typeof CleanupExpiredPrivateFiles;

const S3_ENV = {
  UPLOAD_STORAGE_BACKEND: "s3",
  S3_ENDPOINT: "https://objects.example.test",
  S3_REGION: "ap-southeast-1",
  S3_BUCKET: "campusconnect-private-test",
  S3_ACCESS_KEY_ID: "synthetic-access-key",
  S3_SECRET_ACCESS_KEY: "synthetic-secret-key",
  S3_FORCE_PATH_STYLE: "true",
};
const FILE_ID = "00000000-0000-4000-8000-000000000001";

describe("private S3-compatible storage", () => {
  const originalEnvironment: Record<string, string | undefined> = {};

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockS3Commands.length = 0;
    jest.doMock("@aws-sdk/client-s3", mockS3Module);
    ({ uploadPrivateFile, deletePrivateFile } = require("@/lib/storage/local"));
    ({ servePrivateFile } = require("@/lib/storage/server"));
    ({ getPrivateStorageConfig } = require("../../scripts/private-object-storage"));
    ({ cleanupExpiredPrivateFiles } = require("../../scripts/private-file-storage"));
    for (const [name, value] of Object.entries(S3_ENV)) {
      originalEnvironment[name] = process.env[name];
      process.env[name] = value;
    }
  });

  afterEach(() => {
    for (const name of Object.keys(S3_ENV)) {
      const value = originalEnvironment[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("writes private upload bytes with server-side MIME metadata and a SHA-256 digest", async () => {
    mockS3Send.mockResolvedValue({});
    const bytes = Buffer.from("%PDF-synthetic");
    const uploaded = await uploadPrivateFile(
      bytes,
      "notes.pdf",
      "resource",
      "application/pdf",
    );

    expect(uploaded.sha256).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
    expect(uploaded.sizeBytes).toBe(bytes.length);
    expect(mockS3Commands[0]).toMatchObject({
      name: "PutObjectCommand",
      input: {
        Bucket: S3_ENV.S3_BUCKET,
        Key: uploaded.storageKey,
        Body: bytes,
        ContentType: "application/pdf",
      },
    });
  });

  it("streams full and ranged private objects and rejects an invalid range without an S3 read", async () => {
    const bytes = Buffer.from("0123456789");
    mockS3Send.mockImplementation(async (command: { input: { Range?: string } }) => ({
      Body: Readable.from([
        command.input.Range ? bytes.subarray(2, 6) : bytes,
      ]),
      ContentLength: command.input.Range ? 4 : bytes.length,
    }));
    const asset: PrivateFileAsset = {
      id: FILE_ID,
      owner_id: "00000000-0000-4000-8000-000000000002",
      purpose: "resource",
      storage_key:
        "resources/00000000-0000-4000-8000-000000000003-0123456789abcdef-notes.pdf",
      original_name: "notes.pdf",
      content_type: "application/pdf",
      size_bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      status: "active",
      resource_id: "00000000-0000-4000-8000-000000000004",
      lost_item_id: null,
    };

    const full = await servePrivateFile(
      asset,
      { headers: new Headers() },
    );
    expect(full.status).toBe(200);
    expect(Buffer.from(await full.arrayBuffer())).toEqual(bytes);

    const ranged = await servePrivateFile(
      asset,
      { headers: new Headers({ range: "bytes=2-5" }) },
    );
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await ranged.text()).toBe("2345");
    expect(mockS3Commands.at(-1)).toMatchObject({
      name: "GetObjectCommand",
      input: { Range: "bytes=2-5" },
    });

    const readsBeforeInvalid = mockS3Commands.filter(
      (command) => command.name === "GetObjectCommand",
    ).length;
    const invalid = await servePrivateFile(
      asset,
      { headers: new Headers({ range: "bytes=20-30" }) },
    );
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("content-range")).toBe("bytes */10");
    expect(
      mockS3Commands.filter((command) => command.name === "GetObjectCommand"),
    ).toHaveLength(readsBeforeInvalid);
  });

  it("deletes through the configured private bucket", async () => {
    mockS3Send.mockResolvedValue({});
    await deletePrivateFile(
      "profiles/00000000-0000-4000-8000-000000000005-0123456789abcdef-picture.png",
    );
    expect(mockS3Commands[0]).toMatchObject({
      name: "DeleteObjectCommand",
      input: {
        Bucket: S3_ENV.S3_BUCKET,
        Key: "profiles/00000000-0000-4000-8000-000000000005-0123456789abcdef-picture.png",
      },
    });
  });

  it("uses the same private backend for expired-object cleanup and can retry after a database failure", async () => {
    mockS3Send.mockResolvedValue({});
    const config = getPrivateStorageConfig(S3_ENV) as {
      backend: "s3";
      endpoint: string;
      region: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      forcePathStyle: boolean;
    };
    const storageKey =
      "resources/00000000-0000-4000-8000-000000000006-0123456789abcdef-expired.pdf";
    const assetRows = {
      rows: [{ id: FILE_ID, storage_key: storageKey }],
    };
    const createCleanupClient = (failDelete = false) => {
      let deleteCount = 0;
      return {
        query: jest.fn(async (sql: string) => {
          if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
            return {};
          }
          if (sql.includes("SELECT id, storage_key")) return assetRows;
          if (sql.includes("DELETE FROM public.file_assets")) {
            deleteCount += 1;
            if (failDelete && deleteCount === 1) {
              throw new Error("synthetic database write failure");
            }
            return { rowCount: 1 };
          }
          return {};
        }),
      };
    };

    const failedClient = createCleanupClient(true);
    await expect(
      cleanupExpiredPrivateFiles(failedClient, config),
    ).rejects.toThrow("synthetic database write failure");
    expect(failedClient.query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(mockS3Commands.filter(
      (command) => command.name === "DeleteObjectCommand",
    )).toHaveLength(1);

    const retryClient = createCleanupClient();
    await expect(
      cleanupExpiredPrivateFiles(retryClient, config),
    ).resolves.toBe(1);
    expect(mockS3Commands.filter(
      (command) => command.name === "DeleteObjectCommand",
    )).toHaveLength(2);
  });

  it("keeps local storage as the default and rejects incomplete or insecure S3 settings", () => {
    expect(getPrivateStorageConfig({})).toMatchObject({
      backend: "local",
    });
    expect(
      getPrivateStorageConfig({
        ...S3_ENV,
        UPLOAD_STORAGE_BACKEND: undefined,
      }),
    ).toMatchObject({
      backend: "s3",
      bucket: S3_ENV.S3_BUCKET,
    });
    expect(() =>
      getPrivateStorageConfig({ NODE_ENV: "production" }),
    ).toThrow(/S3 storage configuration is incomplete/);
    expect(() =>
      getPrivateStorageConfig({ UPLOAD_STORAGE_BACKEND: "s3" }),
    ).toThrow(/S3 storage configuration is incomplete/);
    expect(() =>
      getPrivateStorageConfig({
        ...S3_ENV,
        S3_ENDPOINT: "http://objects.example.test",
      }),
    ).toThrow(/credential-free HTTPS endpoint/);
  });
});
