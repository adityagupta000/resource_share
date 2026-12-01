#!/usr/bin/env node

const { spawn, execFile } = require("child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createGzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { Client } = require("pg");
const {
  getDirectDatabaseConfig,
  getDirectDatabaseUrl,
} = require("./database-connection");
const {
  downloadPrivateObjectToFile,
  getPrivateStorageConfig,
  validateStorageKey,
} = require("./private-object-storage");

const SAFE_BACKUP_STAGES = new Set([
  "backup_setup",
  "database_connection",
  "database_target_check",
  "database_snapshot",
  "snapshot_export",
  "snapshot_inventory",
  "pg_dump",
  "object_inventory",
  "s3_object_read",
  "checksum_verification",
  "uploads_archive",
  "manifest_write",
  "local_retention",
]);
const SAFE_DIAGNOSTIC_CODE = /^[A-Za-z0-9_.-]{1,64}$/;
const SAFE_PROVIDER_CODES = new Set([
  "AccessDenied",
  "BadRequest",
  "ExpiredToken",
  "Forbidden",
  "InternalError",
  "InvalidAccessKeyId",
  "InvalidRequest",
  "NoSuchBucket",
  "NoSuchKey",
  "NotFound",
  "RequestTimeout",
  "ServiceUnavailable",
  "SignatureDoesNotMatch",
  "SlowDown",
  "Throttling",
  "TooManyRequests",
  "Unauthorized",
]);

class BackupStageFailure extends Error {
  constructor(stage, safeCode, httpStatus, additionalCodes = []) {
    const safeStage = SAFE_BACKUP_STAGES.has(stage) ? stage : "backup_setup";
    const safeDiagnosticCode =
      typeof safeCode === "string" && SAFE_DIAGNOSTIC_CODE.test(safeCode)
        ? safeCode
        : "UNKNOWN";
    const safeAdditionalCodes = Array.isArray(additionalCodes)
      ? additionalCodes.filter(
          (code) =>
            typeof code === "string" && SAFE_DIAGNOSTIC_CODE.test(code),
        )
      : [];
    const safeStatus =
      Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
        ? httpStatus
        : undefined;
    super(
      `stage=${safeStage} code=${safeDiagnosticCode}${
        safeStatus ? ` http_status=${safeStatus}` : ""
      }${
        safeAdditionalCodes.length
          ? ` additional_codes=${safeAdditionalCodes.join(",")}`
          : ""
      }`,
    );
    this.name = "BackupStageFailure";
    this.stage = safeStage;
    this.safeCode = safeDiagnosticCode;
    this.httpStatus = safeStatus;
    this.additionalCodes = safeAdditionalCodes;
  }
}

function getSafeErrorCode(error, fallbackCode) {
  if (!error || typeof error !== "object") {
    return fallbackCode;
  }

  const record = error;
  for (const candidate of [record.code, record.Code]) {
    if (
      typeof candidate === "string" &&
      (/^[0-9A-Z]{5}$/.test(candidate) ||
        /^E[A-Z][A-Z0-9_]{1,31}$/.test(candidate) ||
        /^ERR_[A-Z0-9_]{1,32}$/.test(candidate) ||
        SAFE_PROVIDER_CODES.has(candidate))
    ) {
      return candidate;
    }
  }
  if (typeof record.name === "string" && SAFE_PROVIDER_CODES.has(record.name)) {
    return record.name;
  }
  return fallbackCode;
}

function getSafeHttpStatus(error) {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const status = error.$metadata?.httpStatusCode;
  return Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : undefined;
}

function asBackupStageFailure(stage, error, fallbackCode) {
  if (error instanceof BackupStageFailure) {
    return error;
  }
  return new BackupStageFailure(
    stage,
    getSafeErrorCode(error, fallbackCode),
    getSafeHttpStatus(error),
  );
}

function addSafeFailureCode(failure, error, fallbackCode) {
  return new BackupStageFailure(
    failure.stage,
    failure.safeCode,
    failure.httpStatus,
    [
      ...failure.additionalCodes,
      getSafeErrorCode(error, fallbackCode),
    ],
  );
}

const privateStorageEnvironment =
  process.env.UPLOAD_STORAGE_BACKEND === "s3"
    ? {
        ...process.env,
        S3_ACCESS_KEY_ID:
          process.env.S3_BACKUP_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID,
        S3_SECRET_ACCESS_KEY:
          process.env.S3_BACKUP_SECRET_ACCESS_KEY ||
          process.env.S3_SECRET_ACCESS_KEY,
      }
    : process.env;
const privateStorageConfig = getPrivateStorageConfig(privateStorageEnvironment);

const config = {
  backupDir: process.env.BACKUP_DIR || "/backups",
  retentionDays: Number.parseInt(process.env.BACKUP_RETENTION_DAYS || "30", 10),
  databaseDirectUrl: getDirectDatabaseUrl(),
  dbHost: process.env.DB_HOST || "db",
  dbPort: process.env.DB_PORT || "5432",
  dbUser:
    process.env.DB_BACKUP_USER ||
    process.env.DB_USER ||
    "campusconnect_backup_login",
  dbName: process.env.DB_NAME || "campusconnect_demo",
  dbPassword: process.env.DB_BACKUP_PASSWORD || process.env.DB_PASSWORD,
  expectedNeonBranchId: process.env.EXPECTED_NEON_BRANCH_ID,
  privateStorage: privateStorageConfig,
};

function assertConfig() {
  if (!config.dbPassword) {
    throw new Error("DB_PASSWORD is required for backups.");
  }
  if (!Number.isInteger(config.retentionDays) || config.retentionDays < 1) {
    throw new Error("BACKUP_RETENTION_DAYS must be a positive integer.");
  }
  if (
    config.privateStorage.backend === "local" &&
    !fs.statSync(config.privateStorage.root).isDirectory()
  ) {
    throw new Error(
      `Upload directory is unavailable: ${config.privateStorage.root}`,
    );
  }
}

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest("hex");
}

