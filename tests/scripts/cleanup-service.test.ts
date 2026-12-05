/** @jest-environment node */

import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";

jest.mock("../../scripts/private-object-storage", () => ({
  deletePrivateObject: jest.fn(),
  getPrivateStorageConfig: jest.fn(),
}));

type Asset = { id: string; storage_key: string };

function createAsset(index: number): Asset {
  const suffix = String(index).padStart(12, "0");
  return {
    id: `${String(index).padStart(8, "0")}-1234-1234-1234-${suffix}`,
    storage_key: `resources/${String(index).padStart(8, "0")}-1234-1234-1234-${suffix}-0123456789abcdef-file.txt`,
  };
}

describe("one-shot cleanup", () => {
  let root: string;
  let storageRoot: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "campus-cleanup-once-"));
    storageRoot = path.join(root, "uploads");
    await mkdir(path.join(storageRoot, "resources"), { recursive: true });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("drains multiple batches, retries a failed batch, and preserves active files", async () => {
    const pending = Array.from({ length: 205 }, (_, index) =>
      createAsset(index + 1),
    );
    const active = createAsset(999);
    for (const asset of [...pending, active]) {
      await writeFile(path.join(storageRoot, asset.storage_key), "synthetic");
    }

    let injectedBatchFailure = false;
    let currentBatch: Asset[] = [];
    let clientCount = 0;
    const sleep = jest.fn().mockResolvedValue(undefined);
    const auditCleanup = jest.fn();
    const clientFactory = () => {
      clientCount += 1;
      return {
        connect: jest.fn().mockResolvedValue(undefined),
        end: jest.fn().mockResolvedValue(undefined),
        query: jest.fn(async (sql: string) => {
          if (sql.includes("cleanup_expired_items")) {
            return {
              rows: [{ cleanup_expired_items: { archived_count: 2 } }],
            };
          }
          if (sql.includes("auth.cleanup_expired_sessions")) {
            return { rows: [{ deleted_count: 3 }] };
          }
          if (sql.includes("cleanup_old_audit_logs")) {
            auditCleanup();
            return { rows: [{ deleted_count: 0 }] };
          }
          if (sql.includes("SELECT id, storage_key")) {
            expect(sql).toContain("status = 'pending_deletion'");
            expect(sql).toContain("status = 'temporary'");
            if (!injectedBatchFailure) {
              injectedBatchFailure = true;
              throw new Error("synthetic transient query failure");
            }
            currentBatch = pending.slice(0, 100);
            return { rows: currentBatch };
          }
          if (sql.startsWith("DELETE FROM public.file_assets")) {
            pending.splice(0, currentBatch.length);
            return { rowCount: currentBatch.length };
          }
          return { rows: [] };
        }),
      };
    };

    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<{
        runId: string;
        archived: number;
        sessionsDeleted: number;
        auditLogsDeleted: number;
        privateFilesDeleted: number;
        batches: number;
        auditCleanup: string;
        retries: number;
      }>;
    };

    const result = await runCleanupOnce({
      clientFactory,
      storageConfig: { backend: "local", root: storageRoot },
      batchSize: 100,
      attempts: 3,
      delayMs: 0,
      sleep,
    });

    expect(result).toMatchObject({
      privateFilesDeleted: 205,
      archived: 2,
      sessionsDeleted: 3,
      auditLogsDeleted: 0,
      auditCleanup: "disabled",
      retries: 1,
    });
    expect(result.runId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(result.batches).toBe(3);
    expect(auditCleanup).not.toHaveBeenCalled();
    expect(pending).toHaveLength(0);
    expect(clientCount).toBeGreaterThan(5);
    expect(sleep).toHaveBeenCalledTimes(1);
    await expect(readFile(path.join(storageRoot, active.storage_key))).resolves
      .toEqual(Buffer.from("synthetic"));
    for (const asset of Array.from({ length: 205 }, (_, index) =>
      createAsset(index + 1),
    )) {
      await expect(readFile(path.join(storageRoot, asset.storage_key))).rejects
        .toMatchObject({ code: "ENOENT" });
    }
  });

  it("fails after exhausting retries instead of returning success-shaped output", async () => {
    const marker = "postgresql://cron-user:cron-password@private-db";
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<unknown>;
    };
    let failed = false;
    const clientFactory = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string) => {
        if (sql.includes("cleanup_expired_items")) {
          return { rows: [{ cleanup_expired_items: { archived_count: 0 } }] };
        }
        if (sql.includes("auth.cleanup_expired_sessions")) {
          return { rows: [{ deleted_count: 0 }] };
        }
        if (sql.includes("SELECT id, storage_key")) {
          if (!failed) {
            failed = true;
            throw new Error("synthetic transient query failure");
          }
          throw new Error(`synthetic permanent query failure ${marker}`);
        }
        return { rows: [] };
      }),
    });

    await expect(
      runCleanupOnce({
        clientFactory,
        storageConfig: { backend: "local", root: storageRoot },
        attempts: 2,
        delayMs: 0,
        sleep: jest.fn().mockResolvedValue(undefined),
      }),
    ).rejects.toMatchObject({
      name: "CleanupFailure",
      stage: "private_files",
      code: "CLEANUP_OPERATION_FAILED",
      attempts: 2,
      message: expect.not.stringContaining(marker),
    });
  });

  it("refuses to clean a Neon branch that does not match the configured target", async () => {
    let cleanupCalls = 0;
    const clientFactory = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string) => {
        if (sql.includes("current_setting('neon.branch_id'")) {
          return { rows: [{ branch_id: "br-unexpected" }] };
        }
        if (sql.includes("cleanup_expired_items")) {
          cleanupCalls += 1;
        }
        return { rows: [] };
      }),
    });
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<unknown>;
    };

    await expect(
      runCleanupOnce({
        clientFactory,
        expectedNeonBranchId: "br-disposable",
        storageConfig: { backend: "local", root: storageRoot },
        delayMs: 0,
      }),
    ).rejects.toMatchObject({
      name: "CleanupFailure",
      stage: "branch_guard",
      code: "TARGET_BRANCH_MISMATCH",
    });
    expect(cleanupCalls).toBe(0);
  });

  it("retries after a transient object-store failure without deleting its row", async () => {
    const asset = createAsset(301);
    const { deletePrivateObject } = require("../../scripts/private-object-storage");
    deletePrivateObject
      .mockRejectedValueOnce(Object.assign(new Error("temporary outage"), {
        code: "SlowDown",
      }))
      .mockResolvedValue(undefined);
    let rowExists = true;
    const clientFactory = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string) => {
        if (sql.includes("cleanup_expired_items")) {
          return { rows: [{ cleanup_expired_items: { archived_count: 0 } }] };
        }
        if (sql.includes("auth.cleanup_expired_sessions")) {
          return { rows: [{ deleted_count: 0 }] };
        }
        if (sql.includes("SELECT id, storage_key")) {
          return { rows: rowExists ? [asset] : [] };
        }
        if (sql.startsWith("DELETE FROM public.file_assets")) {
          rowExists = false;
          return { rowCount: 1 };
        }
        return { rows: [] };
      }),
    });
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<{
        privateFilesDeleted: number;
        retries: number;
      }>;
    };

    await expect(
      runCleanupOnce({
        clientFactory,
        storageConfig: { backend: "s3" },
        attempts: 2,
        delayMs: 0,
        sleep: jest.fn().mockResolvedValue(undefined),
      }),
    ).resolves.toMatchObject({ privateFilesDeleted: 1, retries: 1 });
    expect(deletePrivateObject).toHaveBeenCalledTimes(2);
    expect(rowExists).toBe(false);
  });

  it("retries safely when object deletion succeeds but the database transaction rolls back", async () => {
    const asset = createAsset(302);
    const { deletePrivateObject } = require("../../scripts/private-object-storage");
    deletePrivateObject.mockResolvedValue(undefined);
    let rowExists = true;
    let failDatabaseDelete = true;
    const clientFactory = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string) => {
        if (sql.includes("cleanup_expired_items")) {
          return { rows: [{ cleanup_expired_items: { archived_count: 0 } }] };
        }
        if (sql.includes("auth.cleanup_expired_sessions")) {
          return { rows: [{ deleted_count: 0 }] };
        }
        if (sql.includes("SELECT id, storage_key")) {
          return { rows: rowExists ? [asset] : [] };
        }
        if (sql.startsWith("DELETE FROM public.file_assets")) {
          if (failDatabaseDelete) {
            failDatabaseDelete = false;
            throw Object.assign(new Error("transaction rejected"), {
              code: "40001",
            });
          }
          rowExists = false;
          return { rowCount: 1 };
        }
        return { rows: [] };
      }),
    });
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<{
        privateFilesDeleted: number;
        retries: number;
      }>;
    };

    await expect(
      runCleanupOnce({
        clientFactory,
        storageConfig: { backend: "s3" },
        attempts: 2,
        delayMs: 0,
        sleep: jest.fn().mockResolvedValue(undefined),
      }),
    ).resolves.toMatchObject({ privateFilesDeleted: 1, retries: 1 });
    expect(deletePrivateObject).toHaveBeenCalledTimes(2);
    expect(rowExists).toBe(false);
  });

  it("runs the 90-day audit purge only when explicitly enabled", async () => {
    let auditCleanupCalls = 0;
    const clientFactory = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string) => {
        if (sql.includes("cleanup_expired_items")) {
          return { rows: [{ cleanup_expired_items: { archived_count: 0 } }] };
        }
        if (sql.includes("auth.cleanup_expired_sessions")) {
          return { rows: [{ deleted_count: 0 }] };
        }
        if (sql.includes("cleanup_old_audit_logs")) {
          auditCleanupCalls += 1;
          return { rows: [{ deleted_count: 4 }] };
        }
        return { rows: [] };
      }),
    });
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<{
        auditLogsDeleted: number;
        auditCleanup: string;
      }>;
    };

    const result = await runCleanupOnce({
      clientFactory,
      storageConfig: { backend: "local", root: storageRoot },
      enableAuditLogCleanup: true,
    });

    expect(result).toMatchObject({
      auditLogsDeleted: 4,
      auditCleanup: "enabled",
    });
    expect(auditCleanupCalls).toBe(1);
  });

  it("deletes only two named pending assets and skips all other cleanup stages", async () => {
    const approvedAssets = [createAsset(401), createAsset(402)];
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const clientFactory = () => ({
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
      query: jest.fn(async (sql: string, values?: unknown[]) => {
        queries.push({ sql, values });
        if (sql.includes("SELECT f.id, f.storage_key")) {
          expect(sql).toContain("f.id = ANY($2::uuid[])");
          expect(sql).toContain("f.status = 'pending_deletion'");
          return { rows: approvedAssets };
        }
        if (sql.startsWith("DELETE FROM public.file_assets AS f")) {
          expect(sql).toContain("f.id = ANY($1::uuid[])");
          expect(sql).toContain("f.status = 'pending_deletion'");
          return { rowCount: approvedAssets.length };
        }
        return { rows: [] };
      }),
    });
    const { deletePrivateObject } = require("../../scripts/private-object-storage");
    deletePrivateObject.mockClear();
    deletePrivateObject.mockResolvedValue(undefined);
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<{
        archived: number;
        sessionsDeleted: number;
        auditLogsDeleted: number;
        privateFilesDeleted: number;
        auditCleanup: string;
      }>;
    };

    await expect(
      runCleanupOnce({
        clientFactory,
        storageConfig: { backend: "s3" },
        namedAssetIds: approvedAssets.map((asset) => asset.id),
        enableAuditLogCleanup: true,
        batchSize: 2,
        attempts: 1,
      }),
    ).resolves.toMatchObject({
      archived: 0,
      sessionsDeleted: 0,
      auditLogsDeleted: 0,
      privateFilesDeleted: 2,
      auditCleanup: "disabled",
    });

    const sqlStatements = queries.map(({ sql }) => sql);
    expect(
      sqlStatements.some(
        (sql) =>
          sql.includes("cleanup_expired_items") ||
          sql.includes("auth.cleanup_expired_sessions") ||
          sql.includes("cleanup_old_audit_logs") ||
          sql.includes("UPDATE public.file_assets"),
      ),
    ).toBe(false);
    expect(queries.find(({ sql }) => sql.includes("SELECT f.id, f.storage_key"))?.values)
      .toEqual([2, approvedAssets.map((asset) => asset.id)]);
    expect(
      queries.find(({ sql }) =>
        sql.startsWith("DELETE FROM public.file_assets AS f"),
      )?.values,
    ).toEqual([approvedAssets.map((asset) => asset.id)]);
    expect(deletePrivateObject).toHaveBeenCalledTimes(2);
    expect(deletePrivateObject).toHaveBeenCalledWith(
      approvedAssets[0].storage_key,
      { backend: "s3" },
    );
  });

  it("rejects malformed or duplicate named cleanup scopes before connecting", async () => {
    const asset = createAsset(403);
    const clientFactory = jest.fn();
    const { runCleanupOnce } = require("../../scripts/cleanup-service") as {
      runCleanupOnce: (options: Record<string, unknown>) => Promise<unknown>;
    };

    await expect(
      runCleanupOnce({
        clientFactory,
        storageConfig: { backend: "local", root: storageRoot },
        namedAssetIds: [asset.id, asset.id],
      }),
    ).rejects.toMatchObject({
      name: "CleanupFailure",
      stage: "configuration",
      code: "INVALID_NAMED_CLEANUP_SCOPE",
    });
    expect(clientFactory).not.toHaveBeenCalled();
  });
});
