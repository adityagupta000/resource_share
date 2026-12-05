#!/usr/bin/env node

"use strict";

const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const {
  cleanupExpiredPrivateFiles,
  validateNamedAssetIds,
} = require("./private-file-storage");
const { getDirectDatabaseConfig } = require("./database-connection");
const { getPrivateStorageConfig } = require("./private-object-storage");

const SAFE_CLEANUP_STAGES = new Set([
  "configuration",
  "branch_guard",
  "lost_item_archive",
  "expired_sessions",
  "audit_retention",
  "private_files",
]);
const SAFE_CLEANUP_CODES = new Set([
  "AccessDenied",
  "ExpiredToken",
  "InvalidAccessKeyId",
  "NoSuchBucket",
  "NoSuchKey",
  "SignatureDoesNotMatch",
  "SlowDown",
  "TARGET_BRANCH_MISMATCH",
  "EXPECTED_NEON_BRANCH_REQUIRED",
  "INVALID_CLEANUP_CONFIGURATION",
  "INVALID_CLEANUP_RESULT",
  "INVALID_NAMED_CLEANUP_SCOPE",
  "NAMED_CLEANUP_SCOPE_CHANGED",
]);

const directConfig = getDirectDatabaseConfig(
  process.env,
  "DB_CRON_USER",
  "DB_CRON_PASSWORD",
);
const databaseConfig = directConfig || {
  host: process.env.DB_HOST || "db",
  port: Number.parseInt(process.env.DB_PORT || "5432", 10),
  database: process.env.DB_NAME || "campusconnect_demo",
  user: process.env.DB_CRON_USER || process.env.DB_USER || "campusconnect_cron_login",
  password: process.env.DB_CRON_PASSWORD || process.env.DB_PASSWORD,
};

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function withClient(clientFactory, operation) {
  const client = clientFactory();
  let result;
  let failure;

  try {
    await client.connect();
    result = await operation(client);
  } catch (error) {
    failure = error;
  }

  try {
    await client.end();
  } catch (closeError) {
    if (failure) {
      throw new AggregateError(
        [failure, closeError],
        "Cleanup operation and database connection close both failed.",
      );
    }
    throw closeError;
  }

  if (failure) {
    throw failure;
  }
  return result;
}

async function retry(
  operation,
  { attempts, delayMs, sleep, onAttempt, onRetry },
) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    onAttempt?.(attempt);
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        onRetry?.();
        await sleep(delayMs * 2 ** (attempt - 1));
      }
    }
  }
  throw lastError;
}

function getSafeCleanupCode(error) {
  const code = error && typeof error === "object" ? error.code : null;
  if (
    typeof code === "string" &&
    (SAFE_CLEANUP_CODES.has(code) ||
      /^[0-9A-Z]{5}$/.test(code) ||
      /^E[A-Z][A-Z0-9_]{1,31}$/.test(code) ||
      /^ERR_[A-Z0-9_]{1,32}$/.test(code))
  ) {
    return code;
  }

  const status = error?.$metadata?.httpStatusCode;
  if (Number.isInteger(status) && status >= 100 && status <= 599) {
    return `HTTP_${status}`;
  }
  return "CLEANUP_OPERATION_FAILED";
}

class CleanupFailure extends Error {
  constructor({
    runId,
    stage,
    error,
    attempts,
    retries = 0,
    durationMs = 0,
    counts,
    attemptsByStage,
  }) {
    const safeStage = SAFE_CLEANUP_STAGES.has(stage) ? stage : "configuration";
    const safeCode = getSafeCleanupCode(error);
    super(
      `Cleanup failed. run_id=${runId} stage=${safeStage} code=${safeCode} attempts=${attempts}.`,
    );
    this.name = "CleanupFailure";
    this.runId = runId;
    this.stage = safeStage;
    this.code = safeCode;
    this.attempts = attempts;
    this.retries = retries;
    this.durationMs = durationMs;
    this.counts = { ...counts };
    this.attemptsByStage = { ...attemptsByStage };
  }
}

function requireCount(value) {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    const error = new Error("Cleanup result did not contain a valid count.");
    error.code = "INVALID_CLEANUP_RESULT";
    throw error;
  }
  return count;
}

