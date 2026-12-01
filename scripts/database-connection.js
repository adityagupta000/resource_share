"use strict";

const DIRECT_DATABASE_URL_ERRORS = Object.freeze({
  malformed: "DIRECT_DATABASE_URL_MALFORMED",
  pooled: "DIRECT_DATABASE_URL_POOLED_ENDPOINT",
  credentials: "DIRECT_DATABASE_URL_EMBEDDED_CREDENTIALS",
  database: "DIRECT_DATABASE_URL_DATABASE_MISMATCH",
  ssl: "DIRECT_DATABASE_URL_SSL_MODE_INVALID",
  channelBinding: "DIRECT_DATABASE_URL_CHANNEL_BINDING_INVALID",
});

class DirectDatabaseUrlError extends Error {
  constructor(code) {
    const messages = {
      DIRECT_DATABASE_URL_MALFORMED:
        "DATABASE_DIRECT_URL must be a valid PostgreSQL connection URL.",
      DIRECT_DATABASE_URL_POOLED_ENDPOINT:
        "DATABASE_DIRECT_URL must use a direct PostgreSQL endpoint.",
      DIRECT_DATABASE_URL_EMBEDDED_CREDENTIALS:
        "DATABASE_DIRECT_URL must not contain credentials.",
      DIRECT_DATABASE_URL_DATABASE_MISMATCH:
        "DATABASE_DIRECT_URL and DB_NAME must select neondb.",
      DIRECT_DATABASE_URL_SSL_MODE_INVALID:
        "DATABASE_DIRECT_URL must use sslmode=verify-full.",
      DIRECT_DATABASE_URL_CHANNEL_BINDING_INVALID:
        "DATABASE_DIRECT_URL channel_binding must be disable, prefer, or require.",
    };
    super(messages[code] || code);
    this.name = "DirectDatabaseUrlError";
    this.code = code;
  }
}

function getDirectDatabaseUrl(env = process.env) {
  const connectionString = env.DATABASE_DIRECT_URL;
  if (!connectionString) {
    return null;
  }

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.malformed);
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.malformed);
  }
  if (url.hostname.includes("-pooler.")) {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.pooled);
  }
  if (url.username || url.password) {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.credentials);
  }
  if (url.searchParams.get("sslmode") !== "verify-full") {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.ssl);
  }

  const channelBinding = url.searchParams.get("channel_binding");
  if (
    channelBinding !== null &&
    !["disable", "prefer", "require"].includes(channelBinding)
  ) {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.channelBinding);
  }

  return connectionString;
}

function validateDiagnosticDatabaseUrl(env = process.env) {
  const connectionString = getDirectDatabaseUrl(env);
  if (!connectionString) {
    throw new DirectDatabaseUrlError("DIRECT_DATABASE_URL_MISSING");
  }

  let databaseName;
  try {
    databaseName = decodeURIComponent(new URL(connectionString).pathname.slice(1));
  } catch {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.malformed);
  }
  if (databaseName !== "neondb" || env.DB_NAME !== "neondb") {
    throw new DirectDatabaseUrlError(DIRECT_DATABASE_URL_ERRORS.database);
  }

  return connectionString;
}

function getDirectDatabaseConfig(env, userVariable, passwordVariable) {
  const databaseUrl = getDirectDatabaseUrl(env);
  if (!databaseUrl) {
    return null;
  }

  const url = new URL(databaseUrl);
  const user = env[userVariable];
  const password = env[passwordVariable];
  if (!user || !password) {
    throw new Error(`${userVariable} and ${passwordVariable} are required for direct database access.`);
  }

  const channelBinding = url.searchParams.get("channel_binding");
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    database: decodeURIComponent(url.pathname.slice(1)),
    user,
    password,
    ssl: { rejectUnauthorized: true },
    ...(channelBinding ? { channelBinding } : {}),
    ...(channelBinding && channelBinding !== "disable"
      ? { enableChannelBinding: true }
      : {}),
  };
}

module.exports = {
  getDirectDatabaseUrl,
  getDirectDatabaseConfig,
  validateDiagnosticDatabaseUrl,
};
