import assert from "node:assert/strict";
import { generateKeyPairSync, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  default as scheduler,
  createAppJwt,
  createInstallationToken,
  dispatchInputs,
  resolvePlan,
  runScheduledEvent,
  workflowRunName,
} from "../src/index.mjs";

const repo = "adityagupta000/resource_share";
const scheduledTime = Date.UTC(2026, 11, 1, 2, 17);
const workflowNames = {
  backup: "Hosted encrypted backup",
  cleanup: "Hosted cleanup",
  freshness: "Hosted backup freshness",
  probe: "CampusConnect scheduler probe",
};

function response(payload, status = 200, headers = {}) {
  return new Response(
    payload === null ? null : JSON.stringify(payload),
    { status, headers },
  );
}

function createHarness({
  mode = "external",
  gate = "true",
  cleanupGate = "false",
  schedulerMode = "external",
  existingRun = false,
  reportRun = false,
} = {}) {
  const calls = [];
  const runListings = new Map();
  const env = {
    GITHUB_OWNER: "adityagupta000",
    GITHUB_REPOSITORY: "resource_share",
    SCHEDULER_MODE: mode,
  };
  const fetch = async (url, options = {}) => {
    const parsedUrl = new URL(url);
    calls.push({ url: parsedUrl, options });

    if (parsedUrl.pathname === `/repos/${repo}`) {
      return response({ default_branch: "main" });
    }

    if (parsedUrl.pathname === `/repos/${repo}/actions/variables/ENABLE_HOSTED_SCHEDULES`) {
      return response({ value: gate });
    }
    if (parsedUrl.pathname === `/repos/${repo}/actions/variables/HOSTED_SCHEDULER_MODE`) {
      return response({ value: schedulerMode });
    }
    if (parsedUrl.pathname === `/repos/${repo}/actions/variables/ENABLE_HOSTED_CLEANUP`) {
      return response({ value: cleanupGate });
    }

    const runsMatch = parsedUrl.pathname.match(
      new RegExp(`^/repos/${repo}/actions/workflows/([^/]+)/runs$`),
    );
    if (runsMatch) {
      const workflowFile = decodeURIComponent(runsMatch[1]);
      const count = runListings.get(workflowFile) || 0;
      runListings.set(workflowFile, count + 1);
      const shouldReport =
        (existingRun && count === 0) || (reportRun && count > 0);
      const kind = workflowFile.replace(/^hosted-(.*)\.yml$/, "$1");
      const name =
        kind === "scheduler-probe"
          ? "probe"
          : kind === "backup-freshness"
            ? "freshness"
            : kind;
      return response({
        workflow_runs: shouldReport
          ? [
              {
                id: 7001,
                display_title: workflowRunName(
                  { title: workflowNames[name] },
                  `cc-${name}-${new Date(scheduledTime)
                    .toISOString()
                    .replace(/[-:]/g, "")
                    .replace(/\.\d{3}Z$/, "Z")}`,
                ),
                head_branch: "main",
                html_url: "https://github.com/adityagupta000/resource_share/actions/runs/7001",
              },
            ]
          : [],
      });
    }

    if (options.method === "POST" && parsedUrl.pathname.endsWith("/dispatches")) {
      return response(null, 204);
    }

    throw new Error(`Unexpected request: ${options.method || "GET"} ${url}`);
  };

  return { calls, env, fetch };
}

function scheduledController(cron) {
  return { cron, scheduledTime };
}

test("GitHub App RSA private keys can be used to create signed JWTs", async () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const jwt = await createAppJwt(
    {
      GITHUB_APP_ID: "12345",
      GITHUB_APP_PRIVATE_KEY: privateKey,
    },
    () => 1_798_765_200_000,
    webcrypto,
  );

  assert.equal(jwt.split(".").length, 3);
  assert.deepEqual(
    JSON.parse(Buffer.from(jwt.split(".")[0], "base64url").toString("utf8")),
    { alg: "RS256", typ: "JWT" },
  );
  assert.equal(
    JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")).iss,
    "12345",
  );
});

