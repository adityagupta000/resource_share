/** @jest-environment node */

import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getJwtSecret } from "@/lib/auth/jwt-secret";

const generatorPath = path.resolve("scripts/generate-secrets.js");

describe("local environment secret generation", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), "campusconnect-env-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("writes distinct role passwords and a JWT secret accepted by app policy", () => {
    const envFile = path.join(directory, ".env");
    const output = execFileSync(
      process.execPath,
      [generatorPath, "--output-file", envFile],
      { encoding: "utf8" },
    );
    const values = Object.fromEntries(
      readFileSync(envFile, "utf8")
        .split(/\r?\n/)
        .filter((line) => /^[A-Z0-9_]+=/.test(line))
        .map((line) => {
          const separator = line.indexOf("=");
          return [line.slice(0, separator), line.slice(separator + 1)];
        }),
    );
    const rolePasswords = [
      values.DB_PASSWORD,
      values.DB_APP_PASSWORD,
      values.DB_ADMIN_ACTIONS_PASSWORD,
      values.DB_CRON_PASSWORD,
      values.DB_BACKUP_PASSWORD,
    ];

    expect(output).not.toContain("JWT_SECRET=");
    expect(rolePasswords.every((password) => /^[a-f0-9]{64}$/.test(password))).toBe(
      true,
    );
    expect(new Set(rolePasswords).size).toBe(rolePasswords.length);
    expect(values.JWT_SECRET).toMatch(/^[a-f0-9]{64}$/);
    expect(new Set(values.JWT_SECRET).size).toBeGreaterThanOrEqual(16);
    expect(values.EMAIL_CONFIRMATION_REQUIRED).toBe("true");
    expect(values.SMTP_HOST).toBe("mailpit");

    const originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = values.JWT_SECRET;
    try {
      expect(getJwtSecret()).toBeInstanceOf(Uint8Array);
    } finally {
      if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = originalJwtSecret;
      }
    }
  });

  it("refuses to overwrite an existing environment file", () => {
    const envFile = path.join(directory, ".env");
    writeFileSync(envFile, "KEEP_EXISTING=1\n", { encoding: "utf8" });

    const result = spawnSync(
      process.execPath,
      [generatorPath, "--output-file", envFile],
      { encoding: "utf8" },
    );

    expect(result.status).toBe(1);
    expect(readFileSync(envFile, "utf8")).toBe("KEEP_EXISTING=1\n");
    expect(result.stderr).not.toContain("KEEP_EXISTING=1");
    expect(result.stderr).toContain('"code":"OUTPUT_FILE_EXISTS"');
    expect(result.stderr).not.toContain(envFile);
  });
});