function getPgDumpFailureCode(stderr) {
  const text = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr);
  if (
    /\b28P01\b|password authentication failed|no password supplied|SASL authentication failed|role .+ does not exist/i.test(
      text,
    )
  ) {
    return "PG_DUMP_AUTHENTICATION_FAILURE";
  }
  if (
    /\b42501\b|permission denied|must be owner|insufficient privilege|not authorized/i.test(
      text,
    )
  ) {
    return "PG_DUMP_PERMISSION_DENIED";
  }
  if (
    /invalid snapshot identifier|could not import .{0,80}snapshot|snapshot.{0,100}(invalid|expired|not available|does not exist)/i.test(
      text,
    )
  ) {
    return "PG_DUMP_SNAPSHOT_FAILURE";
  }
  if (
    /\bSSL\b|\bTLS\b|certificate verify|certificate.{0,80}(invalid|failed|does not match)|root certificate/i.test(
      text,
    )
  ) {
    return "PG_DUMP_TLS_FAILURE";
  }
  if (/\btimeout expired\b|\bconnection timed out\b|\btimed out\b/i.test(text)) {
    return "PG_DUMP_CONNECTION_TIMEOUT";
  }
  if (
    /could not translate host name|could not resolve host|could not connect to server|connection refused|connection to server at .{0,300} failed|network is unreachable|no route to host|server closed the connection unexpectedly/i.test(
      text,
    )
  ) {
    return "PG_DUMP_CONNECTION_FAILURE";
  }
  return null;
}

function getPgDumpArgs(snapshotId) {
  const directDatabaseConfig = config.databaseDirectUrl
    ? getSnapshotDatabaseConfig()
    : null;
  return [
    "-h",
    directDatabaseConfig ? directDatabaseConfig.host : config.dbHost,
    "-p",
    String(directDatabaseConfig ? directDatabaseConfig.port : config.dbPort),
    "-d",
    directDatabaseConfig ? directDatabaseConfig.database : config.dbName,
    "-U",
    config.dbUser,
    "--no-owner",
    "--no-acl",
    "--enable-row-security",
    ...(snapshotId ? [`--snapshot=${snapshotId}`] : []),
  ];
}