test("installation token requests use explicit JSON headers and sanitize GitHub rejections", async () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  let tokenRequest;
  const env = {
    GITHUB_APP_ID: "12345",
    GITHUB_APP_PRIVATE_KEY: privateKey,
    GITHUB_INSTALLATION_ID: "67890",
    GITHUB_REPOSITORY: "resource_share",
  };

  await assert.rejects(
    createInstallationToken(
      env,
      async (url, options) => {
        tokenRequest = { url, options };
        return response(
          {
            message:
              "Resource not accessible by integration: private diagnostic text",
          },
          403,
          { "x-github-request-id": "GH-REQUEST-123" },
        );
      },
      () => 1_798_765_200_000,
    ),
    (error) => {
      assert.equal(error.code, "github_installation_token_failed");
      assert.equal(error.status, 403);
      assert.equal(error.requestId, "GH-REQUEST-123");
      assert.equal(error.reason, "installation_permission_denied");
      assert.equal(error.message, "github_installation_token_failed");
      assert.doesNotMatch(error.message, /private diagnostic text/);
      return true;
    },
  );

  assert.equal(tokenRequest.options.headers["User-Agent"], "CampusConnect-External-Scheduler/1.0");
  assert.equal(tokenRequest.options.headers["Content-Type"], "application/json");
  assert.equal(
    tokenRequest.options.body,
    JSON.stringify({ repositories: ["resource_share"] }),
  );
});

test("scheduled failure logs GitHub request ID and sanitized reason only", async () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const env = {
    GITHUB_APP_ID: "12345",
    GITHUB_APP_PRIVATE_KEY: privateKey,
    GITHUB_INSTALLATION_ID: "67890",
    GITHUB_OWNER: "adityagupta000",
    GITHUB_REPOSITORY: "resource_share",
    SCHEDULER_MODE: "probe",
  };
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const errorLines = [];
  globalThis.fetch = async () =>
    response(
      { message: "Resource not accessible by integration: private diagnostic text" },
      403,
      { "x-github-request-id": "GH-REQUEST-456" },
    );
  console.error = (line) => errorLines.push(line);

  try {
    await assert.rejects(
      scheduler.scheduled(
        {
          cron: "3,13,23,33,43,53 * * * *",
          scheduledTime,
        },
        env,
      ),
      /github_installation_token_failed/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  }

  assert.equal(errorLines.length, 1);
  assert.deepEqual(JSON.parse(errorLines[0]), {
    event: "scheduler_failed",
    code: "github_installation_token_failed",
    status: 403,
    github_request_id: "GH-REQUEST-456",
    reason: "installation_permission_denied",
    scheduled_at: new Date(scheduledTime).toISOString(),
  });
  assert.doesNotMatch(errorLines[0], /private diagnostic text/);
});

test("probe mode maps only the read-only probe cron", () => {
  assert.equal(
    resolvePlan("3,13,23,33,43,53 * * * *", "probe").kind,
    "probe",
  );
  assert.equal(resolvePlan("17 2 * * *", "probe"), null);
});

test("external dispatches carry a correlation ID and freshness never simulates overdue", () => {
  assert.deepEqual(
    dispatchInputs(
      { kind: "freshness" },
      "cc-freshness-20261201T021700Z",
    ),
    {
      external_scheduler: "true",
      scheduler_request_id: "cc-freshness-20261201T021700Z",
      simulate_overdue: "false",
    },
  );
});

