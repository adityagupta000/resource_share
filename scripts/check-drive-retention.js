#!/usr/bin/env node

"use strict";

const fs = require("node:fs");

const PROTECTED_FILE_PATTERN = /^backup_[A-Za-z0-9_-]+\.tar\.gz\.age$/;
const DRY_RUN_LINE_PATTERN =
  /\bNOTICE:\s+(.+): Skipped delete as --dry-run is set(?:\s+\(size \d+\))?$/;

function validateProtectedFile(protectedFile) {
  if (!PROTECTED_FILE_PATTERN.test(protectedFile || "")) {
    throw new Error("PROTECTED_BACKUP_FILE_INVALID");
  }
}

function parseInventory(inventoryContent) {
  let entries;
  try {
    entries = JSON.parse(inventoryContent);
  } catch {
    throw new Error("DRIVE_INVENTORY_INVALID");
  }

  if (!Array.isArray(entries)) {
    throw new Error("DRIVE_INVENTORY_INVALID");
  }

  if (
    entries.some(
      (entry) =>
        !entry ||
        typeof entry.Name !== "string" ||
        typeof entry.Path !== "string" ||
        entry.IsDir === true,
    )
  ) {
    throw new Error("DRIVE_INVENTORY_INVALID");
  }

  return entries;
}

function validateProtectedPair(entries, protectedFile) {
  validateProtectedFile(protectedFile);

  const protectedNames = [
    protectedFile,
    `${protectedFile}.sha256`,
  ];

  for (const name of protectedNames) {
    const matches = entries.filter((entry) => entry.Name === name);
    if (matches.length !== 1) {
      throw new Error("PROTECTED_BACKUP_PAIR_MISSING_OR_AMBIGUOUS");
    }
  }

  return protectedNames;
}

function normalizeCandidatePath(candidate) {
  const normalized = candidate
    .trim()
    .replace(/^.*?:CampusConnectBackups\//, "")
    .replace(/^CampusConnectBackups\//, "");
  if (!normalized || normalized.startsWith("/") || normalized.includes("..")) {
    throw new Error("DRIVE_DRY_RUN_CANDIDATE_INVALID");
  }
  return normalized;
}

function createRetentionReport(inventoryContent, dryRunLog, protectedFile) {
  const entries = parseInventory(inventoryContent);
  if (
    entries.some(
      (entry) =>
        !Number.isFinite(entry.Size) ||
        typeof entry.ModTime !== "string" ||
        !Number.isFinite(Date.parse(entry.ModTime)),
    )
  ) {
    throw new Error("DRIVE_INVENTORY_METADATA_INVALID");
  }
  const protectedNames = validateProtectedPair(entries, protectedFile);
  const entriesByPath = new Map(
    entries.map((entry) => [entry.Path || entry.Name, entry]),
  );
  const candidates = [];

  for (const line of dryRunLog.split(/\r?\n/)) {
    const match = line.match(DRY_RUN_LINE_PATTERN);
    if (!match) {
      continue;
    }

    const candidatePath = normalizeCandidatePath(match[1]);
    const entry = entriesByPath.get(candidatePath);
    if (!entry) {
      throw new Error("DRIVE_DRY_RUN_CANDIDATE_NOT_IN_INVENTORY");
    }
    if (protectedNames.includes(entry.Name)) {
      throw new Error("PROTECTED_BACKUP_PAIR_CANDIDATE");
    }
    candidates.push(entry);
  }

  return {
    entries,
    protectedNames,
    candidates: [
      ...new Map(
        candidates.map((entry) => [entry.Path || entry.Name, entry]),
      ).values(),
    ],
  };
}

function renderRetentionSummary(report) {
  const lines = [
    "### Read-only Drive inventory",
    `- Files found: ${report.entries.length}`,
    `- Protected archive and sidecar: ${report.protectedNames.join(", ")}`,
    "",
    "### 30-day retention dry-run candidates",
  ];

  if (report.candidates.length === 0) {
    lines.push("- None.");
  } else {
    for (const entry of report.candidates) {
      lines.push(
        `- ${entry.Path || entry.Name} — ${entry.Size} bytes; modified ${entry.ModTime}`,
      );
    }
  }

  lines.push("", "### Drive files");
  for (const entry of report.entries) {
    lines.push(
      `- ${entry.Path || entry.Name} — ${entry.Size} bytes; modified ${entry.ModTime}`,
    );
  }

  return `${lines.join("\n")}\n`;
}

function readFile(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    throw new Error("DRIVE_RETENTION_INPUT_UNAVAILABLE");
  }
}

function main(args) {
  if (args[0] === "verify-pair" && args.length === 3) {
    const entries = parseInventory(readFile(args[1]));
    validateProtectedPair(entries, args[2]);
    console.log("Protected backup archive and checksum sidecar are present.");
    return;
  }

  if (args[0] === "report" && args.length === 4) {
    const report = createRetentionReport(
      readFile(args[1]),
      readFile(args[2]),
      args[3],
    );
    process.stdout.write(renderRetentionSummary(report));
    return;
  }

  console.error(
    "Usage: check-drive-retention.js verify-pair <inventory.json> <protected-file> | report <inventory.json> <dry-run.log> <protected-file>",
  );
  process.exitCode = 2;
}

module.exports = {
  createRetentionReport,
  parseInventory,
  renderRetentionSummary,
  validateProtectedPair,
};

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "DRIVE_RETENTION_CHECK_FAILED",
    );
    process.exitCode = 1;
  }
}
