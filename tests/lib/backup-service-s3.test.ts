/** @jest-environment node */

jest.mock("child_process", () => ({
  execFile: jest.fn(),
  spawn: jest.fn(),
}));
jest.mock("pg", () => ({ Client: jest.fn() }));
jest.mock("../../scripts/private-object-storage", () => ({
  downloadPrivateObjectToFile: jest.fn(),
  getPrivateStorageConfig: jest.fn(),
  validateStorageKey: (key: string) => key,
}));

import { createHash } from "crypto";
import { EventEmitter } from "events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "fs/promises";
import { PassThrough } from "stream";
import os from "os";
import path from "path";

describe("paired S3 object backups", () => {
  const previousBackupDir = process.env.BACKUP_DIR;
  const previousDatabasePassword = process.env.DB_BACKUP_PASSWORD;
  const previousStorageBackend = process.env.UPLOAD_STORAGE_BACKEND;
  const previousDirectDatabaseUrl = process.env.DATABASE_DIRECT_URL;
  const previousBackupAccessKey = process.env.S3_BACKUP_ACCESS_KEY_ID;
  const previousBackupSecretKey = process.env.S3_BACKUP_SECRET_ACCESS_KEY;
  let root: string;
  let backupDir: string;
  let service: typeof import("../../scripts/backup-service");
  let childProcess: {
    execFile: jest.Mock;
    spawn: jest.Mock;
  };
  let pgMock: { Client: jest.Mock };
  let storageMock: {
    downloadPrivateObjectToFile: jest.Mock;
    getPrivateStorageConfig: jest.Mock;
  };

  const objects = [
    {
      storage_key:
        "resources/12345678-1234-1234-1234-123456789abc-0123456789abcdef-first.pdf",
      bytes: Buffer.from("synthetic first object"),
    },
    {
      storage_key:
        "profiles/22345678-1234-1234-1234-123456789abc-1123456789abcdef-second.png",
      bytes: Buffer.from("synthetic second object"),
    },
  ];

  beforeEach(async () => {
    jest.resetModules();
    childProcess = require("child_process");
    pgMock = require("pg");
    storageMock = require("../../scripts/private-object-storage");
    jest.clearAllMocks();
    root = await mkdtemp(path.join(os.tmpdir(), "campus-backup-s3-"));
    backupDir = path.join(root, "backups");
    await mkdir(backupDir);

    process.env.BACKUP_DIR = backupDir;
    process.env.DB_BACKUP_PASSWORD = "synthetic-backup-secret";
    process.env.UPLOAD_STORAGE_BACKEND = "s3";
    process.env.S3_BACKUP_ACCESS_KEY_ID = "synthetic-read-id";
    process.env.S3_BACKUP_SECRET_ACCESS_KEY = "synthetic-read-secret";
    delete process.env.DATABASE_DIRECT_URL;

    storageMock.getPrivateStorageConfig.mockReturnValue({
      backend: "s3",
      endpoint: "https://objects.example.test",
      region: "test-region",
      bucket: "private-test",
      accessKeyId: process.env.S3_BACKUP_ACCESS_KEY_ID,
      secretAccessKey: process.env.S3_BACKUP_SECRET_ACCESS_KEY,
      forcePathStyle: true,
    });
    storageMock.downloadPrivateObjectToFile.mockImplementation(
      async (key: string, destination: string) => {
        const object = objects.find((candidate) => candidate.storage_key === key);
        if (!object) throw new Error("unexpected object key");
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, object.bytes);
      },
    );

    const databaseQuery = jest.fn(async (sql: string) => {
      if (sql.includes("pg_export_snapshot")) {
        return { rows: [{ snapshot_id: "00000001-00000001-1" }] };
      }
      if (sql.includes("FROM public.file_assets")) {
        return {
          rows: objects.map((object) => ({
            storage_key: object.storage_key,
            sha256: createHash("sha256").update(object.bytes).digest("hex"),
            size_bytes: String(object.bytes.length),
          })),
        };
      }
      return { rows: [] };
    });
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: databaseQuery,
    }));

    childProcess.spawn.mockImplementation(() => {
      const process = new EventEmitter() as EventEmitter & {
        stdout: PassThrough;
        kill: jest.Mock;
      };
      process.stdout = new PassThrough();
      process.kill = jest.fn();
      setImmediate(() => {
        process.stdout.end("synthetic SQL dump");
        process.emit("close", 0);
      });
      return process;
    });
    childProcess.execFile.mockImplementation(
      (
        _command: string,
        args: string[],
        _options: unknown,
        callback: (error: Error | null) => void,
      ) => {
        void writeFile(args[1], "synthetic private object tar").then(() =>
          callback(null),
        );
      },
    );

    service = require("../../scripts/backup-service");
  });

  afterEach(async () => {
    for (const [name, previous] of [
      ["BACKUP_DIR", previousBackupDir],
      ["DB_BACKUP_PASSWORD", previousDatabasePassword],
      ["UPLOAD_STORAGE_BACKEND", previousStorageBackend],
      ["DATABASE_DIRECT_URL", previousDirectDatabaseUrl],
      ["S3_BACKUP_ACCESS_KEY_ID", previousBackupAccessKey],
      ["S3_BACKUP_SECRET_ACCESS_KEY", previousBackupSecretKey],
    ] as const) {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    }
    await rm(root, { recursive: true, force: true });
  });

  it("archives and verifies only objects from the exported database snapshot", async () => {
    const manifest = await service.createBackup({ writePauseConfirmed: true });
    const downloadedKeys = storageMock.downloadPrivateObjectToFile.mock.calls.map(
      ([key]) => key,
    );

    expect(downloadedKeys).toEqual(objects.map((object) => object.storage_key));
    expect(manifest.objects).toEqual(
      objects.map((object) => ({
        storageKey: object.storage_key,
        sizeBytes: object.bytes.length,
        sha256: createHash("sha256").update(object.bytes).digest("hex"),
      })),
    );
    expect(await readdir(backupDir)).toHaveLength(3);
    expect(manifest.uploads.sha256).toBe(
      createHash("sha256")
        .update(
          await readFile(path.join(backupDir, manifest.uploads.filename)),
        )
        .digest("hex"),
    );
  });
});
