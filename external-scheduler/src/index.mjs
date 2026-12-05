const API_BASE = "https://api.github.com";
const API_VERSION = "2022-11-28";
const DEFAULT_BRANCH = "main";
const PROBE_CRON = "3,13,23,33,43,53 * * * *";
const USER_AGENT = "CampusConnect-External-Scheduler/1.0";

const WORKFLOWS = Object.freeze({
  probe: {
    file: "hosted-scheduler-probe.yml",
    title: "CampusConnect scheduler probe",
  },
  cleanup: {
    file: "hosted-cleanup.yml",
    title: "Hosted cleanup",
  },
  freshness: {
    file: "hosted-backup-freshness.yml",
    title: "Hosted backup freshness",
  },
});

const EXTERNAL_CRONS = new Map([
  ["47 3 * * *", "cleanup"],
  ["*/15 * * * *", "freshness"],
]);

class SchedulerError extends Error {
  constructor(code, status, details = {}) {
    super(code);
    this.name = "SchedulerError";
    this.code = code;
    this.status = status;
    this.requestId = details.requestId;
    this.reason = details.reason;
  }
}

function base64Url(value) {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodePemBody(pem, label) {
  const escapedNewlines = pem.replace(/\\n/g, "\n");
  const header = `-----BEGIN ${label}-----`;
  const footer = `-----END ${label}-----`;
  if (!escapedNewlines.includes(header) || !escapedNewlines.includes(footer)) {
    throw new SchedulerError("github_app_private_key_format_invalid");
  }
  const body = escapedNewlines
    .replace(header, "")
    .replace(footer, "")
    .replace(/\s/g, "");
  const binary = atob(body);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function derLength(length) {
  if (length < 0x80) {
    return Uint8Array.of(length);
  }
  const bytes = [];
  let remainder = length;
  while (remainder > 0) {
    bytes.unshift(remainder & 0xff);
    remainder >>>= 8;
  }
  return Uint8Array.of(0x80 | bytes.length, ...bytes);
}

function derValue(tag, value) {
  return Uint8Array.of(tag, ...derLength(value.length), ...value);
}

function pkcs1ToPkcs8(pkcs1) {
  const algorithmIdentifier = Uint8Array.of(
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01,
    0x01, 0x05, 0x00,
  );
  const version = Uint8Array.of(0x02, 0x01, 0x00);
  const privateKey = derValue(0x04, pkcs1);
  const content = new Uint8Array(
    version.length + algorithmIdentifier.length + privateKey.length,
  );
  content.set(version);
  content.set(algorithmIdentifier, version.length);
  content.set(privateKey, version.length + algorithmIdentifier.length);
  return derValue(0x30, content);
}

function decodePrivateKey(pem) {
  if (pem.replace(/\\n/g, "\n").includes("-----BEGIN RSA PRIVATE KEY-----")) {
    return pkcs1ToPkcs8(decodePemBody(pem, "RSA PRIVATE KEY"));
  }
  return decodePemBody(pem, "PRIVATE KEY");
}

async function createAppJwt(env, now = Date.now, cryptoApi = crypto) {
  if (!env.GITHUB_APP_ID || !env.GITHUB_APP_PRIVATE_KEY) {
    throw new SchedulerError("github_app_credentials_missing");
  }

  const issuedAt = Math.floor(now() / 1000) - 60;
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      iss: env.GITHUB_APP_ID,
      iat: issuedAt,
      exp: issuedAt + 540,
    }),
  );
  const unsigned = `${header}.${payload}`;
  const key = await cryptoApi.subtle.importKey(
    "pkcs8",
    decodePrivateKey(env.GITHUB_APP_PRIVATE_KEY),
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );
  const signature = await cryptoApi.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

function sanitizedRejectionReason(message, status) {
  if (
    /resource not accessible by integration|integration does not have permission/i.test(
      message,
    )
  ) {
    return "installation_permission_denied";
  }
  if (/bad credentials|invalid (token|credential)/i.test(message)) {
    return "credentials_rejected";
  }
  if (/rate limit|abuse detection/i.test(message)) {
    return "rate_limited";
  }
  if (status === 403) {
    return "forbidden_or_policy_denied";
  }
  if (status === 401) {
    return "credentials_rejected";
  }
  if (status === 404) {
    return "resource_not_found";
  }
  if (status === 422) {
    return "request_validation_failed";
  }
  if (status === 429) {
    return "rate_limited";
  }
  return `http_${status}_rejected`;
}