async function runCleanupOnce(options = {}) {
  const startedAtMs = Date.now();
  const runId = options.runId || randomUUID();
  const counts = {
    archived: 0,
    sessionsDeleted: 0,
    auditLogsDeleted: 0,
    privateFilesDeleted: 0,
    batches: 0,
  };
  const attemptsByStage = {};
  let retries = 0;
  const attempts = options.attempts === undefined ? 3 : options.attempts;
  const delayMs = options.delayMs === undefined ? 300 : options.delayMs;
  const sleep = options.sleep || wait;
  const clientFactory =
    options.clientFactory || (() => new Client(databaseConfig));
  const batchSize = options.batchSize === undefined ? 100 : options.batchSize;
  let namedAssetIds;
  try {
    namedAssetIds =
      options.namedAssetIds === undefined
        ? undefined
        : validateNamedAssetIds(options.namedAssetIds);
  } catch (error) {
    throw new CleanupFailure({
      runId,
      stage: "configuration",
      error,
      attempts: 0,
      retries,
      durationMs: Date.now() - startedAtMs,
      counts,
      attemptsByStage,
    });
  }
  const expectedBranchId =
    options.expectedNeonBranchId || process.env.EXPECTED_NEON_BRANCH_ID;
  const enableAuditLogCleanup =
    options.enableAuditLogCleanup === undefined
      ? process.env.ENABLE_AUDIT_LOG_CLEANUP === "true"
      : options.enableAuditLogCleanup;

  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 1000 ||
    (namedAssetIds && batchSize < namedAssetIds.length) ||
    !Number.isInteger(attempts) ||
    attempts < 1 ||
    attempts > 10 ||
    !Number.isFinite(delayMs) ||
    delayMs < 0 ||
    typeof enableAuditLogCleanup !== "boolean"
  ) {
    const error = new Error("Cleanup configuration is invalid.");
    error.code = "INVALID_CLEANUP_CONFIGURATION";
    throw new CleanupFailure({
      runId,
      stage: "configuration",
      error,
      attempts: 0,
      retries,
      durationMs: Date.now() - startedAtMs,
      counts,
      attemptsByStage,
    });
  }

  let storageConfig;
  try {
    storageConfig = options.storageConfig || getPrivateStorageConfig();
  } catch (error) {
    throw new CleanupFailure({
      runId,
      stage: "configuration",
      error,
      attempts: 0,
      retries,
      durationMs: Date.now() - startedAtMs,
      counts,
      attemptsByStage,
    });
  }

  async function runStage(stage, operation) {
    let stageAttempts = 0;
    try {
      return await retry(operation, {
        attempts,
        delayMs,
        sleep,
        onAttempt: () => {
          stageAttempts += 1;
          attemptsByStage[stage] = (attemptsByStage[stage] || 0) + 1;
        },
        onRetry: () => {
          retries += 1;
        },
      });
    } catch (error) {
      throw new CleanupFailure({
        runId,
        stage,
        error,
        attempts: stageAttempts,
        retries,
        durationMs: Date.now() - startedAtMs,
        counts,
        attemptsByStage,
      });
    }
  }

  if (expectedBranchId) {
    const branchId = await runStage("branch_guard", async () => {
      const result = await withClient(clientFactory, (client) =>
        client.query(
          "SELECT current_setting('neon.branch_id', true) AS branch_id",
        ),
      );
      return result.rows?.[0]?.branch_id;
    });
    if (branchId !== expectedBranchId) {
      const error = new Error("Connected Neon branch did not match.");
      error.code = "TARGET_BRANCH_MISMATCH";
      throw new CleanupFailure({
        runId,
        stage: "branch_guard",
        error,
        attempts: attemptsByStage.branch_guard,
        retries,
        durationMs: Date.now() - startedAtMs,
        counts,
        attemptsByStage,
      });
    }
  } else if (directConfig) {
    const error = new Error("Expected Neon branch is required.");
    error.code = "EXPECTED_NEON_BRANCH_REQUIRED";
    throw new CleanupFailure({
      runId,
      stage: "branch_guard",
      error,
      attempts: 0,
      retries,
      durationMs: Date.now() - startedAtMs,
      counts,
      attemptsByStage,
    });
  }

  if (!namedAssetIds) {
    await runStage("lost_item_archive", async () => {
      const archived = await withClient(clientFactory, (client) =>
        client.query("SELECT public.cleanup_expired_items()"),
      );
      const archivedResult = archived.rows?.[0]?.cleanup_expired_items;
      counts.archived = requireCount(
        typeof archivedResult === "object" && archivedResult !== null
          ? archivedResult.archived_count
          : archivedResult,
      );
    });

    await runStage("expired_sessions", async () => {
      const sessions = await withClient(clientFactory, (client) =>
        client.query(
          "SELECT auth.cleanup_expired_sessions() AS deleted_count",
        ),
      );
      counts.sessionsDeleted = requireCount(
        sessions.rows?.[0]?.deleted_count,
      );
    });

    if (enableAuditLogCleanup) {
      await runStage("audit_retention", async () => {
        const audit = await withClient(clientFactory, (client) =>
          client.query(
            "SELECT public.cleanup_old_audit_logs() AS deleted_count",
          ),
        );
        counts.auditLogsDeleted = requireCount(
          audit.rows?.[0]?.deleted_count,
        );
      });
    }
  }

  while (true) {
    const deleted = await runStage("private_files", async () => {
      const result = await withClient(clientFactory, (client) =>
        cleanupExpiredPrivateFiles(
          client,
          storageConfig,
          batchSize,
          namedAssetIds,
        ),
      );
      return requireCount(result);
    });
    counts.batches += 1;
    counts.privateFilesDeleted += deleted;
    if (namedAssetIds || deleted < batchSize) {
      break;
    }
  }

  return {
    runId,
    ...counts,
    auditCleanup:
      namedAssetIds || !enableAuditLogCleanup ? "disabled" : "enabled",
    retries,
    durationMs: Date.now() - startedAtMs,
    attemptsByStage,
  };
}

