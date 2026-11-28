#!/usr/bin/env node

/**
 * Cron service for automatic cleanup
 * Runs inside Docker container and triggers cleanup at scheduled times
 */

const cron = require("node-cron");
const { runCleanupOnce } = require("./cleanup-service");

console.log(`[${new Date().toISOString()}] Cron service starting...`);

async function cleanupExpiredItems() {
  console.log(`[${new Date().toISOString()}] Running cleanup...`);
  try {
    const { privateFilesDeleted, batches } = await runCleanupOnce();
    console.log(
      `[${new Date().toISOString()}] Cleanup completed. Private files removed: ${privateFilesDeleted}; batches: ${batches}.`,
    );
    return true;
  } catch {
    console.error(
      `[${new Date().toISOString()}] Cleanup failed after retry attempts.`,
    );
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
