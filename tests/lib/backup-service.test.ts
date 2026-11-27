/** @jest-environment node */

jest.mock("child_process", () => ({
  execFile: jest.fn(),
  spawn: jest.fn(),
}));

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

describe("paired private-file backups", () => {
  const previousBackupDir = process.env.BACKUP_DIR;
  const previousUploadDir = process.env.UPLOAD_STORAGE_DIR;
  const previousRetention = process.env.BACKUP_RETENTION_DAYS;
  const previousDatabasePassword = process.env.DB_PASSWORD;
  let root: string;
  let backupDir: string;
  let uploadDir: string;
  let service: typeof import("../../scripts/backup-service");

  beforeEach(async () => {
    jest.resetModules();
    childProcess = require("child_process") as typeof childProcess;
    jest.clearAllMocks();
    root = await mkdtemp(path.join(os.tmpdir(), "campus-backup-pair-"));
    backupDir = path.join(root, "backups");
    uploadDir = path.join(root, "uploads");
    await mkdir(backupDir);
    await mkdir(uploadDir);
    await writeFile(path.join(uploadDir, "fixture.txt"), "synthetic upload bytes");
    process.env.BACKUP_DIR = backupDir;
    process.env.UPLOAD_STORAGE_DIR = uploadDir;
    process.env.BACKUP_RETENTION_DAYS = "30";
    process.env.DB_PASSWORD = "synthetic-backup-secret";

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
    ).rejects.toThrow(/pg_dump failed/);
    await expect(readdir(backupDir)).resolves.toEqual(
      expect.arrayContaining([
        goodSet.database.filename,
        goodSet.uploads.filename,
        `${goodSet.backupId}.manifest.json`,
      ]),
    );
  });

  it("requires an explicit write-pause confirmation", async () => {
    await expect(service.createBackup()).rejects.toThrow(/stop the app and cron/i);
    await expect(readdir(backupDir)).resolves.toEqual([]);
  });
});
