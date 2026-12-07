import { hash } from "argon2";
import { expect, test } from "@playwright/test";
import type { Pool } from "pg";
import {
  appBaseURL,
  createOwnerPool,
  createUserContext,
  createUsers,
  deleteUsers,
  phase08Enabled,
} from "./phase08-fixture";

test("real admins and moderators require their own action passwords", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool: Pool = createOwnerPool();
  const users = await createUsers(pool, [
    "admin",
    "moderator",
    "student",
    "admin",
    "admin",
  ]);
  const [admin, moderator, student, peerAdmin, revocationAdmin] = users;
  const loginPassword = "Disposable-Login-123!";
  const adminActionPassword = "Disposable-Admin-Action-456!";
  const moderatorActionPassword = "Disposable-Moderator-Action-789!";
  const peerActionPassword = "Disposable-Peer-Action-012!";
  const revocationActionPassword = "Disposable-Revocation-Action-345!";
  let adminContext: Awaited<ReturnType<typeof createUserContext>> | undefined;
  let moderatorContext:
    | Awaited<ReturnType<typeof createUserContext>>
    | undefined;
  let revocationAdminContext:
    | Awaited<ReturnType<typeof createUserContext>>
    | undefined;

  try {
    await pool.query(
      "UPDATE auth.users SET encrypted_password = $2 WHERE id = ANY($1::uuid[])",
      [
        [admin.id, peerAdmin.id, revocationAdmin.id],
        await hash(loginPassword),
      ],
    );
    await pool.query(
      `INSERT INTO auth.staff_action_credentials (user_id, password_hash)
       VALUES ($1, $2), ($3, $4), ($5, $6), ($7, $8)`,
      [
        admin.id,
        await hash(adminActionPassword),
        moderator.id,
        await hash(moderatorActionPassword),
        peerAdmin.id,
        await hash(peerActionPassword),
        revocationAdmin.id,
        await hash(revocationActionPassword),
      ],
    );
    const feedbackResult = await pool.query<{ id: string }>(
      `INSERT INTO public.feedback (user_id, type, subject, description)
       VALUES ($1, 'feature', 'Staff action password E2E', 'Disposable fixture')
       RETURNING id`,
      [student.id],
    );

    adminContext = await createUserContext(browser, admin);
    moderatorContext = await createUserContext(browser, moderator);
    revocationAdminContext = await createUserContext(browser, revocationAdmin);
    const adminCsrf = (await adminContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const moderatorCsrf = (await moderatorContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const revocationAdminCsrf = (await revocationAdminContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    if (!adminCsrf || !moderatorCsrf || !revocationAdminCsrf) {
      throw new Error("Disposable staff fixtures require CSRF cookies.");
    }

    const changeStudentRole = (actionPassword?: string) =>
      adminContext!.request.put(
        `${appBaseURL}/api/admin/users/${student.id}`,
        {
          headers: { "x-csrf-token": adminCsrf },
          data: {
            role: "moderator",
            reason: "Testing separate staff action credentials",
            ...(actionPassword ? { actionPassword } : {}),
          },
        },
      );

    expect((await changeStudentRole()).status()).toBe(400);
    expect((await changeStudentRole("incorrect-action-password")).status()).toBe(
      403,
    );
    expect((await changeStudentRole(moderatorActionPassword)).status()).toBe(
      403,
    );
    expect((await changeStudentRole(loginPassword)).status()).toBe(403);
    expect(
      (
        await pool.query("SELECT role FROM public.profiles WHERE id = $1", [
          student.id,
        ])
      ).rows[0].role,
    ).toBe("student");

    expect((await changeStudentRole(adminActionPassword)).status()).toBe(200);
    expect(
      (
        await pool.query("SELECT role FROM public.profiles WHERE id = $1", [
          student.id,
        ])
      ).rows[0].role,
    ).toBe("moderator");

    const changePeerAdminRole = (role: "admin" | "moderator") =>
      revocationAdminContext!.request.put(
        `${appBaseURL}/api/admin/users/${peerAdmin.id}`,
        {
          headers: { "x-csrf-token": revocationAdminCsrf },
          data: {
            role,
            reason: "Testing credential revocation on role change",
            actionPassword: revocationActionPassword,
          },
        },
      );

    const demotion = await changePeerAdminRole("moderator");
    expect(demotion.status(), await demotion.text()).toBe(200);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM auth.staff_action_credentials WHERE user_id = $1",
          [peerAdmin.id],
        )
      ).rows,
    ).toHaveLength(0);
    expect((await changePeerAdminRole("admin")).status()).toBe(200);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM auth.staff_action_credentials WHERE user_id = $1",
          [peerAdmin.id],
        )
      ).rows,
    ).toHaveLength(0);

    const resolution = await moderatorContext.request.put(
      `${appBaseURL}/api/admin/feedback/${feedbackResult.rows[0].id}`,
      {
        headers: { "x-csrf-token": moderatorCsrf },
        data: { status: "resolved", actionPassword: moderatorActionPassword },
      },
    );
    expect(resolution.status()).toBe(200);
    expect(
      (
        await pool.query("SELECT status FROM public.feedback WHERE id = $1", [
          feedbackResult.rows[0].id,
        ])
      ).rows[0].status,
    ).toBe("resolved");
  } finally {
    await adminContext?.close();
    await moderatorContext?.close();
    await revocationAdminContext?.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});
