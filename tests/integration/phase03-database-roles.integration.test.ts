/** @jest-environment node */

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { signUp } from "@/lib/auth/self-hosted";
import { getDatabaseConfig } from "@/lib/database/client";
import { assertRequiredPostgresIntegration } from "./required-postgres-env";

assertRequiredPostgresIntegration("PHASE03_ROLE_INTEGRATION_DB", [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "DB_APP_USER",
  "DB_APP_PASSWORD",
  "DB_CRON_USER",
  "DB_CRON_PASSWORD",
  "DB_BACKUP_USER",
  "DB_BACKUP_PASSWORD",
]);
const rolesEnabled = process.env.PHASE03_ROLE_INTEGRATION_DB === "true";
const tlsEnabled = process.env.PHASE03_TLS_INTEGRATION_DB === "true";
const describeRoles = rolesEnabled ? describe : describe.skip;
const describeTLS = tlsEnabled ? describe : describe.skip;

function createRolePool(user: string, password: string): Pool {
  const config = getDatabaseConfig({
    DB_HOST: process.env.DB_HOST,
    DB_PORT: process.env.DB_PORT,
    DB_NAME: process.env.DB_NAME,
    DB_SSL: process.env.DB_SSL,
    DB_SSL_CA_FILE: process.env.DB_SSL_CA_FILE,
  });

  return new Pool({ ...config, user, password });
}

describeRoles("Phase 03 PostgreSQL runtime role boundaries", () => {
  const appPool = createRolePool(
    process.env.DB_APP_USER || "campusconnect_app_login",
    process.env.DB_APP_PASSWORD || "",
  );
  const cronPool = createRolePool(
    process.env.DB_CRON_USER || "campusconnect_cron_login",
    process.env.DB_CRON_PASSWORD || "",
  );
  const backupPool = createRolePool(
    process.env.DB_BACKUP_USER || "campusconnect_backup_login",
    process.env.DB_BACKUP_PASSWORD || "",
  );

  afterAll(async () => {
    await Promise.all([appPool.end(), cronPool.end(), backupPool.end()]);
  });

  it("uses non-superuser roles without database or RLS bypass privileges", async () => {
    for (const pool of [appPool, cronPool, backupPool]) {
      const { rows } = await pool.query(
        `SELECT r.rolsuper, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole
         FROM pg_roles r WHERE r.rolname = current_user`,
      );

      expect(rows).toEqual([
        {
          rolsuper: false,
          rolbypassrls: false,
          rolcreatedb: false,
          rolcreaterole: false,
        },
      ]);
    }
  });

  it("keeps app profile role mutation and role creation unavailable", async () => {
    await expect(appPool.query("SELECT count(*) FROM public.profiles"))
      .resolves.toMatchObject({
        rows: [expect.objectContaining({ count: expect.any(String) })],
      });

    const privileges = await appPool.query(
      `SELECT has_table_privilege(current_user, 'public.profiles', 'INSERT') AS can_insert_profile,
              has_column_privilege(current_user, 'public.profiles', 'role', 'UPDATE') AS can_change_role`,
    );

    expect(privileges.rows[0]).toEqual({
      can_insert_profile: false,
      can_change_role: false,
    });
    await expect(
      appPool.query("UPDATE public.profiles SET role = 'admin' WHERE false"),
    ).rejects.toThrow(/permission denied/);
    await expect(appPool.query("CREATE ROLE phase03_forbidden_role"))
      .rejects.toThrow(/permission denied/);
  });

  it("creates a profile through the auth trigger without app profile INSERT privilege", async () => {
    const email = `phase03-role-${randomUUID()}@example.test`;
    const ownerPool = new Pool({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || "5432"),
      database: process.env.DB_NAME,
      user: process.env.DB_USER || "campusconnect_owner",
      password: process.env.DB_PASSWORD,
    });

    try {
      const { user } = await signUp(email, "Disposable-Phase03-Pass!123", {
        name: "Disposable Phase 03 User",
      });
      const { rows } = await appPool.query(
        "SELECT name, role FROM public.profiles WHERE id = $1",
        [user.id],
      );

      expect(rows).toEqual([
        { name: "Disposable Phase 03 User", role: "student" },
      ]);
    } finally {
      await ownerPool.query("DELETE FROM auth.users WHERE email = $1", [email]);
      await ownerPool.end();
    }
  });

  it("rolls back signup when a duplicate roll number conflicts", async () => {
    const rollNumber = `phase04-${randomUUID()}`;
    const firstEmail = `phase04-first-${randomUUID()}@example.test`;
    const duplicateEmail = `phase04-second-${randomUUID()}@example.test`;
    const ownerPool = new Pool({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || "5432"),
      database: process.env.DB_NAME,
      user: process.env.DB_USER || "campusconnect_owner",
      password: process.env.DB_PASSWORD,
    });

    try {
      await signUp(firstEmail, "Disposable-Phase04-Pass!123", {
        name: "First Phase 04 User",
        roll_number: rollNumber,
      });
      await expect(
        signUp(duplicateEmail, "Disposable-Phase04-Pass!123", {
          name: "Duplicate Phase 04 User",
          roll_number: rollNumber,
        }),
      ).rejects.toThrow(/roll number/i);

      const { rows } = await ownerPool.query(
        `SELECT count(*)::integer AS count
         FROM auth.users
         WHERE email IN ($1, $2)`,
        [firstEmail, duplicateEmail],
      );
      expect(rows[0].count).toBe(1);
    } finally {
      await ownerPool.query(
        "DELETE FROM auth.users WHERE email IN ($1, $2)",
        [firstEmail, duplicateEmail],
      );
      await ownerPool.end();
    }
  });

  it("limits cron writes and keeps backup access read-only", async () => {
    const cronPrivileges = await cronPool.query(
      `SELECT has_table_privilege(current_user, 'public.file_assets', 'UPDATE') AS can_update_assets,
              has_table_privilege(current_user, 'public.resources', 'UPDATE') AS can_update_resources,
              has_table_privilege(current_user, 'public.profiles', 'SELECT') AS can_read_profiles`,
    );
    expect(cronPrivileges.rows[0]).toEqual({
      can_update_assets: true,
      can_update_resources: false,
      can_read_profiles: false,
    });
    await expect(
      cronPool.query("SELECT public.cleanup_expired_items()"),
    ).resolves.toMatchObject({ rows: [{ cleanup_expired_items: expect.anything() }] });

    await expect(backupPool.query("SELECT count(*) FROM public.profiles"))
      .resolves.toMatchObject({
        rows: [expect.objectContaining({ count: expect.any(String) })],
      });
    await expect(
      backupPool.query("UPDATE public.profiles SET name = 'not allowed' WHERE false"),
    ).rejects.toThrow(/permission denied/);
  });
});