function getPgDumpEnvironment() {
  const directDatabaseConfig = config.databaseDirectUrl
    ? getSnapshotDatabaseConfig()
    : null;
  return {
    ...process.env,
    ...(directDatabaseConfig
      ? {
          PGSSLMODE: "verify-full",
          ...(directDatabaseConfig.channelBinding
            ? { PGCHANNELBINDING: directDatabaseConfig.channelBinding }
            : {}),
        }
      : {}),
    PGPASSWORD: config.dbPassword,
  };
}

function getSafeStreamErrorCode(error, fallbackCode) {
  const code = error && typeof error === "object" ? error.code : undefined;
  return typeof code === "string" && /^[A-Z0-9_.-]{1,32}$/.test(code)
    ? code
    : fallbackCode;
}

/**
 * @typedef {object} PgDumpDiagnosticResult
 * @property {number | null} pgDumpExitCode
 * @property {string | null} pgDumpSignal
 * @property {string | null} spawnErrorCode
 * @property {string | null} gzipErrorCode
 * @property {string | null} outputWriteErrorCode
 * @property {string | null} outputPipelineErrorCode
 * @property {string | null} stderrCaptureErrorCode
 */

async function runPgDumpWithSnapshot(outputPath, snapshotId) {
  const child = spawn("pg_dump", getPgDumpArgs(snapshotId), {
    env: getPgDumpEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const maxStderrBytes = 64 * 1024;
  const stderrHeadLimit = Math.floor(maxStderrBytes / 2);
  const stderrTailLimit = maxStderrBytes - stderrHeadLimit;
  const stderrHeadChunks = [];
  let stderrHeadBytes = 0;
  let stderrTotalBytes = 0;
  let stderrTail = Buffer.alloc(0);
  if (child.stderr) {
    child.stderr.on("data", (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      stderrTotalBytes = Math.min(
        maxStderrBytes + 1,
        stderrTotalBytes + buffer.length,
      );

      const headLength = Math.min(
        buffer.length,
        stderrHeadLimit - stderrHeadBytes,
      );
      if (headLength > 0) {
        stderrHeadChunks.push(Buffer.from(buffer.subarray(0, headLength)));
        stderrHeadBytes += headLength;
      }

      if (buffer.length >= stderrTailLimit) {
        stderrTail = Buffer.from(
          buffer.subarray(buffer.length - stderrTailLimit),
        );
        return;
      }

      const tailOverflow = Math.max(
        0,
        stderrTail.length + buffer.length - stderrTailLimit,
      );
      stderrTail = Buffer.concat([
        stderrTail.subarray(tailOverflow),
        buffer,
      ]);
    });
  }
  const exit = new Promise((resolve, reject) => {
    child.once("error", (error) => {
      reject(
        asBackupStageFailure("pg_dump", error, "PG_DUMP_SPAWN_FAILED"),
      );
    });
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        const stderrHead = Buffer.concat(stderrHeadChunks, stderrHeadBytes);
        const overlap = Math.max(
          0,
          stderrHeadBytes + stderrTail.length - stderrTotalBytes,
        );
        const stderr = Buffer.concat(
          [stderrHead, stderrTail.subarray(overlap)],
          stderrHeadBytes + stderrTail.length - overlap,
        );
        stderrHeadChunks.length = 0;
        stderrTail = Buffer.alloc(0);
        const diagnosticCode = getPgDumpFailureCode(stderr);
        reject(
          new BackupStageFailure(
            "pg_dump",
            diagnosticCode ||
              (Number.isInteger(code)
                ? `PG_DUMP_EXIT_${code}`
                : signal === "SIGTERM"
                  ? "PG_DUMP_SIGTERM"
                  : "PG_DUMP_EXIT_UNKNOWN"),
          ),
        );
      }
    });
  });

  try {
    await Promise.all([
      pipeline(child.stdout, createGzip(), fs.createWriteStream(outputPath, { flags: "wx" })),
      exit,
    ]);
  } catch (error) {
    child.kill("SIGTERM");
    await exit.catch(() => undefined);
    throw asBackupStageFailure("pg_dump", error, "PG_DUMP_FAILED");
  }
}

/**
 * @returns {Promise<PgDumpDiagnosticResult>}
 */