test("external freshness dispatch is gated, targets main, and confirms the matching run", async () => {
  const harness = createHarness({ reportRun: true });
  let tokenCalls = 0;
  const result = await runScheduledEvent(
    scheduledController("*/15 * * * *"),
    harness.env,
    {
      fetch: harness.fetch,
      getToken: async () => {
        tokenCalls += 1;
        return "test-token";
      },
      sleep: async () => {},
      maxPollAttempts: 2,
    },
  );

  assert.equal(result.status, "confirmed");
  assert.equal(result.runId, 7001);
  assert.equal(tokenCalls, 1);
  for (const call of harness.calls) {
    assert.equal(
      call.options.headers["User-Agent"],
      "CampusConnect-External-Scheduler/1.0",
    );
  }
  const dispatch = harness.calls.find(
    (call) =>
      call.options.method === "POST" &&
      call.url.pathname.endsWith("/dispatches"),
  );
  assert.ok(dispatch);
  assert.deepEqual(JSON.parse(dispatch.options.body), {
    ref: "main",
    inputs: {
      external_scheduler: "true",
      scheduler_request_id: result.requestId,
      simulate_overdue: "false",
    },
  });
  assert.ok(
    harness.calls.some((call) =>
      call.url.pathname.endsWith("/actions/variables/ENABLE_HOSTED_SCHEDULES"),
    ),
  );
  assert.ok(
    harness.calls.some((call) =>
      call.url.pathname.endsWith("/actions/variables/HOSTED_SCHEDULER_MODE"),
    ),
  );
});

test("external scheduler does not dispatch when the schedule gate is disabled", async () => {
  const harness = createHarness({ gate: "false" });
  const result = await runScheduledEvent(
    scheduledController("47 3 * * *"),
    harness.env,
    { fetch: harness.fetch, getToken: async () => "test-token" },
  );

  assert.deepEqual(result, {
    status: "skipped",
    reason: "schedule_gate_disabled",
  });
  assert.equal(
    harness.calls.some((call) => call.options.method === "POST"),
    false,
  );
});

test("external scheduler remains inactive until the repository cutover variable is set", async () => {
  const harness = createHarness({ schedulerMode: "native" });
  const result = await runScheduledEvent(
    scheduledController("47 3 * * *"),
    harness.env,
    { fetch: harness.fetch, getToken: async () => "test-token" },
  );

  assert.deepEqual(result, {
    status: "skipped",
    reason: "external_cutover_inactive",
  });
  assert.equal(
    harness.calls.some((call) => call.options.method === "POST"),
    false,
  );
});

test("external cleanup remains gated until its separate cleanup variable is enabled", async () => {
  const harness = createHarness({ cleanupGate: "false" });
  const result = await runScheduledEvent(
    scheduledController("47 3 * * *"),
    harness.env,
    { fetch: harness.fetch, getToken: async () => "test-token" },
  );

  assert.deepEqual(result, {
    status: "skipped",
    reason: "cleanup_gate_disabled",
  });
  assert.ok(
    harness.calls.some((call) =>
      call.url.pathname.endsWith("/actions/variables/ENABLE_HOSTED_CLEANUP"),
    ),
  );
  assert.equal(
    harness.calls.some((call) => call.options.method === "POST"),
    false,
  );
});

test("external cleanup dispatches only after both schedule and cleanup gates are enabled", async () => {
  const harness = createHarness({
    cleanupGate: "true",
    reportRun: true,
  });
  const result = await runScheduledEvent(
    scheduledController("47 3 * * *"),
    harness.env,
    {
      fetch: harness.fetch,
      getToken: async () => "test-token",
      sleep: async () => {},
      maxPollAttempts: 2,
    },
  );

  assert.equal(result.status, "confirmed");
  assert.equal(result.runId, 7001);
  assert.ok(
    harness.calls.some((call) =>
      call.url.pathname.endsWith("/actions/variables/ENABLE_HOSTED_CLEANUP"),
    ),
  );
});

test("a retry recognizes an already-dispatched run instead of dispatching again", async () => {
  const harness = createHarness({ existingRun: true });
  const result = await runScheduledEvent(
    scheduledController("*/15 * * * *"),
    harness.env,
    { fetch: harness.fetch, getToken: async () => "test-token" },
  );

  assert.equal(result.status, "confirmed");
  assert.equal(result.alreadyDispatched, true);
  assert.equal(
    harness.calls.some((call) => call.options.method === "POST"),
    false,
  );
});

