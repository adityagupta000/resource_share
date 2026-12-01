import { spawnSync } from "node:child_process";
import path from "node:path";

const scriptPath = path.resolve(
  __dirname,
  "../../scripts/backup-service.js",
);

describe("diagnostic CLI startup validation", () => {
  const validUrl =
    "postgresql://ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full";

  it.each([
    ["missing URL", undefined, "DIRECT_DATABASE_URL_MISSING"],
    ["malformed URL", "not-a-url", "DIRECT_DATABASE_URL_MALFORMED"],
    [
      "pooled endpoint",
      "postgresql://ep-example-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full",
      "DIRECT_DATABASE_URL_POOLED_ENDPOINT",
    ],
    [
      "embedded credentials",
      `postgresql://${"synthetic-user"}:${"synthetic-password"}@ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=verify-full`,
      "DIRECT_DATABASE_URL_EMBEDDED_CREDENTIALS",
    ],
    [
      "wrong database",
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/otherdb?sslmode=verify-full",
      "DIRECT_DATABASE_URL_DATABASE_MISMATCH",
    ],
    [
      "wrong SSL mode",
      "postgresql://ep-example.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      "DIRECT_DATABASE_URL_SSL_MODE_INVALID",
    ],
    [
      "invalid channel binding",
      `${validUrl}&channel_binding=require=`,
      "DIRECT_DATABASE_URL_CHANNEL_BINDING_INVALID",
    ],
  ])("reports only a safe code for %s", (_case, databaseUrl, code) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DB_NAME: "neondb",
      DB_BACKUP_PASSWORD: "synthetic-backup-password",
      EXPECTED_NEON_BRANCH_ID: "br-synthetic",
      UPLOAD_STORAGE_BACKEND: "local",
      UPLOAD_STORAGE_DIR: "/tmp/diagnostic-startup-test",
    };
    if (databaseUrl === undefined) {
      delete env.DATABASE_DIRECT_URL;
    } else {
      env.DATABASE_DIRECT_URL = databaseUrl;
    }

    const result = spawnSync(
      process.execPath,
      [scriptPath, "--capture-diagnostic"],
      { env, encoding: "utf8" },
    );
    const output = `${result.stdout}${result.stderr}`;

    expect(result.status).toBe(1);
    expect(output).toContain(
      `PG_DUMP_DIAGNOSTIC failed stage=backup_setup code=${code}.`,
    );
    if (databaseUrl) {
      expect(output).not.toContain(databaseUrl);
    }
    expect(output).not.toContain("synthetic-backup-password");
  });
});
