#!/usr/bin/env node

const { closeSync, openSync, writeFileSync } = require("node:fs");
const { randomBytes } = require("node:crypto");
const path = require("node:path");

function getEnvFile(args) {
  if (args.length === 0) {
    return path.resolve(".env");
  }

  if (args.length !== 2 || args[0] !== "--output-file" || !args[1]) {
    throw new Error(
      "Usage: node scripts/generate-secrets.js [--output-file PATH]",
    );
  }

  return path.resolve(args[1]);
}

function generateEnvironment() {
  const secret = () => randomBytes(32).toString("hex");
  const jwtSecret = () => {
    let value;
    do {
      value = secret();
    } while (new Set(value).size < 16);
    return value;
  };

  return [
    "# Generated locally by scripts/generate-secrets.js. Keep this file private.",
    "APP_URL=http://localhost:3000",
    "APP_PORT=3000",
    "MAILPIT_UI_PORT=8025",
    "DB_NAME=campusconnect_demo",
    "DB_USER=campusconnect",
    `DB_PASSWORD=${secret()}`,
    `DB_APP_PASSWORD=${secret()}`,
    `DB_ADMIN_ACTIONS_PASSWORD=${secret()}`,
    `DB_CRON_PASSWORD=${secret()}`,
    `DB_BACKUP_PASSWORD=${secret()}`,
    `DB_ADMIN_ACTIONS_PASSWORD=${secret()}`,
    "DB_SSL=false",
    `JWT_SECRET=${jwtSecret()}`,
    "JWT_EXPIRY=30d",
    "SESSION_COOKIE_SECURE=false",
    "SESSION_COOKIE_SAMESITE=lax",
    "EMAIL_CONFIRMATION_REQUIRED=true",
    "ADMIN_EMAIL=",
    "ADMIN_PASSWORD=",
    "ADMIN_NAME=CampusConnect Administrator",
    "SMTP_HOST=mailpit",
    "SMTP_PORT=1025",
    "SMTP_REQUIRE_TLS=false",
    "SMTP_USER=",
    "SMTP_PASS=",
    "SMTP_FROM=CampusConnect Demo <demo@example.test>",
    "UPLOAD_STORAGE_DIR=/app/data/uploads",
    "",
  ].join("\n");
}

function main() {
  const envFile = getEnvFile(process.argv.slice(2));
  let descriptor;

  try {
    descriptor = openSync(envFile, "wx", 0o600);
    writeFileSync(descriptor, generateEnvironment(), { encoding: "utf8" });
  } catch (error) {
    if (error && error.code === "EEXIST") {
      throw Object.assign(
        new Error("Refusing to overwrite an existing environment file."),
        { code: "OUTPUT_FILE_EXISTS" },
      );
    }
    throw error;
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor);
    }
  }

  console.log(`Created ${envFile}. Secret values were not printed.`);
}

try {
  main();
} catch (error) {
  const code = error && error.code === "OUTPUT_FILE_EXISTS"
    ? "OUTPUT_FILE_EXISTS"
    : "SECRET_FILE_WRITE_FAILED";
  console.error(JSON.stringify({
    event: "secret_generation_failed",
    operation: "create_environment_file",
    code,
  }));
  if (code === "OUTPUT_FILE_EXISTS") {
    console.error("Choose another output file; the existing file was preserved.");
  }
  process.exitCode = 1;
}