async function githubApiError(code, response) {
  let message = "";
  const body = await response.text();
  if (body) {
    try {
      const payload = JSON.parse(body);
      if (typeof payload.message === "string") {
        message = payload.message;
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
    }
  }
  return new SchedulerError(code, response.status, {
    requestId: response.headers.get("x-github-request-id") || undefined,
    reason: sanitizedRejectionReason(message, response.status),
  });
}

async function createInstallationToken(env, fetchImpl, now) {
  if (!env.GITHUB_INSTALLATION_ID || !env.GITHUB_REPOSITORY) {
    throw new SchedulerError("github_app_installation_missing");
  }
  const jwt = await createAppJwt(env, now);
  const response = await fetchImpl(
    `${API_BASE}/app/installations/${encodeURIComponent(env.GITHUB_INSTALLATION_ID)}/access_tokens`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        "X-GitHub-Api-Version": API_VERSION,
      },
      body: JSON.stringify({
        repositories: [env.GITHUB_REPOSITORY],
      }),
    },
  );
  if (!response.ok) {
    throw await githubApiError("github_installation_token_failed", response);
  }
  const payload = await response.json();
  if (typeof payload.token !== "string" || payload.token.length === 0) {
    throw new SchedulerError("github_installation_token_invalid");
  }
  return payload.token;
}

function repositoryPath(env) {
  if (
    !/^[A-Za-z0-9_.-]+$/.test(env.GITHUB_OWNER || "") ||
    !/^[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY || "")
  ) {
    throw new SchedulerError("github_repository_configuration_invalid");
  }
  return `${env.GITHUB_OWNER}/${env.GITHUB_REPOSITORY}`;
}

function workflowRunName(workflow, requestId) {
  return `${workflow.title} ${requestId}`;
}

function createRequestId(workflowName, scheduledTime) {
  const timestamp = new Date(scheduledTime)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  return `cc-${workflowName}-${timestamp}`;
}

function resolvePlan(cron, mode) {
  if (mode === "probe" && cron === PROBE_CRON) {
    return {
      kind: "probe",
      workflow: WORKFLOWS.probe,
    };
  }
  if (mode === "external") {
    const kind = EXTERNAL_CRONS.get(cron);
    if (kind) {
      return {
        kind,
        workflow: WORKFLOWS[kind],
      };
    }
  }
  return null;
}

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
    "X-GitHub-Api-Version": API_VERSION,
  };
}

async function githubJson(fetchImpl, url, token) {
  const response = await fetchImpl(url, {
    headers: githubHeaders(token),
  });
  if (!response.ok) {
    throw await githubApiError("github_read_failed", response);
  }
  return response.json();
}

async function readVariable(fetchImpl, token, repository, name) {
  const response = await fetchImpl(
    `${API_BASE}/repos/${repository}/actions/variables/${name}`,
    { headers: githubHeaders(token) },
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw await githubApiError("github_variable_read_failed", response);
  }
  const payload = await response.json();
  return typeof payload.value === "string" ? payload.value : null;
}

function dispatchInputs(plan, requestId) {
  if (plan.kind === "probe") {
    return { scheduler_request_id: requestId };
  }
  return {
    external_scheduler: "true",
    scheduler_request_id: requestId,
    ...(plan.kind === "freshness" ? { simulate_overdue: "false" } : {}),
  };
}

async function dispatchWorkflow(fetchImpl, token, repository, plan, requestId) {
  const response = await fetchImpl(
    `${API_BASE}/repos/${repository}/actions/workflows/${encodeURIComponent(plan.workflow.file)}/dispatches`,
    {
      method: "POST",
      headers: {
        ...githubHeaders(token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref: DEFAULT_BRANCH,
        inputs: dispatchInputs(plan, requestId),
      }),
    },
  );
  if (response.status !== 204) {
    throw await githubApiError("workflow_dispatch_failed", response);
  }
}

async function findDispatchedRun(
  fetchImpl,
  token,
  repository,
  plan,
  requestId,
) {
  const url = new URL(
    `${API_BASE}/repos/${repository}/actions/workflows/${encodeURIComponent(plan.workflow.file)}/runs`,
  );
  url.searchParams.set("branch", DEFAULT_BRANCH);
  url.searchParams.set("event", "workflow_dispatch");
  url.searchParams.set("per_page", "50");

  const payload = await githubJson(fetchImpl, url.toString(), token);
  if (!Array.isArray(payload.workflow_runs)) {
    throw new SchedulerError("github_workflow_runs_invalid");
  }
  const expectedTitle = workflowRunName(plan.workflow, requestId);
  return payload.workflow_runs.find(
    (run) =>
      run.display_title === expectedTitle &&
      run.head_branch === DEFAULT_BRANCH,
  );
}

