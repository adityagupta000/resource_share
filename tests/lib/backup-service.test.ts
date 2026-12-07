/** @jest-environment node */

jest.mock("child_process", () => ({
  execFile: jest.fn(),
  spawn: jest.fn(),
}));
jest.mock("pg", () => ({ Client: jest.fn() }));

import { createHash } from "crypto";
import { EventEmitter } from "events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "fs/promises";
import { PassThrough } from "stream";
import { gunzipSync } from "zlib";
import os from "os";
import path from "path";

let childProcess = require("child_process") as {
  execFile: jest.Mock;
  spawn: jest.Mock;
};

function createMockDumpProcess(
  exitCode: number,
  stderrText: string | string[],
) {
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough;
    stderr: PassThrough;
    kill: jest.Mock;
  };
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = jest.fn();
  child.stderr.once("end", () => {
    child.stdout.once("end", () => child.emit("close", exitCode, null));
    child.stdout.end();
  });
  setImmediate(() => {
    if (Array.isArray(stderrText)) {
      for (const chunk of stderrText) {
        child.stderr.write(chunk);
      }
      child.stderr.end();
    } else {
      child.stderr.end(stderrText);
    }
  });
  return child;
}

describe("paired private-file backups", () => {
  const previousBackupDir = process.env.BACKUP_DIR;
  const previousUploadDir = process.env.UPLOAD_STORAGE_DIR;
  const previousRetention = process.env.BACKUP_RETENTION_DAYS;
  const previousDatabasePassword = process.env.DB_PASSWORD;
  const previousDatabaseBackupUser = process.env.DB_BACKUP_USER;
  const previousDatabaseBackupPassword = process.env.DB_BACKUP_PASSWORD;
  const previousDatabaseName = process.env.DB_NAME;
  const previousStorageBackend = process.env.UPLOAD_STORAGE_BACKEND;
  const previousDirectDatabaseUrl = process.env.DATABASE_DIRECT_URL;
  const previousExpectedNeonBranchId = process.env.EXPECTED_NEON_BRANCH_ID;
  let root: string;
  let backupDir: string;
  let uploadDir: string;
  let service: typeof import("../../scripts/backup-service");
  let pgMock: { Client: jest.Mock };
  let fixtureKey: string;
  let fixtureBytes: Buffer;
  let databaseQuery: jest.Mock;

  beforeEach(async () => {
    jest.resetModules();
    childProcess = require("child_process") as typeof childProcess;
    pgMock = require("pg") as typeof pgMock;
    jest.clearAllMocks();
    root = await mkdtemp(path.join(os.tmpdir(), "campus-backup-pair-"));
    backupDir = path.join(root, "backups");
    uploadDir = path.join(root, "uploads");
    await mkdir(backupDir);
    fixtureKey =
      "resources/12345678-1234-1234-1234-123456789abc-0123456789abcdef-file.txt";
    fixtureBytes = Buffer.from("synthetic upload bytes");
    await mkdir(path.dirname(path.join(uploadDir, fixtureKey)), {
      recursive: true,
    });
    await writeFile(path.join(uploadDir, fixtureKey), fixtureBytes);
    process.env.BACKUP_DIR = backupDir;
    process.env.UPLOAD_STORAGE_DIR = uploadDir;
    process.env.UPLOAD_STORAGE_BACKEND = "local";
    process.env.BACKUP_RETENTION_DAYS = "30";
    process.env.DB_PASSWORD = "synthetic-backup-secret";
    delete process.env.DATABASE_DIRECT_URL;
    delete process.env.EXPECTED_NEON_BRANCH_ID;
    databaseQuery = jest.fn(async (sql: string) => {
      if (sql.includes("pg_export_snapshot")) {
        return { rows: [{ snapshot_id: "00000001-00000001-1" }] };
      }
      if (sql.includes("FROM public.file_assets")) {
        return {
          rows: [
            {
              storage_key: fixtureKey,
              sha256: createHash("sha256").update(fixtureBytes).digest("hex"),
              size_bytes: String(fixtureBytes.length),
            },
          ],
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
        void writeFile(args[1], "synthetic upload archive").then(() => callback(null));
      },
    );

    service = require("../../scripts/backup-service");
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (previousBackupDir === undefined) {
      delete process.env.BACKUP_DIR;
    } else {
      process.env.BACKUP_DIR = previousBackupDir;
    }
    if (previousUploadDir === undefined) {
      delete process.env.UPLOAD_STORAGE_DIR;
    } else {
      process.env.UPLOAD_STORAGE_DIR = previousUploadDir;
    }
    if (previousRetention === undefined) {
      delete process.env.BACKUP_RETENTION_DAYS;
    } else {
      process.env.BACKUP_RETENTION_DAYS = previousRetention;
    }
    if (previousDatabasePassword === undefined) {
      delete process.env.DB_PASSWORD;
    } else {
      process.env.DB_PASSWORD = previousDatabasePassword;
    }
    if (previousDatabaseBackupUser === undefined) {
      delete process.env.DB_BACKUP_USER;
    } else {
      process.env.DB_BACKUP_USER = previousDatabaseBackupUser;
    }
    if (previousDatabaseBackupPassword === undefined) {
      delete process.env.DB_BACKUP_PASSWORD;
    } else {
      process.env.DB_BACKUP_PASSWORD = previousDatabaseBackupPassword;
    }
    if (previousDatabaseName === undefined) {
      delete process.env.DB_NAME;
    } else {
      process.env.DB_NAME = previousDatabaseName;
    }
    if (previousStorageBackend === undefined) {
      delete process.env.UPLOAD_STORAGE_BACKEND;
    } else {
      process.env.UPLOAD_STORAGE_BACKEND = previousStorageBackend;
    }
    if (previousDirectDatabaseUrl === undefined) {
      delete process.env.DATABASE_DIRECT_URL;
    } else {
      process.env.DATABASE_DIRECT_URL = previousDirectDatabaseUrl;
    }
    if (previousExpectedNeonBranchId === undefined) {
      delete process.env.EXPECTED_NEON_BRANCH_ID;
    } else {
      process.env.EXPECTED_NEON_BRANCH_ID = previousExpectedNeonBranchId;
    }
    await rm(root, { recursive: true, force: true });
  });

  it("writes a manifest that binds both archives to one backup ID and checksums", async () => {
    const manifest = await service.createBackup({ writePauseConfirmed: true });
    const files = await readdir(backupDir);
    const databasePath = path.join(backupDir, manifest.database.filename);
    const uploadsPath = path.join(backupDir, manifest.uploads.filename);
    const manifestPath = path.join(backupDir, `${manifest.backupId}.manifest.json`);

    expect(manifest.database.filename).toBe(`${manifest.backupId}.sql.gz`);
    expect(manifest.uploads.filename).toBe(`${manifest.backupId}.uploads.tar.gz`);
    expect(JSON.parse(await readFile(manifestPath, "utf8"))).toEqual(manifest);
    expect(files.sort()).toEqual(
      [
        manifest.database.filename,
        manifest.uploads.filename,
        `${manifest.backupId}.manifest.json`,
      ].sort(),
    );
    expect(manifest.database.sha256).toBe(
      createHash("sha256").update(await readFile(databasePath)).digest("hex"),
    );
    expect(gunzipSync(await readFile(databasePath)).toString()).toBe(
      "synthetic SQL dump",
    );
    expect(manifest.uploads.sha256).toBe(
      createHash("sha256").update(await readFile(uploadsPath)).digest("hex"),
    );
    expect(manifest.objects).toEqual([
      {
        storageKey: fixtureKey,
        sizeBytes: fixtureBytes.length,
        sha256: createHash("sha256").update(fixtureBytes).digest("hex"),
      },
    ]);
    expect(databaseQuery).toHaveBeenCalledWith(
      expect.stringContaining("pg_export_snapshot"),
    );
    expect(childProcess.spawn).toHaveBeenCalledWith(
      "pg_dump",
      expect.arrayContaining([
        "--snapshot=00000001-00000001-1",
        "--exclude-table=auth.staff_action_credentials",
      ]),
      expect.any(Object),
    );
  });

  it("reports database connection failures using only a safe code", async () => {
    const connectionError = Object.assign(
      new Error("postgres://private-user:private-password@private-host"),
      { code: "28P01" },
    );
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockRejectedValue(connectionError),
      end: jest.fn().mockResolvedValue(undefined),
      query: databaseQuery,
    }));

    await expect(
      service.createBackup({ writePauseConfirmed: true }),
    ).rejects.toMatchObject({
      stage: "database_connection",
      safeCode: "28P01",
      message: "stage=database_connection code=28P01",
    });
  });

  it("reports snapshot export failures without logging the database error", async () => {
    databaseQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("pg_export_snapshot")) {
        throw Object.assign(
          new Error("private connection details"),
          { code: "42501" },
        );
      }
      return { rows: [] };
    });

    await expect(
      service.createBackup({ writePauseConfirmed: true }),
    ).rejects.toMatchObject({
      stage: "snapshot_export",
      safeCode: "42501",
      message: "stage=snapshot_export code=42501",
    });
  });

  it("removes both partial archives when either side of the pair fails", async () => {
    childProcess.execFile.mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: (error: Error) => void,
      ) => {
        const error = Object.assign(new Error("synthetic tar failure"), {
          code: "TAR_FAILED",
        });
        callback(error);
      },
    );

    await expect(
      service.createBackup({ writePauseConfirmed: true }),
    ).rejects.toThrow();
    await expect(readdir(backupDir)).resolves.toEqual([]);
  });

  it("removes expired complete sets as a unit and retains recent sets", async () => {
    const expired = await service.createBackup({ writePauseConfirmed: true });
    const expiredManifestPath = path.join(
      backupDir,
      `${expired.backupId}.manifest.json`,
    );
    const expiredManifest = JSON.parse(
      await readFile(expiredManifestPath, "utf8"),
    );
    expiredManifest.createdAt = new Date(
      Date.now() - 31 * 24 * 60 * 60 * 1000,
    ).toISOString();
    await writeFile(
      expiredManifestPath,
      JSON.stringify(expiredManifest, null, 2),
    );

    const retained = await service.createBackup({ writePauseConfirmed: true });
    const files = await readdir(backupDir);
    expect(files.sort()).toEqual(
      [
        retained.database.filename,
        retained.uploads.filename,
        `${retained.backupId}.manifest.json`,
      ].sort(),
    );
  });

  it("preserves the last good set when a later database dump fails", async () => {
    const goodSet = await service.createBackup({ writePauseConfirmed: true });
    childProcess.spawn.mockImplementation(() => {
      const process = new EventEmitter() as EventEmitter & {
        stdout: PassThrough;
        kill: jest.Mock;
      };
      process.stdout = new PassThrough();
      process.kill = jest.fn();
      setImmediate(() => {
        process.stdout.end();
        process.emit("close", 1, null);
      });
      return process;
    });

    await expect(
      service.createBackup({ writePauseConfirmed: true }),
    ).rejects.toMatchObject({
      stage: "pg_dump",
      safeCode: "PG_DUMP_EXIT_1",
      message: "stage=pg_dump code=PG_DUMP_EXIT_1",
    });
    await expect(readdir(backupDir)).resolves.toEqual(
      expect.arrayContaining([
        goodSet.database.filename,
        goodSet.uploads.filename,
        `${goodSet.backupId}.manifest.json`,
      ]),
    );
  });

  it.each([
    [
      "authentication",
      'pg_dump: error: password authentication failed for user "private-role-marker"',
      "PG_DUMP_AUTHENTICATION_FAILURE",
    ],
    [
      "TLS",
      "pg_dump: error: server certificate verification failed private-tls-marker",
      "PG_DUMP_TLS_FAILURE",
    ],
    [
      "permissions",
      "pg_dump: error: query failed: ERROR: permission denied for table private-table-marker",
      "PG_DUMP_PERMISSION_DENIED",
    ],
    [
      "snapshot",
      "pg_dump: error: invalid snapshot identifier private-snapshot-marker",
      "PG_DUMP_SNAPSHOT_FAILURE",
    ],
  ])(
    "reports a sanitized pg_dump %s category",
    async (_category, stderrText, safeCode) => {
      childProcess.spawn.mockImplementation(() =>
        createMockDumpProcess(1, stderrText),
      );

      const failure = await service
        .createBackup({ writePauseConfirmed: true })
        .then(
          () => {
            throw new Error("Expected the pg_dump probe to fail.");
          },
          (error: Error) => error,
        );

      expect(failure).toMatchObject({
        stage: "pg_dump",
        safeCode,
        message: `stage=pg_dump code=${safeCode}`,
      });
      expect(failure.message).not.toContain("private-");
    },
  );

  it.each([
    [
      "connection timeout",
      [
        "pg_dump: error: connection to server at private-host failed: timeout ex",
        "pired",
      ],
      "PG_DUMP_CONNECTION_TIMEOUT",
    ],
    [
      "connection failure",
      [
        "pg_dump: error: could not translate host",
        " name private-host",
      ],
      "PG_DUMP_CONNECTION_FAILURE",
    ],
  ])(
    "classifies %s from the bounded stderr tail without exposing raw output",
    async (_category, stderrTail, safeCode) => {
      childProcess.spawn.mockImplementation(() =>
        createMockDumpProcess(
          1,
          [`${"x".repeat(70 * 1024)} `, ...stderrTail, " private-tail-marker"],
        ),
      );

      const failure = await service
        .createBackup({ writePauseConfirmed: true })
        .then(
          () => {
            throw new Error("Expected the pg_dump probe to fail.");
          },
          (error: Error) => error,
        );

      expect(failure).toMatchObject({
        stage: "pg_dump",
        safeCode,
        message: `stage=pg_dump code=${safeCode}`,
      });
      expect(failure.message).not.toContain("private-tail-marker");
      expect(failure.message).not.toContain("private-host");
    },
  );

  it("retains the beginning of oversized stderr for classification", async () => {
    childProcess.spawn.mockImplementation(() =>
      createMockDumpProcess(
        1,
        `pg_dump: error: password authentication failed for user private-head-marker ${"x".repeat(70 * 1024)}`,
      ),
    );

    const failure = await service
      .createBackup({ writePauseConfirmed: true })
      .then(
        () => {
          throw new Error("Expected the pg_dump probe to fail.");
        },
        (error: Error) => error,
      );

    expect(failure).toMatchObject({
      stage: "pg_dump",
      safeCode: "PG_DUMP_AUTHENTICATION_FAILURE",
      message: "stage=pg_dump code=PG_DUMP_AUTHENTICATION_FAILURE",
    });
    expect(failure.message).not.toContain("private-head-marker");
  });

  it("requires an explicit write-pause confirmation", async () => {
    await expect(service.createBackup()).rejects.toMatchObject({
      stage: "backup_setup",
      safeCode: "BACKUP_MODE_NOT_CONFIRMED",
    });
    await expect(readdir(backupDir)).resolves.toEqual([]);
  });

  it("rejects a hosted backup before exporting a snapshot from the wrong Neon branch", async () => {
    process.env.DATABASE_DIRECT_URL =
      "postgresql://ep-candidate.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full";
    process.env.EXPECTED_NEON_BRANCH_ID = "br-disposable";
    databaseQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("current_setting('neon.branch_id'")) {
        return { rows: [{ branch_id: "br-unexpected" }] };
      }
      return { rows: [] };
    });
    jest.resetModules();
    pgMock = require("pg") as typeof pgMock;
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: databaseQuery,
    }));
    service = require("../../scripts/backup-service");

    await expect(
      service.createBackup({ onlineSnapshot: true }),
    ).rejects.toMatchObject({
      stage: "database_target_check",
      safeCode: "NEON_BRANCH_MISMATCH",
    });
    expect(databaseQuery).not.toHaveBeenCalledWith(
      expect.stringContaining("pg_export_snapshot"),
    );
    await expect(readdir(backupDir)).resolves.toEqual([]);
  });

  it("uses parsed direct target arguments and verified TLS for pg_dump", async () => {
    const directUrl =
      "postgresql://ep-candidate.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require";
    const branchId = "br-synthetic";
    const backupUser = "campusconnect_backup_login";
    const backupPassword = "synthetic-direct-backup-password";
    process.env.DATABASE_DIRECT_URL = directUrl;
    process.env.DB_BACKUP_USER = backupUser;
    process.env.DB_BACKUP_PASSWORD = backupPassword;
    process.env.EXPECTED_NEON_BRANCH_ID = branchId;
    const directQuery = jest.fn(async (sql: string) => {
      if (sql.includes("current_setting('neon.branch_id'")) {
        return { rows: [{ branch_id: branchId }] };
      }
      if (sql.includes("pg_export_snapshot")) {
        return { rows: [{ snapshot_id: "00000001-00000001-1" }] };
      }
      if (sql.includes("FROM public.file_assets")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    jest.resetModules();
    childProcess = require("child_process") as typeof childProcess;
    pgMock = require("pg") as typeof pgMock;
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: directQuery,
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
        void writeFile(args[1], "synthetic upload archive").then(() => callback(null));
      },
    );
    service = require("../../scripts/backup-service");

    await service.createBackup({ onlineSnapshot: true });

    expect(pgMock.Client).toHaveBeenCalledWith({
      host: "ep-candidate.ap-southeast-1.aws.neon.tech",
      port: 5432,
      database: "neondb",
      user: backupUser,
      password: backupPassword,
      ssl: { rejectUnauthorized: true },
      channelBinding: "require",
      enableChannelBinding: true,
    });
    expect(directQuery).toHaveBeenCalledWith(
      expect.stringContaining("current_setting('neon.branch_id'"),
    );
    expect(childProcess.spawn).toHaveBeenCalledWith(
      "pg_dump",
      expect.arrayContaining([
        "-h",
        "ep-candidate.ap-southeast-1.aws.neon.tech",
        "-p",
        "5432",
        "-d",
        "neondb",
        "-U",
        backupUser,
      ]),
      expect.objectContaining({
        env: expect.objectContaining({
          PGSSLMODE: "verify-full",
          PGCHANNELBINDING: "require",
          PGPASSWORD: backupPassword,
        }),
      }),
    );
    const pgDumpArgs = childProcess.spawn.mock.calls[0][1] as string[];
    expect(pgDumpArgs).not.toContain(directUrl);
    expect(pgDumpArgs).not.toContain("--dbname");
  });

  it("captures diagnostic stderr privately and separates pg_dump from stream errors", async () => {
    const directUrl =
      "postgresql://ep-candidate.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full";
    const branchId = "br-synthetic";
    const stderrMarker = "private-diagnostic-marker";
    const diagnosticDirectory = path.join(root, "diagnostic");
    const outputPath = path.join(diagnosticDirectory, "database.sql.gz");
    const stderrPath = path.join(diagnosticDirectory, "pg_dump.stderr");
    const statusPath = path.join(diagnosticDirectory, "status.json");
    const events: string[] = [];

    process.env.DATABASE_DIRECT_URL = directUrl;
    process.env.DB_BACKUP_USER = "campusconnect_backup_login";
    process.env.DB_BACKUP_PASSWORD = "synthetic-direct-backup-password";
    process.env.DB_NAME = "neondb";
    process.env.EXPECTED_NEON_BRANCH_ID = branchId;
    databaseQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("current_setting('neon.branch_id'")) {
        events.push("target-check");
        return {
          rows: [{ branch_id: branchId, database_name: "neondb" }],
        };
      }
      if (sql.includes("BEGIN")) {
        events.push("begin");
      }
      if (sql.includes("pg_export_snapshot")) {
        events.push("snapshot");
        return { rows: [{ snapshot_id: "00000001-00000001-1" }] };
      }
      if (sql.includes("COMMIT")) {
        events.push("commit");
      }
      return { rows: [] };
    });

    jest.resetModules();
    childProcess = require("child_process") as typeof childProcess;
    pgMock = require("pg") as typeof pgMock;
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: databaseQuery,
    }));
    childProcess.spawn.mockImplementation(() => {
      events.push("pg_dump");
      return createMockDumpProcess(
        1,
        `pg_dump: error: ${stderrMarker}`,
      );
    });
    service = require("../../scripts/backup-service");

    const status = await service.createPgDumpDiagnostic({
      outputPath,
      stderrPath,
      statusPath,
    });

    expect(status).toMatchObject({
      pgDumpExitCode: 1,
      pgDumpSignal: null,
      gzipErrorCode: null,
      outputWriteErrorCode: null,
      outputPipelineErrorCode: null,
      stderrCaptureErrorCode: null,
      diagnosticFailed: true,
    });
    expect(await readFile(stderrPath, "utf8")).toContain(stderrMarker);
    expect(JSON.parse(await readFile(statusPath, "utf8"))).toEqual(status);
    expect(events).toEqual([
      "target-check",
      "begin",
      "snapshot",
      "pg_dump",
      "commit",
    ]);
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("PG_DUMP_DIAGNOSTIC pg_dump_exit=1"),
    );
    expect(console.log).not.toHaveBeenCalledWith(
      expect.stringContaining(stderrMarker),
    );
  });

  it("records output-write failures separately from the pg_dump exit status", async () => {
    const directUrl =
      "postgresql://ep-candidate.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full";
    const branchId = "br-synthetic";
    const diagnosticDirectory = path.join(root, "diagnostic-write-error");
    const outputPath = path.join(diagnosticDirectory, "database.sql.gz");
    const stderrPath = path.join(diagnosticDirectory, "pg_dump.stderr");
    const statusPath = path.join(diagnosticDirectory, "status.json");

    process.env.DATABASE_DIRECT_URL = directUrl;
    process.env.DB_BACKUP_USER = "campusconnect_backup_login";
    process.env.DB_BACKUP_PASSWORD = "synthetic-direct-backup-password";
    process.env.DB_NAME = "neondb";
    process.env.EXPECTED_NEON_BRANCH_ID = branchId;
    databaseQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("current_setting('neon.branch_id'")) {
        return {
          rows: [{ branch_id: branchId, database_name: "neondb" }],
        };
      }
      if (sql.includes("pg_export_snapshot")) {
        return { rows: [{ snapshot_id: "00000001-00000001-1" }] };
      }
      return { rows: [] };
    });

    jest.resetModules();
    childProcess = require("child_process") as typeof childProcess;
    pgMock = require("pg") as typeof pgMock;
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: databaseQuery,
    }));
    childProcess.spawn.mockImplementation(() =>
      createMockDumpProcess(1, "pg_dump: output write failure fixture"),
    );
    service = require("../../scripts/backup-service");

    await mkdir(diagnosticDirectory, { recursive: true });
    await mkdir(outputPath);
    const status = await service.createPgDumpDiagnostic({
      outputPath,
      stderrPath,
      statusPath,
    });

    expect(status.pgDumpExitCode).toBe(1);
    expect(status.outputWriteErrorCode).toBe("EEXIST");
    expect(status.diagnosticFailed).toBe(true);
  });

  it("stops a capture diagnostic before snapshot export when the database name differs", async () => {
    process.env.DATABASE_DIRECT_URL =
      "postgresql://ep-candidate.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full";
    process.env.DB_BACKUP_USER = "campusconnect_backup_login";
    process.env.DB_BACKUP_PASSWORD = "synthetic-direct-backup-password";
    process.env.DB_NAME = "neondb";
    process.env.EXPECTED_NEON_BRANCH_ID = "br-synthetic";
    databaseQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("current_setting('neon.branch_id'")) {
        return {
          rows: [{ branch_id: "br-synthetic", database_name: "otherdb" }],
        };
      }
      return { rows: [] };
    });

    jest.resetModules();
    childProcess = require("child_process") as typeof childProcess;
    pgMock = require("pg") as typeof pgMock;
    pgMock.Client.mockImplementation(() => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: databaseQuery,
    }));
    service = require("../../scripts/backup-service");

    await expect(
      service.createPgDumpDiagnostic({
        outputPath: path.join(root, "target-check", "database.sql.gz"),
        stderrPath: path.join(root, "target-check", "pg_dump.stderr"),
        statusPath: path.join(root, "target-check", "status.json"),
      }),
    ).rejects.toMatchObject({
      stage: "database_target_check",
      safeCode: "DATABASE_NAME_MISMATCH",
    });
    expect(databaseQuery).not.toHaveBeenCalledWith(
      expect.stringContaining("pg_export_snapshot"),
    );
    expect(childProcess.spawn).not.toHaveBeenCalled();
  });
});
