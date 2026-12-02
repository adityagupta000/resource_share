#!/usr/bin/env node

"use strict";

const fs = require("node:fs");

const DEFAULT_THRESHOLD_HOURS = 26;
const BACKUP_ARCHIVE_PATTERN = /^backup_[A-Za-z0-9_-]+\.tar\.gz\.age$/;

function invalidInventory() {
  const error = new Error("Drive backup inventory is invalid.");
  error.code = "DRIVE_INVENTORY_INVALID";
  return error;
}

function readDriveInventory(inventoryPath) {
  let content;
  try {
    content = fs.readFileSync(inventoryPath, "utf8");
  } catch {
    const error = new Error("Drive backup inventory could not be read.");
    error.code = "DRIVE_INVENTORY_READ_FAILED";
    throw error;
  }

  try {
    return JSON.parse(content);
  } catch {
    throw invalidInventory();
  }
}

function getCompleteBackupPairs(inventory) {
  if (
    !Array.isArray(inventory) ||
    inventory.some(
      (entry) =>
        !entry ||
        typeof entry.Name !== "string" ||
        typeof entry.Path !== "string" ||
        entry.IsDir === true,
    )
  ) {
    throw invalidInventory();
  }

  const entriesByPath = new Map();
  for (const entry of inventory) {
    const entries = entriesByPath.get(entry.Path) || [];
    entries.push(entry);
    entriesByPath.set(entry.Path, entries);
  }

  const pairs = [];
  for (const archive of inventory) {
    if (!BACKUP_ARCHIVE_PATTERN.test(archive.Name)) {
      continue;
    }

    const archiveEntries = entriesByPath.get(archive.Path) || [];
    const sidecarEntries = entriesByPath.get(`${archive.Path}.sha256`) || [];
    if (archiveEntries.length !== 1 || sidecarEntries.length > 1) {
      throw invalidInventory();
    }
    if (sidecarEntries.length === 0) {
      continue;
    }

    const sidecar = sidecarEntries[0];
    const modifiedAt = [Date.parse(archive.ModTime), Date.parse(sidecar.ModTime)];
    if (
      sidecar.Name !== `${archive.Name}.sha256` ||
      typeof archive.ModTime !== "string" ||
      typeof sidecar.ModTime !== "string" ||
      modifiedAt.some((time) => !Number.isFinite(time)) ||
      !Number.isFinite(archive.Size) ||
      archive.Size <= 0 ||
      !Number.isFinite(sidecar.Size) ||
      sidecar.Size <= 0
    ) {
      throw invalidInventory();
    }

    pairs.push({ completedAt: Math.min(...modifiedAt) });
  }

  return pairs;
}

function evaluateBackupFreshness(
  inventory,
  { nowMs = Date.now(), thresholdHours = DEFAULT_THRESHOLD_HOURS } = {},
) {
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(thresholdHours) ||
    thresholdHours <= 0
  ) {
    throw new Error("Backup freshness input is invalid.");
  }

  const pairs = getCompleteBackupPairs(inventory).sort(
    (left, right) => right.completedAt - left.completedAt,
  );
  const thresholdMs = thresholdHours * 60 * 60 * 1000;
  const latest = pairs[0];
  if (!latest) {
    return {
      fresh: false,
      code: "NO_COMPLETE_BACKUP_PAIR",
      completePairCount: 0,
      ageMs: null,
      thresholdMs,
    };
  }

  const ageMs = Math.max(0, nowMs - latest.completedAt);
  return {
    fresh: ageMs <= thresholdMs,
    code: ageMs <= thresholdMs ? "BACKUP_PAIR_CURRENT" : "BACKUP_PAIR_OVERDUE",
    completePairCount: pairs.length,
    ageMs,
    thresholdMs,
  };
}

function main() {
  const [inventoryPath, option] = process.argv.slice(2);
  const simulateOverdue = option === "--simulate-overdue";
  if (
    !inventoryPath ||
    (option && !simulateOverdue) ||
    process.argv.length > 4
  ) {
    console.error(
      "Usage: node scripts/check-backup-freshness.js <drive-inventory.json> [--simulate-overdue]",
    );
    process.exitCode = 2;
    return;
  }

  try {
    const inventory = readDriveInventory(inventoryPath);
    let result = evaluateBackupFreshness(inventory);
    if (simulateOverdue) {
      result = {
        ...result,
        fresh: false,
        code: "SIMULATED_BACKUP_FRESHNESS_OVERDUE",
      };
    }

    console.log(
      JSON.stringify({
        event: "backup_freshness_check",
        code: result.code,
        complete_pair_count: result.completePairCount,
        age_hours:
          result.ageMs === null
            ? null
            : Math.round((result.ageMs / (60 * 60 * 1000)) * 100) / 100,
        threshold_hours: DEFAULT_THRESHOLD_HOURS,
      }),
    );
    if (!result.fresh) {
      process.exitCode = 1;
    }
  } catch (error) {
    const code = [
      "DRIVE_INVENTORY_INVALID",
      "DRIVE_INVENTORY_READ_FAILED",
    ].includes(error?.code)
      ? error.code
      : "BACKUP_FRESHNESS_CHECK_FAILED";
    console.error(JSON.stringify({ event: "backup_freshness_check_failed", code }));
    process.exitCode = 1;
  }
}

module.exports = {
  evaluateBackupFreshness,
  getCompleteBackupPairs,
  readDriveInventory,
};

if (require.main === module) {
  main();
}
