/** @jest-environment node */

import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  AccountSuspendedError,
  createUserSession,
  getUserFromToken,
} from "@/lib/auth/self-hosted";
import { closePool, getDatabaseConfig } from "@/lib/database/client";
import { assertRequiredPostgresIntegration } from "./required-postgres-env";

assertRequiredPostgresIntegration("PHASE03_ROLE_INTEGRATION_DB", [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "DB_APP_USER",
  "DB_APP_PASSWORD",
  "DB_ADMIN_ACTIONS_PASSWORD",
]);
const enabled = process.env.PHASE03_ROLE_INTEGRATION_DB === "true";
const describeDatabase = enabled ? describe : describe.skip;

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

describeDatabase("administrator account actions on PostgreSQL", () => {
  const appPool = createRolePool(
    process.env.DB_APP_USER || "campusconnect_app_login",
    process.env.DB_APP_PASSWORD || "",
  );
  const actionPool = createRolePool(
    "campusconnect_admin_actions_login",
    process.env.DB_ADMIN_ACTIONS_PASSWORD || "",
  );
  const ownerPool = createRolePool(
    process.env.DB_USER || "campusconnect",
    process.env.DB_PASSWORD || "",
  );
  const adminId = randomUUID();
  const targetId = randomUUID();
  const secondAdminId = randomUUID();
  const emails = [
    `admin-${adminId}@example.test`,
    `target-${targetId}@example.test`,
    `admin-${secondAdminId}@example.test`,
  ];
  const originalJwtSecret = process.env.JWT_SECRET;
  const jwtSecret =
    "ci-only-admin-account-actions-secret-value-long-enough-for-hs256";

  async function insertUser(id: string, email: string, role: string) {
    await ownerPool.query(
      `INSERT INTO auth.users (
         id, email, encrypted_password, email_confirmed_at, raw_user_meta_data
       )
       VALUES ($1, $2, '$argon2id$integration-test', NOW(), $3::jsonb)`,
      [id, email, JSON.stringify({ name: "Synthetic account" })],
    );
    if (role !== "student") {
      await ownerPool.query(
        "UPDATE public.profiles SET role = $2 WHERE id = $1",
        [id, role],
      );
    }
  }

  async function runAction(
    actorId: string,
    targetUserId: string,
    action: "change_role" | "suspend" | "restore",
    role: string | null,
    reason: string,
  ) {
    const result = await actionPool.query(
      `SELECT result_code, account_role, is_suspended
       FROM auth.admin_manage_user($1, $2, $3, $4, $5)`,
      [actorId, targetUserId, action, role, reason],
    );
    return result.rows[0];
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = jwtSecret;
    await insertUser(adminId, emails[0], "admin");
    await insertUser(targetId, emails[1], "student");
    await insertUser(secondAdminId, emails[2], "admin");
  });

  afterAll(async () => {
    await ownerPool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
      [adminId, targetId, secondAdminId],
    ]);
    await Promise.all([appPool.end(), actionPool.end(), ownerPool.end()]);
    await closePool();
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it("keeps the existing app role usable but unable to run privileged actions", async () => {
    const profile = await appPool.query(
      "SELECT id, name, role FROM public.profiles WHERE id = $1",
      [targetId],
    );
    expect(profile.rows).toHaveLength(1);

    await expect(
      appPool.query("UPDATE public.profiles SET name = $2 WHERE id = $1", [
        targetId,
        "Existing application update",
      ]),
    ).resolves.toMatchObject({ rowCount: 1 });

    const privileges = await appPool.query(
      `SELECT has_function_privilege(
                current_user,
                'auth.admin_manage_user(uuid,uuid,text,text,text)',
                'EXECUTE'
              ) AS can_execute,
              has_table_privilege(current_user, 'auth.account_access', 'UPDATE') AS can_update_access`,
    );
    expect(privileges.rows[0]).toEqual({
      can_execute: false,
      can_update_access: false,
    });

    await expect(
      appPool.query(
        "SELECT * FROM auth.admin_manage_user($1,$2,'suspend',NULL,'not allowed')",
        [adminId, targetId],
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      appPool.query(
        "UPDATE auth.account_access SET suspended_at = NOW() WHERE user_id = $1",
        [targetId],
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("changes roles, revokes sessions on suspension, blocks session use, and restores without reviving sessions", async () => {
    const roleChange = await runAction(
      adminId,
      targetId,
      "change_role",
      "moderator",
      "Assigning moderation duties",
    );
    expect(roleChange).toMatchObject({
      result_code: "updated",
      account_role: "moderator",
      is_suspended: false,
    });

    const session = await createUserSession(targetId, emails[1]);
    await expect(getUserFromToken(session.token)).resolves.toMatchObject({
      id: targetId,
    });

    const suspension = await runAction(
      adminId,
      targetId,
      "suspend",
      null,
      "Temporary access review",
    );
    expect(suspension).toMatchObject({
      result_code: "updated",
      account_role: "moderator",
      is_suspended: true,
    });
    await expect(getUserFromToken(session.token)).resolves.toBeNull();
    await expect(createUserSession(targetId, emails[1])).rejects.toBeInstanceOf(
      AccountSuspendedError,
    );

    const sessionCount = await ownerPool.query(
      "SELECT count(*)::integer AS count FROM auth.sessions WHERE user_id = $1",
      [targetId],
    );
    expect(sessionCount.rows[0].count).toBe(0);

    const restoration = await runAction(
      adminId,
      targetId,
      "restore",
      null,
      "Access review completed",
    );
    expect(restoration).toMatchObject({
      result_code: "updated",
      account_role: "moderator",
      is_suspended: false,
    });
    const noRevivedSessions = await ownerPool.query(
      "SELECT count(*)::integer AS count FROM auth.sessions WHERE user_id = $1",
      [targetId],
    );
    expect(noRevivedSessions.rows[0].count).toBe(0);

    await expect(createUserSession(targetId, emails[1])).resolves.toMatchObject({
      session: expect.objectContaining({ user_id: targetId }),
    });
    const auditRows = await ownerPool.query(
      `SELECT count(*)::integer AS count
       FROM public.security_audit_log
       WHERE user_id = $1
         AND metadata->>'targetUserId' = $2
         AND metadata->>'action' IN ('change_role', 'suspend', 'restore')`,
      [adminId, targetId],
    );
    expect(auditRows.rows[0].count).toBe(3);
  });

  it("serializes concurrent admin changes so only one admin can demote the other", async () => {
    const results = await Promise.all([
      runAction(
        adminId,
        secondAdminId,
        "change_role",
        "moderator",
        "Concurrent role test",
      ),
      runAction(
        secondAdminId,
        adminId,
        "change_role",
        "moderator",
        "Concurrent role test",
      ),
    ]);

    expect(results.map((result) => result.result_code).sort()).toEqual([
      "forbidden",
      "updated",
    ]);
    const admins = await ownerPool.query(
      "SELECT count(*)::integer AS count FROM public.profiles WHERE role = 'admin'",
    );
    expect(admins.rows[0].count).toBeGreaterThanOrEqual(1);
  });
});
