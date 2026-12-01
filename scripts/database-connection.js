"use strict";

function getDirectDatabaseUrl(env = process.env) {
  const connectionString = env.DATABASE_DIRECT_URL;
  if (!connectionString) {
    return null;
  }

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_DIRECT_URL must be a valid PostgreSQL connection URL.");
  }

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.hostname.includes("-pooler.") ||
    url.username ||
    url.password ||
    url.searchParams.get("sslmode") !== "verify-full"
  ) {
    throw new Error(
      "DATABASE_DIRECT_URL must be a credential-free direct PostgreSQL endpoint with sslmode=verify-full.",
    );
  }

  const channelBinding = url.searchParams.get("channel_binding");
  if (
    channelBinding !== null &&
    !["disable", "prefer", "require"].includes(channelBinding)
  ) {
    throw new Error(
      "DATABASE_DIRECT_URL channel_binding must be disable, prefer, or require.",
    );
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

module.exports = { getDirectDatabaseUrl, getDirectDatabaseConfig };