module.exports = { CleanupFailure, runCleanupOnce };

if (require.main === module) {
  const args = process.argv.slice(2);
  const namedAssetIds =
    args.length === 3 && args[1] === "--named-assets"
      ? args[2].split(",")
      : undefined;
  if (
    args[0] !== "--once" ||
    (args.length !== 1 &&
      !(args.length === 3 && args[1] === "--named-assets"))
  ) {
    console.error(
      "Usage: node scripts/cleanup-service.js --once [--named-assets <asset-id-1>,<asset-id-2>]",
    );
    process.exitCode = 2;
  } else {
    runCleanupOnce({ namedAssetIds })
      .then((result) => {
        console.log(
          JSON.stringify({
            event: "cleanup_complete",
            run_id: result.runId,
            counts: {
              archived: result.archived,
              sessions_deleted: result.sessionsDeleted,
              audit_logs_deleted: result.auditLogsDeleted,
              private_files_deleted: result.privateFilesDeleted,
              batches: result.batches,
            },
            audit_cleanup: result.auditCleanup,
            retries: result.retries,
            duration_ms: result.durationMs,
            attempts_by_stage: result.attemptsByStage,
          }),
        );
      })
      .catch((error) => {
        const failure =
          error instanceof CleanupFailure
            ? error
            : new CleanupFailure({
                runId: randomUUID(),
                stage: "configuration",
                error,
                attempts: 0,
                retries: 0,
                durationMs: 0,
                counts: {
                  archived: 0,
                  sessionsDeleted: 0,
                  auditLogsDeleted: 0,
                  privateFilesDeleted: 0,
                  batches: 0,
                },
                attemptsByStage: {},
              });
        console.error(
          JSON.stringify({
            event: "cleanup_failed",
            run_id: failure.runId,
            stage: failure.stage,
            code: failure.code,
            counts: {
              archived: failure.counts.archived,
              sessions_deleted: failure.counts.sessionsDeleted,
              audit_logs_deleted: failure.counts.auditLogsDeleted,
              private_files_deleted: failure.counts.privateFilesDeleted,
              batches: failure.counts.batches,
            },
            attempts: failure.attempts,
            retries: failure.retries,
            duration_ms: failure.durationMs,
            attempts_by_stage: failure.attemptsByStage,
            retry_outcome: "exhausted",
          }),
        );
        process.exitCode = 1;
      });
  }
}
