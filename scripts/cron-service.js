#!/usr/bin/env node

/**
 * Cron service for automatic cleanup
 * Runs inside Docker container and triggers cleanup at scheduled times
 */

const cron = require("node-cron");
const { Client } = require("pg");
const { cleanupExpiredPrivateFiles } = require("./private-file-storage");
const { getDirectDatabaseConfig } = require("./database-connection");

const DB_CONFIG =
  getDirectDatabaseConfig(
    process.env,
    "DB_CRON_USER",
    "DB_CRON_PASSWORD",
  ) || {
    host: process.env.DB_HOST || "postgres",
    port: parseInt(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME || "campusconnect",
    user: process.env.DB_USER || "campusconnect",
    password: process.env.DB_PASSWORD,
  };
const UPLOAD_STORAGE_DIR = process.env.UPLOAD_STORAGE_DIR;

console.log(`[${new Date().toISOString()}] Cron service starting...`);
console.log(`[${new Date().toISOString()}] Database: ${DB_CONFIG.user}@${DB_CONFIG.host}:${DB_CONFIG.port}/${DB_CONFIG.database}`);

async function cleanupExpiredItems() {
  console.log(`[${new Date().toISOString()}] Running cleanup...`);

  const client = new Client(DB_CONFIG);

  try {
    await client.connect();

    const result = await client.query('SELECT cleanup_expired_items()');
    const deletedPrivateFiles = await cleanupExpiredPrivateFiles(
      client,
      UPLOAD_STORAGE_DIR,
    );

    console.log(`[${new Date().toISOString()}] Cleanup completed successfully`);
    console.log(`[${new Date().toISOString()}] Result:`, JSON.stringify(result.rows[0]));
    console.log(`[${new Date().toISOString()}] Private files removed: ${deletedPrivateFiles}`);

    await client.end();
    return true;
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Cleanup error:`, error.message);
    try {
      await client.end();
    } catch (closeError) {
      console.error(
        `[${new Date().toISOString()}] Database client close error:`,
        closeError.message,
      );
    }
    return false;
  }
}

// Schedule cleanup at 2 AM every day (0 2 * * *)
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