export async function runScheduledEvent(controller, env, dependencies = {}) {
  const fetchImpl = dependencies.fetch || fetch;
  const now = dependencies.now || Date.now;
  const sleep =
    dependencies.sleep ||
    ((milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const maxPollAttempts = dependencies.maxPollAttempts || 12;
  const pollIntervalMs = dependencies.pollIntervalMs || 5000;
  const mode = env.SCHEDULER_MODE || "probe";
  const plan = resolvePlan(controller.cron, mode);
  if (!plan) {
    return { status: "skipped", reason: "cron_or_mode_not_mapped" };
  }

  const repository = repositoryPath(env);
  const requestId = createRequestId(
    plan.kind,
    controller.scheduledTime || now(),
  );
  const token = dependencies.getToken
    ? await dependencies.getToken()
    : await createInstallationToken(env, fetchImpl, now);
  const repo = await githubJson(
    fetchImpl,
    `${API_BASE}/repos/${repository}`,
    token,
  );
  if (repo.default_branch !== DEFAULT_BRANCH) {
    throw new SchedulerError("github_default_branch_mismatch");
  }

  if (plan.kind !== "probe") {
    const schedulesEnabled = await readVariable(
      fetchImpl,
      token,
      repository,
      "ENABLE_HOSTED_SCHEDULES",
    );
    if (schedulesEnabled !== "true") {
      return { status: "skipped", reason: "schedule_gate_disabled" };
    }
  }
  if (mode === "external" && plan.kind !== "probe") {
    const schedulerMode = await readVariable(
      fetchImpl,
      token,
      repository,
      "HOSTED_SCHEDULER_MODE",
    );
    if (schedulerMode !== "external") {
      return { status: "skipped", reason: "external_cutover_inactive" };
    }
  }
  if (plan.kind === "cleanup") {
    const cleanupEnabled = await readVariable(
      fetchImpl,
      token,
      repository,
      "ENABLE_HOSTED_CLEANUP",
    );
    if (cleanupEnabled !== "true") {
      return { status: "skipped", reason: "cleanup_gate_disabled" };
    }
  }

  const existingRun = await findDispatchedRun(
    fetchImpl,
    token,
    repository,
    plan,
    requestId,
  );
  if (existingRun) {
    return {
      status: "confirmed",
      workflow: plan.workflow.file,
      requestId,
      runId: existingRun.id,
      runUrl: existingRun.html_url,
      alreadyDispatched: true,
    };
  }

  await dispatchWorkflow(fetchImpl, token, repository, plan, requestId);
  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    const run = await findDispatchedRun(
      fetchImpl,
      token,
      repository,
      plan,
      requestId,
    );
    if (run) {
      return {
        status: "confirmed",
        workflow: plan.workflow.file,
        requestId,
        runId: run.id,
        runUrl: run.html_url,
      };
    }
    if (attempt + 1 < maxPollAttempts) {
      await sleep(pollIntervalMs);
    }
  }

  return {
    status: "missed",
    workflow: plan.workflow.file,
    requestId,
  };
}

export default {
  async scheduled(controller, env) {
    const scheduledAt = new Date(controller.scheduledTime).toISOString();
    try {
      const result = await runScheduledEvent(controller, env);
      console.log(
        JSON.stringify({
          event:
            result.status === "confirmed"
              ? "dispatch_confirmed"
              : result.status === "missed"
                ? "dispatch_missed"
                : "dispatch_skipped",
          workflow: result.workflow || null,
          request_id: result.requestId || null,
          run_id: result.runId || null,
          scheduled_at: scheduledAt,
          reason: result.reason || null,
        }),
      );
      if (result.status === "missed") {
        throw new SchedulerError("workflow_run_not_observed");
      }
    } catch (error) {
      const code =
        error instanceof SchedulerError ? error.code : "scheduler_internal_error";
      const status = error instanceof SchedulerError ? error.status : undefined;
      const githubRequestId =
        error instanceof SchedulerError ? error.requestId : undefined;
      const reason = error instanceof SchedulerError ? error.reason : undefined;
      console.error(
        JSON.stringify({
          event: "scheduler_failed",
          code,
          status,
          github_request_id: githubRequestId,
          reason,
          scheduled_at: scheduledAt,
        }),
      );
      throw new Error(code);
    }
  },
};

export {
  createAppJwt,
  createInstallationToken,
  dispatchInputs,
  findDispatchedRun,
  resolvePlan,
  workflowRunName,
};