async function runPgDumpDiagnosticWithSnapshot(
  outputPath,
  stderrPath,
  snapshotId,
) {
  const child = spawn("pg_dump", getPgDumpArgs(snapshotId), {
    env: getPgDumpEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stderrFile = fs.createWriteStream(stderrPath, {
    flags: "wx",
    mode: 0o600,
  });
  const gzip = createGzip();
  const outputFile = fs.createWriteStream(outputPath, {
    flags: "wx",
    mode: 0o600,
  });
  let spawnErrorCode = null;
  let gzipErrorCode = null;
  let outputWriteErrorCode = null;
  let outputPipelineErrorCode = null;
  let stderrCaptureErrorCode = null;

  gzip.once("error", (error) => {
    gzipErrorCode = getSafeStreamErrorCode(error, "GZIP_UNKNOWN");
  });
  outputFile.once("error", (error) => {
    outputWriteErrorCode = getSafeStreamErrorCode(error, "FILE_WRITE_UNKNOWN");
  });
  stderrFile.once("error", (error) => {
    stderrCaptureErrorCode = getSafeStreamErrorCode(
      error,
      "STDERR_WRITE_UNKNOWN",
    );
  });

  const processExit = new Promise((resolve) => {
    child.once("error", (error) => {
      spawnErrorCode = getSafeErrorCode(error, "PG_DUMP_SPAWN_FAILED");
    });
    child.once("close", (code, signal) => {
      resolve({
        code: Number.isInteger(code) ? code : null,
        signal: typeof signal === "string" ? signal : null,
      });
    });
  });
  const outputPipeline = pipeline(child.stdout, gzip, outputFile).catch(
    (error) => {
      if (!gzipErrorCode && error?.code?.startsWith("Z_")) {
        gzipErrorCode = getSafeStreamErrorCode(error, "GZIP_UNKNOWN");
      }
      if (!outputWriteErrorCode && error?.code?.startsWith("E")) {
        outputWriteErrorCode = getSafeStreamErrorCode(
          error,
          "FILE_WRITE_UNKNOWN",
        );
      }
      outputPipelineErrorCode = getSafeStreamErrorCode(
        error,
        "OUTPUT_PIPELINE_FAILED",
      );
    },
  );
  const stderrPipeline = pipeline(child.stderr, stderrFile).catch((error) => {
    stderrCaptureErrorCode = getSafeStreamErrorCode(
      error,
      "STDERR_WRITE_UNKNOWN",
    );
  });

  const processResult = await processExit;
  await Promise.all([outputPipeline, stderrPipeline]);

  return {
    pgDumpExitCode: processResult.code,
    pgDumpSignal: processResult.signal,
    spawnErrorCode,
    gzipErrorCode,
    outputWriteErrorCode,
    outputPipelineErrorCode,
    stderrCaptureErrorCode,
  };
}

function getSnapshotDatabaseConfig() {
  const directConfig = getDirectDatabaseConfig(
    {
      ...process.env,
      DATABASE_DIRECT_URL: config.databaseDirectUrl,
      DB_BACKUP_USER: config.dbUser,
      DB_BACKUP_PASSWORD: config.dbPassword,
    },
    "DB_BACKUP_USER",
    "DB_BACKUP_PASSWORD",
  );
  if (directConfig) {
    return directConfig;
  }

  return {
    host: config.dbHost,
    port: Number(config.dbPort),
    database: config.dbName,
    user: config.dbUser,
    password: config.dbPassword,
  };
}

/**
 * @param {string} outputPath
 * @param {string} [diagnosticStderrPath]
 * @returns {Promise<Array<object> | PgDumpDiagnosticResult>}
 */
async function createDatabaseSnapshot(outputPath, diagnosticStderrPath) {
  let client;
  let transactionOpen = false;
  let objectRows = [];
  let pgDumpResult;
  let failure;
  let stage = "database_connection";

  try {
    client = new Client(getSnapshotDatabaseConfig());
    await client.connect();
    stage = "database_target_check";
    if (config.expectedNeonBranchId) {
      const branchResult = await client.query(
        diagnosticStderrPath
          ? "SELECT current_setting('neon.branch_id', true) AS branch_id, current_database() AS database_name"
          : "SELECT current_setting('neon.branch_id', true) AS branch_id",
      );
      if (branchResult.rows?.[0]?.branch_id !== config.expectedNeonBranchId) {
        throw new BackupStageFailure(
          "database_target_check",
          "NEON_BRANCH_MISMATCH",
        );
      }
      if (
        diagnosticStderrPath &&
        branchResult.rows?.[0]?.database_name !== "neondb"
      ) {
        throw new BackupStageFailure(
          "database_target_check",
          "DATABASE_NAME_MISMATCH",
        );
      }
    }
    stage = "database_snapshot";
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    transactionOpen = true;
    stage = "snapshot_export";
    const snapshotResult = await client.query(
      "SELECT pg_export_snapshot() AS snapshot_id",
    );
    if (!diagnosticStderrPath) {
      stage = "snapshot_inventory";
      const objectResult = await client.query(
        `SELECT storage_key, sha256, size_bytes::text AS size_bytes
         FROM public.file_assets
         ORDER BY storage_key`,
      );
      objectRows = objectResult.rows;
    }
    stage = "pg_dump";
    if (diagnosticStderrPath) {
      pgDumpResult = await runPgDumpDiagnosticWithSnapshot(
        outputPath,
        diagnosticStderrPath,
        snapshotResult.rows[0].snapshot_id,
      );
    } else {
      await runPgDumpWithSnapshot(
        outputPath,
        snapshotResult.rows[0].snapshot_id,
      );
    }
    stage = "database_snapshot";
    await client.query("COMMIT");
    transactionOpen = false;
  } catch (error) {
    failure = asBackupStageFailure(stage, error, "DATABASE_SNAPSHOT_FAILED");
    if (client && transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        failure = addSafeFailureCode(
          failure,
          rollbackError,
          "DATABASE_ROLLBACK_FAILED",
        );
      }
    }
  }

  if (client) {
    try {
      await client.end();
    } catch (error) {
      failure = failure
          ? addSafeFailureCode(
              failure,
              error,
              "DATABASE_CONNECTION_CLOSE_FAILED",
            )
          : asBackupStageFailure(
              "database_connection",
              error,
              "DATABASE_CONNECTION_CLOSE_FAILED",
            );
    }
  }

  if (failure) {
    throw failure;
  }
  if (diagnosticStderrPath) {
    if (!pgDumpResult) {
      throw new BackupStageFailure("pg_dump", "PG_DUMP_DIAGNOSTIC_MISSING");
    }
    return pgDumpResult;
  }
  return objectRows;
}

/**
 * @param {{ outputPath: string, stderrPath: string, statusPath: string }} paths
 * @returns {Promise<PgDumpDiagnosticResult & { diagnosticFailed: boolean }>}
 */
async function createPgDumpDiagnostic({
  outputPath,
  stderrPath,
  statusPath,
}) {
  if (!config.databaseDirectUrl) {
    throw new BackupStageFailure(
      "backup_setup",
      "DIRECT_DATABASE_URL_REQUIRED",
    );
  }
  if (!config.expectedNeonBranchId) {
    throw new BackupStageFailure(
      "backup_setup",
      "EXPECTED_BRANCH_ID_REQUIRED",
    );
  }
  if (!config.dbPassword) {
    throw new BackupStageFailure(
      "backup_setup",
      "BACKUP_PASSWORD_REQUIRED",
    );
  }
  if (config.dbName !== "neondb") {
    throw new BackupStageFailure(
      "database_target_check",
      "DATABASE_NAME_MISMATCH",
    );
  }

  let directDatabaseName;
  try {
    directDatabaseName = decodeURIComponent(
      new URL(config.databaseDirectUrl).pathname.slice(1),
    );
  } catch {
    throw new BackupStageFailure(
      "database_target_check",
      "DATABASE_URL_INVALID",
    );
  }
  if (directDatabaseName !== "neondb") {
    throw new BackupStageFailure(
      "database_target_check",
      "DATABASE_NAME_MISMATCH",
    );
  }

  const diagnosticDirectory = path.dirname(outputPath);
  if (
    path.dirname(stderrPath) !== diagnosticDirectory ||
    path.dirname(statusPath) !== diagnosticDirectory
  ) {
    throw new BackupStageFailure(
      "backup_setup",
      "DIAGNOSTIC_PATH_MISMATCH",
    );
  }
  fs.mkdirSync(diagnosticDirectory, { recursive: true, mode: 0o700 });
  fs.chmodSync(diagnosticDirectory, 0o700);

  const result = await createDatabaseSnapshot(outputPath, stderrPath);
  if (Array.isArray(result)) {
    throw new BackupStageFailure("pg_dump", "PG_DUMP_DIAGNOSTIC_MISSING");
  }
  const diagnosticFailed =
    result.pgDumpExitCode !== 0 ||
    result.pgDumpSignal !== null ||
    result.spawnErrorCode !== null ||
    result.gzipErrorCode !== null ||
    result.outputWriteErrorCode !== null ||
    result.outputPipelineErrorCode !== null ||
    result.stderrCaptureErrorCode !== null;
  const status = { ...result, diagnosticFailed };
  fs.writeFileSync(statusPath, JSON.stringify(status), {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });
  console.log(
    `PG_DUMP_DIAGNOSTIC pg_dump_exit=${result.pgDumpExitCode === null ? "null" : result.pgDumpExitCode} pg_dump_signal=${result.pgDumpSignal || "none"} spawn_error=${result.spawnErrorCode || "none"} gzip_error=${result.gzipErrorCode || "none"} output_write_error=${result.outputWriteErrorCode || "none"} output_pipeline_error=${result.outputPipelineErrorCode || "none"} stderr_capture_error=${result.stderrCaptureErrorCode || "none"}`,
  );
  return status;
}

async function runTar(outputPath, objects) {
  return (async () => {
    let sourceDir = config.privateStorage.root;
    let temporaryDir;
    let emptyDirectory;
    const listPath = path.join(
      require("node:os").tmpdir(),
      `campusconnect-backup-${crypto.randomUUID()}.files`,
    );
    try {
      if (config.privateStorage.backend === "s3") {
        temporaryDir = await fs.promises.mkdtemp(
          path.join(require("node:os").tmpdir(), "campusconnect-s3-backup-"),
        );
        sourceDir = temporaryDir;
      }

      const objectManifest = [];
      for (const object of objects) {
        let key;
        try {
          key = validateStorageKey(object.storage_key);
        } catch (error) {
          throw asBackupStageFailure(
            "object_inventory",
            error,
            "INVALID_STORAGE_KEY",
          );
        }
        const target = path.join(sourceDir, ...key.split("/"));
        await fs.promises.mkdir(path.dirname(target), { recursive: true });

        if (config.privateStorage.backend === "s3") {
          try {
            await downloadPrivateObjectToFile(
              key,
              target,
              config.privateStorage,
            );
          } catch (error) {
            throw asBackupStageFailure(
              "s3_object_read",
              error,
              "S3_OBJECT_READ_FAILED",
            );
          }
        }

        let fileInfo;
        let sha256;
        let expectedSha256;
        let expectedSize;
        try {
          fileInfo = await fs.promises.stat(target);
          sha256 = await hashFile(target);
          expectedSha256 = String(object.sha256).trim().toLowerCase();
          expectedSize = Number(object.size_bytes);
        } catch (error) {
          throw asBackupStageFailure(
            "checksum_verification",
            error,
            "OBJECT_CHECKSUM_READ_FAILED",
          );
        }
        if (
          !/^[a-f0-9]{64}$/.test(expectedSha256) ||
          !Number.isSafeInteger(expectedSize) ||
          fileInfo.size !== expectedSize ||
          sha256 !== expectedSha256
        ) {
          throw new BackupStageFailure(
            "checksum_verification",
            "OBJECT_CHECKSUM_MISMATCH",
          );
        }
        objectManifest.push({
          storageKey: key,
          sizeBytes: fileInfo.size,
          sha256,
        });
      }

      let tarSourceDir = sourceDir;
      const tarArgs = ["-czf", outputPath, "-C"];
      if (objects.length === 0) {
        emptyDirectory = await fs.promises.mkdtemp(
          path.join(require("node:os").tmpdir(), "campusconnect-empty-backup-"),
        );
        tarSourceDir = emptyDirectory;
        await fs.promises.writeFile(listPath, ".", {
          encoding: "utf8",
          flag: "wx",
        });
      } else {
        await fs.promises.writeFile(
          listPath,
          `${objects
            .map((object) => validateStorageKey(object.storage_key))
            .join("\n")}\n`,
          { encoding: "utf8", flag: "wx" },
        );
      }
      tarArgs.push(tarSourceDir, "-T", listPath);
      await new Promise((resolve, reject) => {
        execFile(
          "tar",
          tarArgs,
          { windowsHide: true },
          (error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          },
        );
      });
      return objectManifest;
    } catch (error) {
      throw asBackupStageFailure(
        "uploads_archive",
        error,
        "UPLOAD_ARCHIVE_FAILED",
      );
    } finally {
      await fs.promises.rm(listPath, { force: true });
      if (temporaryDir) {
        await fs.promises.rm(temporaryDir, { recursive: true, force: true });
      }
      if (emptyDirectory) {
        await fs.promises.rm(emptyDirectory, { recursive: true, force: true });
      }
    }
  })();
}

function readCompleteBackupSets() {
  return fs
    .readdirSync(config.backupDir)
    .filter((name) => /^backup_.+\.manifest\.json$/.test(name))
    .flatMap((manifestName) => {
      const manifestPath = path.join(config.backupDir, manifestName);
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        const expectedDatabase = `${manifest.backupId}.sql.gz`;
        const expectedUploads = `${manifest.backupId}.uploads.tar.gz`;
        if (
          manifestName !== `${manifest.backupId}.manifest.json` ||
          manifest.database?.filename !== expectedDatabase ||
          manifest.uploads?.filename !== expectedUploads ||
          !fs.existsSync(path.join(config.backupDir, expectedDatabase)) ||
          !fs.existsSync(path.join(config.backupDir, expectedUploads))
        ) {
          return [];
        }

        const createdAt = Date.parse(manifest.createdAt);
        if (!Number.isFinite(createdAt)) {
          return [];
        }
        return [
          {
            backupId: manifest.backupId,
            createdAt,
            files: [expectedDatabase, expectedUploads, manifestName],
          },
        ];
      } catch {
        console.warn(
          "Backup warning stage=local_retention code=INCOMPLETE_MANIFEST_SKIPPED",
        );
        return [];
      }
    });
}