describeTLS("Phase 03 verified PostgreSQL TLS", () => {
  const appUser = process.env.DB_APP_USER || "campusconnect_app_login";
  const appPassword = process.env.DB_APP_PASSWORD || "";
  const caFile = process.env.PHASE03_TEST_DB_CA_FILE;
  const invalidCaFile = process.env.PHASE03_TEST_DB_INVALID_CA_FILE;

  function createTlsPool(host: string, ca: string): Pool {
    const config = getDatabaseConfig({
      DB_HOST: host,
      DB_PORT: process.env.DB_PORT,
      DB_NAME: process.env.DB_NAME,
      DB_SSL: "true",
      DB_SSL_CA: ca,
    });
    return new Pool({ ...config, user: appUser, password: appPassword });
  }

  it("accepts a trusted CA and rejects an untrusted CA or unverifiable IP host", async () => {
    if (!caFile || !invalidCaFile) {
      throw new Error(
        "Set both Phase 03 test CA file paths for the disposable TLS database.",
      );
    }

    const trustedCa = readFileSync(caFile, "utf8");
    const invalidCa = readFileSync(invalidCaFile, "utf8");
    const trustedPool = createTlsPool("localhost", trustedCa);
    const invalidCaPool = createTlsPool("localhost", invalidCa);

    try {
      await expect(trustedPool.query("SELECT 1")).resolves.toMatchObject({
        rows: [{ "?column?": 1 }],
      });
      await expect(invalidCaPool.query("SELECT 1")).rejects.toThrow();
    } finally {
      await Promise.all([
        trustedPool.end(),
        invalidCaPool.end(),
      ]);
    }

    expect(() => createTlsPool("127.0.0.1", trustedCa)).toThrow(
      "DB_HOST must be a DNS hostname when DB_SSL=true so the server certificate name can be verified",
    );
  });
});