test("a dispatched run missing from GitHub is reported as missed", async () => {
  const harness = createHarness();
  const result = await runScheduledEvent(
    scheduledController("*/15 * * * *"),
    harness.env,
    {
      fetch: harness.fetch,
      getToken: async () => "test-token",
      sleep: async () => {},
      maxPollAttempts: 2,
    },
  );

  assert.equal(result.status, "missed");
  assert.equal(
    harness.calls.filter((call) => call.options.method === "POST").length,
    1,
  );
});

test("read-only probe dispatch does not consult production schedule gates", async () => {
  const harness = createHarness({ mode: "probe", gate: "false" });
  const result = await runScheduledEvent(
    scheduledController("3,13,23,33,43,53 * * * *"),
    harness.env,
    {
      fetch: harness.fetch,
      getToken: async () => "test-token",
      sleep: async () => {},
      maxPollAttempts: 1,
    },
  );

  assert.equal(result.status, "missed");
  assert.equal(
    harness.calls.some((call) =>
      call.url.pathname.includes("/actions/variables/"),
    ),
    false,
  );
  assert.ok(
    harness.calls.some((call) =>
      call.url.pathname.endsWith("/workflows/hosted-scheduler-probe.yml/runs"),
    ),
  );
});

test("workflow gates and production protections remain explicit", async () => {
  const backup = await readFile(
    new URL("../../.github/workflows/hosted-backup.yml", import.meta.url),
    "utf8",
  );
  const cleanup = await readFile(
    new URL("../../.github/workflows/hosted-cleanup.yml", import.meta.url),
    "utf8",
  );
  const freshness = await readFile(
    new URL("../../.github/workflows/hosted-backup-freshness.yml", import.meta.url),
    "utf8",
  );
  const probe = await readFile(
    new URL("../../.github/workflows/hosted-scheduler-probe.yml", import.meta.url),
    "utf8",
  );

  for (const workflow of [cleanup, freshness]) {
    assert.match(workflow, /vars\.ENABLE_HOSTED_SCHEDULES == 'true'/);
    assert.match(workflow, /vars\.HOSTED_SCHEDULER_MODE == 'external'/);
    assert.match(workflow, /github\.event\.inputs\.external_scheduler != 'true'/);
    assert.match(workflow, /Verify the default branch/);
  }
  assert.match(backup, /workflow_dispatch:/);
  assert.doesNotMatch(backup, /schedule:/);
  assert.doesNotMatch(backup, /external_scheduler/);
  assert.equal(resolvePlan("17 2 * * *", "external"), null);
  assert.equal(resolvePlan("47 3 * * *", "external").kind, "cleanup");
  assert.equal(resolvePlan("*/15 * * * *", "external").kind, "freshness");
  for (const workflow of [backup, cleanup]) {
    assert.match(
      workflow,
      /campusconnect-hosted-maintenance-\$\{\{ github\.repository \}\}/,
    );
    assert.match(workflow, /cancel-in-progress: false/);
    assert.match(workflow, /queue: max/);
  }
  assert.match(
    freshness,
    /campusconnect-hosted-backup-freshness-\$\{\{ github\.repository \}\}/,
  );
  assert.match(freshness, /cancel-in-progress: true/);
  assert.match(backup, /Verify the production storage target/);
  assert.match(backup, /PROTECTED_BACKUP_FILE\.sha256/);
  assert.match(cleanup, /ENABLE_AUDIT_LOG_CLEANUP: "false"/);
  assert.match(cleanup, /vars\.ENABLE_HOSTED_CLEANUP == 'true'/);
  assert.match(cleanup, /Verify the production storage target/);
  assert.match(freshness, /simulate_overdue:[\s\S]*?default: false/);
  assert.match(probe, /permissions: \{\}/);
  assert.doesNotMatch(probe, /secrets\.|DATABASE_DIRECT_URL|S3_ENDPOINT/);
  assert.match(probe, /GITHUB_EVENT_NAME/);
  assert.match(probe, /GITHUB_SHA/);
});