function cleanupOldBackups(now = Date.now()) {
  const cutoff = now - config.retentionDays * 24 * 60 * 60 * 1000;
  const expiredSets = readCompleteBackupSets().filter(
    (backup) => backup.createdAt < cutoff,
  );

  for (const backup of expiredSets) {
    for (const filename of backup.files) {
      fs.unlinkSync(path.join(config.backupDir, filename));
    }
    console.log(`Removed expired backup set ${backup.backupId}`);
  }

  return expiredSets.length;
}

async function createBackup({
  writePauseConfirmed = false,
  onlineSnapshot = false,
} = {}) {
  if (!writePauseConfirmed && !onlineSnapshot) {
    throw new BackupStageFailure(
      "backup_setup",
      "BACKUP_MODE_NOT_CONFIRMED",
    );
  }
  if (onlineSnapshot && !config.databaseDirectUrl) {
    throw new BackupStageFailure("backup_setup", "DIRECT_DATABASE_URL_REQUIRED");
  }
  if (config.databaseDirectUrl && !config.expectedNeonBranchId) {
    throw new BackupStageFailure("backup_setup", "EXPECTED_BRANCH_ID_REQUIRED");
  }

  try {
    fs.mkdirSync(config.backupDir, { recursive: true });
    assertConfig();
  } catch (error) {
    throw asBackupStageFailure(
      "backup_setup",
      error,
      "BACKUP_CONFIGURATION_FAILED",
    );
  }

  const backupId = `backup_${new Date().toISOString().replace(/[:.]/g, "-")}_${crypto.randomUUID()}`;
  const databaseFilename = `${backupId}.sql.gz`;
  const uploadsFilename = `${backupId}.uploads.tar.gz`;
  const manifestFilename = `${backupId}.manifest.json`;
  const databasePath = path.join(config.backupDir, databaseFilename);
  const uploadsPath = path.join(config.backupDir, uploadsFilename);
  const manifestPath = path.join(config.backupDir, manifestFilename);
  const partialPaths = [
    `${databasePath}.partial`,
    `${uploadsPath}.partial`,
    `${manifestPath}.partial`,
  ];
  let published = false;
  let stage = "database_snapshot";

  try {
    const objects = await createDatabaseSnapshot(partialPaths[0]);
    stage = "uploads_archive";
    const objectManifest = await runTar(partialPaths[1], objects);

    stage = "manifest_write";
    const manifest = {
      backupId,
      database: {
        filename: databaseFilename,
        sha256: await hashFile(partialPaths[0]),
      },
      uploads: {
        filename: uploadsFilename,
        sha256: await hashFile(partialPaths[1]),
      },
      objects: objectManifest,
      createdAt: new Date().toISOString(),
    };

    fs.writeFileSync(partialPaths[2], JSON.stringify(manifest, null, 2), {
      encoding: "utf8",
      flag: "wx",
    });
    fs.renameSync(partialPaths[0], databasePath);
    fs.renameSync(partialPaths[1], uploadsPath);
    fs.renameSync(partialPaths[2], manifestPath);
    published = true;

    stage = "local_retention";
    cleanupOldBackups();
    return manifest;
  } catch (error) {
    for (const partialPath of partialPaths) {
      fs.rmSync(partialPath, { force: true });
    }
    if (!published) {
      for (const finalPath of [databasePath, uploadsPath, manifestPath]) {
        fs.rmSync(finalPath, { force: true });
      }
    }
    throw asBackupStageFailure(stage, error, "BACKUP_OPERATION_FAILED");
  }
}

