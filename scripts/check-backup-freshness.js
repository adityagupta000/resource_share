#!/usr/bin/env node

"use strict";

const DEFAULT_THRESHOLD_HOURS = 26;

function evaluateBackupFreshness(
  runs,
  { nowMs = Date.now(), thresholdHours = DEFAULT_THRESHOLD_HOURS } = {},
) {
  if (
    !Array.isArray(runs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(thresholdHours) ||
    thresholdHours <= 0
  ) {
    throw new Error("Backup freshness input is invalid.");
  }

  const completed = runs
    .filter(
      (run) =>
        run &&
        run.status === "completed" &&
        run.conclusion === "success" &&
        run.head_branch === "main",
    )
    .map((run) => ({
      id: run.id,
      completedAt: Date.parse(run.updated_at),
    }))
    .filter((run) => Number.isInteger(run.id) && Number.isFinite(run.completedAt))
    .sort((left, right) => right.completedAt - left.completedAt);

  const thresholdMs = thresholdHours * 60 * 60 * 1000;
  const latest = completed[0];
  if (!latest) {
    return {
      fresh: false,
      code: "NO_COMPLETE_BACKUP_PAIR",
      latestRunId: null,
      ageMs: null,
      thresholdMs,
    };
  }

  const ageMs = Math.max(0, nowMs - latest.completedAt);
  return {
    fresh: ageMs <= thresholdMs,
    code: ageMs <= thresholdMs ? "BACKUP_PAIR_CURRENT" : "BACKUP_PAIR_OVERDUE",
    latestRunId: latest.id,
    ageMs,
    thresholdMs,
  };
}

async function getBackupWorkflowRuns({
  repository,
  token,
  apiUrl = "https://api.github.com",
  fetchImpl = fetch,
}) {
  if (
    typeof repository !== "string" ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
    typeof token !== "string" ||
    token.length === 0
  ) {
    const error = new Error("Backup freshness configuration is incomplete.");
    error.code = "FRESHNESS_CONFIGURATION_INVALID";
    throw error;
  }

  const response = await fetchImpl(
    `${apiUrl}/repos/${repository}/actions/workflows/hosted-backup.yml/runs?branch=main&per_page=100`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  if (!response.ok) {
    const error = new Error("GitHub Actions run lookup failed.");
    error.code = `GITHUB_API_HTTP_${response.status}`;
    throw error;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    const error = new Error("GitHub Actions run response was invalid.");
    error.code = "GITHUB_API_RESPONSE_INVALID";
    throw error;
  }
  if (!Array.isArray(payload.workflow_runs)) {
    const error = new Error("GitHub Actions run list was missing.");
    error.code = "GITHUB_API_RESPONSE_INVALID";
    throw error;
  }
  return payload.workflow_runs;
}

async function main() {
  const simulateOverdue = process.argv[2] === "--simulate-overdue";
  if (
    (process.argv.length > 2 && !simulateOverdue) ||
    process.argv.length > 3
  ) {
    console.error("Usage: node scripts/check-backup-freshness.js [--simulate-overdue]");
    process.exitCode = 2;
    return;
  }

  try {
    const runs = await getBackupWorkflowRuns({
      repository: process.env.GITHUB_REPOSITORY,
      token: process.env.GH_TOKEN,
      apiUrl: process.env.GITHUB_API_URL || "https://api.github.com",
    });
    let result = evaluateBackupFreshness(runs);
    if (simulateOverdue) {
      result = { ...result, fresh: false, code: "SIMULATED_BACKUP_FRESHNESS_OVERDUE" };
    }

    console.log(
      JSON.stringify({
        event: "backup_freshness_check",
        code: result.code,
        latest_successful_backup_run_id: result.latestRunId,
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
    const code =
      typeof error?.code === "string" &&
      (/^GITHUB_API_HTTP_[1-5][0-9]{2}$/.test(error.code) ||
        [
          "FRESHNESS_CONFIGURATION_INVALID",
          "GITHUB_API_RESPONSE_INVALID",
        ].includes(error.code))
        ? error.code
        : "BACKUP_FRESHNESS_CHECK_FAILED";
    console.error(JSON.stringify({ event: "backup_freshness_check_failed", code }));
    process.exitCode = 1;
  }
}

module.exports = { evaluateBackupFreshness, getBackupWorkflowRuns };

if (require.main === module) {
  main();
}
