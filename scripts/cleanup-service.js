#!/usr/bin/env node

"use strict";

const { Client } = require("pg");
const { cleanupExpiredPrivateFiles } = require("./private-file-storage");
const { getDirectDatabaseConfig } = require("./database-connection");
const { getPrivateStorageConfig } = require("./private-object-storage");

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

async function retry(operation, { attempts, delayMs, sleep }) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await sleep(delayMs * 2 ** (attempt - 1));
      }
    }
  }
  throw lastError;
}

async function runCleanupOnce(options = {}) {
  const clientFactory =
    options.clientFactory || (() => new Client(databaseConfig));
  const storageConfig = options.storageConfig || getPrivateStorageConfig();
  const batchSize =
    options.batchSize === undefined ? 100 : options.batchSize;
  const attempts = options.attempts === undefined ? 3 : options.attempts;
  const delayMs = options.delayMs === undefined ? 300 : options.delayMs;
  const sleep = options.sleep || wait;
  const expectedBranchId =
    options.expectedNeonBranchId || process.env.EXPECTED_NEON_BRANCH_ID;

  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 1000 ||
    !Number.isInteger(attempts) ||
    attempts < 1 ||
    attempts > 10 ||
    !Number.isFinite(delayMs) ||
    delayMs < 0
  ) {
    throw new Error("Cleanup retry or batch configuration is invalid.");
  }

  if (expectedBranchId) {
    const branch = await retry(
      () =>
        withClient(clientFactory, (client) =>
          client.query(
            "SELECT current_setting('neon.branch_id', true) AS branch_id",
          ),
        ),
      { attempts, delayMs, sleep },
    );
    if (branch.rows?.[0]?.branch_id !== expectedBranchId) {
      throw new Error("Connected Neon branch does not match the configured target.");
    }
  } else if (directConfig) {
    throw new Error("EXPECTED_NEON_BRANCH_ID is required for hosted cleanup.");
  }

  const archived = await retry(
    () =>
      withClient(clientFactory, (client) =>
        client.query("SELECT public.cleanup_expired_items()"),
      ),
    { attempts, delayMs, sleep },
  );

  let privateFilesDeleted = 0;
  let batches = 0;
  while (true) {
    const deleted = await retry(
      () =>
        withClient(clientFactory, (client) =>
          cleanupExpiredPrivateFiles(client, storageConfig, batchSize),
        ),
      { attempts, delayMs, sleep },
    );
    batches += 1;
    privateFilesDeleted += deleted;
    if (deleted < batchSize) {
      break;
    }
  }

  return {
    archived: archived.rows?.[0]?.cleanup_expired_items ?? null,
    privateFilesDeleted,
    batches,
  };
}

module.exports = { runCleanupOnce };

if (require.main === module) {
  if (process.argv[2] !== "--once" || process.argv.length !== 3) {
    console.error("Usage: node scripts/cleanup-service.js --once");
    process.exitCode = 2;
  } else {
    runCleanupOnce()
      .then(({ privateFilesDeleted, batches }) => {
        console.log(
          `Cleanup completed. Private files removed: ${privateFilesDeleted}; batches: ${batches}.`,
        );
      })
      .catch(() => {
        console.error("Cleanup failed after retry attempts.");
        process.exitCode = 1;
      });
  }
}