function listBackups() {
  const backups = readCompleteBackupSets().sort(
    (left, right) => right.createdAt - left.createdAt,
  );
  console.log(`Complete backup sets: ${backups.length}`);
  for (const backup of backups.slice(0, 5)) {
    console.log(`  - ${backup.backupId}`);
  }
}

module.exports = {
  createBackup,
  createPgDumpDiagnostic,
  cleanupOldBackups,
  listBackups,
};

if (require.main === module) {
  if (process.argv[2] === "--capture-diagnostic" && process.argv.length === 3) {
    const diagnosticDirectory =
      process.env.PG_DUMP_DIAGNOSTIC_DIR || "/diagnostic";
    createPgDumpDiagnostic({
      outputPath: path.join(diagnosticDirectory, "database.sql.gz"),
      stderrPath: path.join(diagnosticDirectory, "pg_dump.stderr"),
      statusPath: path.join(diagnosticDirectory, "status.json"),
    }).catch((error) => {
      const failure = asBackupStageFailure(
        "backup_setup",
        error,
        "PG_DUMP_DIAGNOSTIC_FAILED",
      );
      console.error(
        `PG_DUMP_DIAGNOSTIC failed stage=${failure.stage} code=${failure.safeCode}.`,
      );
      process.exitCode = 1;
    });
  } else {
    const onlineSnapshot = process.argv[3] === "--online-snapshot";
    const writePauseConfirmed =
      process.argv[3] === "--confirm-write-pause";
    if (
      process.argv[2] !== "--once" ||
      process.argv.length !== 4 ||
      (!onlineSnapshot && !writePauseConfirmed)
    ) {
      console.error(
        "Run with --once --online-snapshot or --once --confirm-write-pause after stopping app and cron services.",
      );
      process.exitCode = 1;
    } else {
      createBackup({ writePauseConfirmed, onlineSnapshot })
        .then((manifest) =>
          console.log(`Created backup set ${manifest.backupId}`),
        )
        .catch((error) => {
          const failure = asBackupStageFailure(
            "backup_setup",
            error,
            "BACKUP_FAILED",
          );
          console.error(`Backup failed ${failure.message}.`);
          process.exitCode = 1;
        });
    }
  }
}
