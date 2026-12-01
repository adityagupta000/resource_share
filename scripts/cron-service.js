#!/usr/bin/env node

/**
 * Cron service for automatic cleanup
 * Runs inside Docker container and triggers cleanup at scheduled times
 */

const cron = require("node-cron");
const { randomUUID } = require("node:crypto");
const { runCleanupOnce } = require("./cleanup-service");

console.log(`[${new Date().toISOString()}] Cron service starting...`);

async function cleanupExpiredItems() {
  const startedAt = new Date().toISOString();
  try {
    const result = await runCleanupOnce();
    console.log(JSON.stringify({
      event: "cleanup_complete",
      run_id: result.runId,
      started_at: startedAt,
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
    }));
    return true;
  } catch (error) {
    const safeStages = new Set([
      "configuration",
      "branch_guard",
      "lost_item_archive",
      "expired_sessions",
      "audit_retention",
      "private_files",
    ]);
    const safeCode =
      typeof error?.code === "string" &&
      (/^[0-9A-Z]{5}$/.test(error.code) ||
        /^E[A-Z][A-Z0-9_]{1,31}$/.test(error.code) ||
        /^ERR_[A-Z0-9_]{1,32}$/.test(error.code) ||
        [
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
        ].includes(error.code))
        ? error.code
        : "CLEANUP_OPERATION_FAILED";
    console.error(JSON.stringify({
      event: "cleanup_failed",
      run_id: error?.runId || randomUUID(),
      stage: safeStages.has(error?.stage) ? error.stage : "configuration",
      code: safeCode,
      counts: error?.counts || {
        archived: 0,
        sessionsDeleted: 0,
        auditLogsDeleted: 0,
        privateFilesDeleted: 0,
        batches: 0,
      },
      attempts: Number.isInteger(error?.attempts) ? error.attempts : 0,
      retries: Number.isInteger(error?.retries) ? error.retries : 0,
      duration_ms: Number.isInteger(error?.durationMs) ? error.durationMs : 0,
      attempts_by_stage: error?.attemptsByStage || {},
      retry_outcome: "exhausted",
    }));
    return false;
  }
}

const task = cron.schedule(
  "0 2 * * *",
  async () => {
    console.log(`[${new Date().toISOString()}] Scheduled cleanup triggered`);
    await cleanupExpiredItems();
  },
  {
    timezone: "UTC",
  }
);


console.log(`[${new Date().toISOString()}] Cron service running. Scheduled for 2 AM UTC daily.`);

// Keep the process running
process.on("SIGTERM", () => {
  console.log(`[${new Date().toISOString()}] SIGTERM received, stopping...`);
  task.stop();
  process.exit(0);
});

process.on("SIGINT", () => {
  console.log(`[${new Date().toISOString()}] SIGINT received, stopping...`);
  task.stop();
  process.exit(0);
});
