import { hash, verify } from "argon2";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { APIResponse } from "@playwright/test";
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
  let peerAdminContext:
    | Awaited<ReturnType<typeof createUserContext>>
    | undefined;
  let studentContext:
    | Awaited<ReturnType<typeof createUserContext>>
    | undefined;

  try {
    const loginPasswordHash = await hash(loginPassword);
    for (const staffId of [
      admin.id,
      moderator.id,
      peerAdmin.id,
      revocationAdmin.id,
      student.id,
    ]) {
      await pool.query(
        "UPDATE auth.users SET encrypted_password = $2 WHERE id = $1",
        [staffId, loginPasswordHash],
      );
    }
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
    peerAdminContext = await createUserContext(browser, peerAdmin);
    studentContext = await createUserContext(browser, student);
    const adminCsrf = (await adminContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const moderatorCsrf = (await moderatorContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const revocationAdminCsrf = (await revocationAdminContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const peerAdminCsrf = (await peerAdminContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const studentCsrf = (await studentContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    if (
      !adminCsrf ||
      !moderatorCsrf ||
      !revocationAdminCsrf ||
      !peerAdminCsrf ||
      !studentCsrf
    ) {
      throw new Error("Disposable staff fixtures require CSRF cookies.");
    }

    const studentPasswordChange = await studentContext.request.post(
      `${appBaseURL}/api/auth/change-password`,
      {
        headers: { "x-csrf-token": studentCsrf },
        data: {
          current_password: loginPassword,
          new_password: "Disposable-Student-New-456!",
        },
      },
    );
    expect(studentPasswordChange.status()).toBe(200);
    const studentCredentials = await pool.query<{
      encrypted_password: string;
      has_action_password: boolean;
      session_count: number;
    }>(
      `SELECT u.encrypted_password,
              EXISTS (SELECT 1 FROM auth.staff_action_credentials c WHERE c.user_id = u.id) AS has_action_password,
              (SELECT count(*)::integer FROM auth.sessions s WHERE s.user_id = u.id) AS session_count
       FROM auth.users u
       WHERE u.id = $1`,
      [student.id],
    );
    expect(studentCredentials.rows[0].has_action_password).toBe(false);
    expect(studentCredentials.rows[0].session_count).toBe(0);
    expect(
      await verify(
        studentCredentials.rows[0].encrypted_password,
        "Disposable-Student-New-456!",
      ),
    ).toBe(true);
    const expiredStudentResetToken = randomBytes(32).toString("hex");
    const expiredStudentResetDigest = createHash("sha256")
      .update(expiredStudentResetToken)
      .digest("hex");
    await pool.query(
      `UPDATE auth.users
       SET recovery_token = $2, recovery_sent_at = NOW() - INTERVAL '2 hours'
       WHERE id = $1`,
      [student.id, expiredStudentResetDigest],
    );
    const expiredStudentReset = await studentContext.request.post(
      `${appBaseURL}/api/auth/reset-password/confirm`,
      {
        headers: { "x-campusconnect-client-ip": "127.0.0.2" },
        data: {
          token: expiredStudentResetToken,
          password: "Disposable-Expired-Reset-456!",
        },
      },
    );
    expect(expiredStudentReset.status()).toBe(400);
    const expiredStudentState = await pool.query<{
      encrypted_password: string;
      recovery_token: string | null;
    }>(
      `SELECT encrypted_password, recovery_token
       FROM auth.users
       WHERE id = $1`,
      [student.id],
    );
    expect(expiredStudentState.rows[0].recovery_token).toBe(
      expiredStudentResetDigest,
    );
    expect(
      await verify(
        expiredStudentState.rows[0].encrypted_password,
        "Disposable-Student-New-456!",
      ),
    ).toBe(true);

    const resetToken = randomBytes(32).toString("hex");
    await pool.query(
      `UPDATE auth.users
       SET recovery_token = $2, recovery_sent_at = NOW()
       WHERE id = $1`,
      [
        moderator.id,
        createHash("sha256").update(resetToken).digest("hex"),
      ],
    );
    const actionCredentialBefore = await pool.query<{
      encrypted_password: string;
      password_hash: string;
      session_count: number;
    }>(
      `SELECT u.encrypted_password, c.password_hash,
              (SELECT count(*)::integer FROM auth.sessions s WHERE s.user_id = u.id) AS session_count
       FROM auth.users u
       JOIN auth.staff_action_credentials c ON c.user_id = u.id
       WHERE u.id = $1`,
      [moderator.id],
    );
    const credentialsBefore = actionCredentialBefore.rows[0];
    if (!credentialsBefore) {
      throw new Error("The moderator fixture must have stored credentials.");
    }

    const changeToActionPassword = await moderatorContext.request.post(
      `${appBaseURL}/api/auth/change-password`,
      {
        headers: { "x-csrf-token": moderatorCsrf },
        data: {
          current_password: loginPassword,
          new_password: moderatorActionPassword,
        },
      },
    );
    expect(changeToActionPassword.status()).toBe(400);
    await expect(changeToActionPassword.json()).resolves.toMatchObject({
      fieldErrors: {
        new_password:
          "Login password must differ from the staff action password.",
      },
    });

    const resetToActionPassword = await moderatorContext.request.post(
      `${appBaseURL}/api/auth/reset-password/confirm`,
      {
        headers: { "x-campusconnect-client-ip": "127.0.0.1" },
        data: { token: resetToken, password: moderatorActionPassword },
      },
    );
    expect(resetToActionPassword.status()).toBe(400);
    await expect(resetToActionPassword.json()).resolves.toMatchObject({
      fieldErrors: {
        password:
          "Login password must differ from the staff action password.",
      },
    });

    const credentialsAfter = await pool.query<{
      encrypted_password: string;
      password_hash: string;
      recovery_token: string | null;
      session_count: number;
    }>(
      `SELECT u.encrypted_password, c.password_hash, u.recovery_token,
              (SELECT count(*)::integer FROM auth.sessions s WHERE s.user_id = u.id) AS session_count
       FROM auth.users u
       JOIN auth.staff_action_credentials c ON c.user_id = u.id
       WHERE u.id = $1`,
      [moderator.id],
    );
    expect(credentialsAfter.rows[0]).toMatchObject({
      encrypted_password: credentialsBefore.encrypted_password,
      password_hash: credentialsBefore.password_hash,
      recovery_token: createHash("sha256").update(resetToken).digest("hex"),
      session_count: credentialsBefore.session_count,
    });
    expect(
      await verify(credentialsAfter.rows[0].encrypted_password, loginPassword),
    ).toBe(true);

    const concurrentActionPassword = "Disposable-Peer-Race-789!";
    const actionUpdateClient = await pool.connect();
    let concurrentLoginChange: Promise<APIResponse> | undefined;
    try {
      await actionUpdateClient.query("BEGIN");
      await actionUpdateClient.query(
        "SELECT id FROM auth.users WHERE id = $1 FOR UPDATE",
        [peerAdmin.id],
      );
      concurrentLoginChange = peerAdminContext.request.post(
        `${appBaseURL}/api/auth/change-password`,
        {
          headers: { "x-csrf-token": peerAdminCsrf },
          data: {
            current_password: loginPassword,
            new_password: concurrentActionPassword,
          },
        },
      );
      let changeWaitingForAccountLock = false;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const waitingChange = await pool.query(
          `SELECT 1
           FROM pg_stat_activity
           WHERE datname = current_database()
             AND usename = 'campusconnect_app_login'
             AND state = 'active'
             AND wait_event_type = 'Lock'`,
        );
        if (waitingChange.rowCount) {
          changeWaitingForAccountLock = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(changeWaitingForAccountLock).toBe(true);
      await actionUpdateClient.query(
        `UPDATE auth.staff_action_credentials
         SET password_hash = $2, updated_at = NOW()
         WHERE user_id = $1`,
        [peerAdmin.id, await hash(concurrentActionPassword)],
      );
      await actionUpdateClient.query("COMMIT");

      const concurrentResponse = await concurrentLoginChange;
      expect(concurrentResponse.status()).toBe(400);
      const concurrentState = await pool.query<{
        encrypted_password: string;
        password_hash: string;
        session_count: number;
      }>(
        `SELECT u.encrypted_password, c.password_hash,
                (SELECT count(*)::integer FROM auth.sessions s WHERE s.user_id = u.id) AS session_count
         FROM auth.users u
         JOIN auth.staff_action_credentials c ON c.user_id = u.id
         WHERE u.id = $1`,
        [peerAdmin.id],
      );
      expect(
        await verify(concurrentState.rows[0].encrypted_password, loginPassword),
      ).toBe(true);
      expect(
        await verify(
          concurrentState.rows[0].password_hash,
          concurrentActionPassword,
        ),
      ).toBe(true);
      expect(concurrentState.rows[0].session_count).toBe(1);
    } finally {
      await actionUpdateClient.query("ROLLBACK").catch(() => {});
      actionUpdateClient.release();
      await concurrentLoginChange?.catch(() => {});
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

    const wrongPasswordFeedback = await pool.query<{ id: string }>(
      `INSERT INTO public.feedback (user_id, type, subject, description)
       VALUES ($1, 'feature', 'Wrong action password', 'Disposable fixture')
       RETURNING id`,
      [student.id],
    );
    const wrongPasswordResolution = await moderatorContext.request.put(
      `${appBaseURL}/api/admin/feedback/${wrongPasswordFeedback.rows[0].id}`,
      {
        headers: { "x-csrf-token": moderatorCsrf },
        data: {
          status: "resolved",
          actionPassword: "incorrect-action-password",
        },
      },
    );
    expect(wrongPasswordResolution.status()).toBe(403);
    expect(
      (
        await pool.query("SELECT status FROM public.feedback WHERE id = $1", [
          wrongPasswordFeedback.rows[0].id,
        ])
      ).rows[0].status,
    ).toBe("open");

    const previewContext = await browser.newContext({ baseURL: appBaseURL });
    const previewPage = await previewContext.newPage();
    try {
      await previewPage.goto("/");
      await previewPage
        .getByRole("button", { name: "Moderator preview" })
        .click();
      const previewCsrf = (await previewContext.cookies()).find(
        (cookie) => cookie.name === "csrf_token",
      )?.value;
      if (!previewCsrf) {
        throw new Error("Moderator preview must have a CSRF cookie.");
      }
      const previewResolution = await previewContext.request.put(
        `${appBaseURL}/api/admin/feedback/${wrongPasswordFeedback.rows[0].id}`,
        {
          headers: { "x-csrf-token": previewCsrf },
          data: { status: "resolved", actionPassword: moderatorActionPassword },
        },
      );
      expect([401, 403]).toContain(previewResolution.status());
      expect(
        (
          await pool.query("SELECT status FROM public.feedback WHERE id = $1", [
            wrongPasswordFeedback.rows[0].id,
          ])
        ).rows[0].status,
      ).toBe("open");
    } finally {
      await previewContext.close();
    }

    const successfulReset = await moderatorContext.request.post(
        `${appBaseURL}/api/auth/reset-password/confirm`,
        {
          headers: { "x-campusconnect-client-ip": "127.0.0.1" },
          data: { token: resetToken, password: "Disposable-Reset-987!" },
        },
    );
    expect(successfulReset.status()).toBe(200);
    const repeatedReset = await moderatorContext.request.post(
        `${appBaseURL}/api/auth/reset-password/confirm`,
        {
          headers: { "x-campusconnect-client-ip": "127.0.0.1" },
          data: { token: resetToken, password: "Disposable-Reset-987!" },
        },
    );
    expect(repeatedReset.status()).toBe(400);
    const resetState = await pool.query<{
        recovery_token: string | null;
        session_count: number;
    }>(
        `SELECT recovery_token,
                (SELECT count(*)::integer FROM auth.sessions s WHERE s.user_id = u.id) AS session_count
         FROM auth.users u
         WHERE u.id = $1`,
        [moderator.id],
    );
    expect(resetState.rows[0]).toEqual({
        recovery_token: null,
        session_count: 0,
    });
  } finally {
    await adminContext?.close();
    await moderatorContext?.close();
    await revocationAdminContext?.close();
    await peerAdminContext?.close();
    await studentContext?.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});

test("feedback resolution serializes against concurrent staff revocation", async ({
  browser,
}) => {
  test.skip(!phase08Enabled, "Requires the isolated PostgreSQL browser fixture");

  const pool = createOwnerPool();
  const users = await createUsers(pool, [
    "admin",
    "moderator",
    "moderator",
    "student",
  ]);
  const [admin, demotionTarget, suspensionTarget, student] = users;
  const actionPasswords = new Map([
    [admin.id, "Disposable-Admin-Action-345!"],
    [demotionTarget.id, "Disposable-Demotion-Action-456!"],
    [suspensionTarget.id, "Disposable-Suspension-Action-567!"],
  ]);
  let adminContext: Awaited<ReturnType<typeof createUserContext>> | undefined;
  let demotionContext:
    | Awaited<ReturnType<typeof createUserContext>>
    | undefined;
  let suspensionContext:
    | Awaited<ReturnType<typeof createUserContext>>
    | undefined;
  const triggerSuffix = randomUUID().replace(/-/g, "");
  const functionName = `test_feedback_delay_${triggerSuffix}`;
  const triggerName = `test_feedback_delay_${triggerSuffix}`;

  try {
    await pool.query(
      "UPDATE auth.users SET encrypted_password = $2 WHERE id = $1",
      [admin.id, await hash("Disposable-Login-987!")],
    );
    for (const [userId, password] of actionPasswords) {
      await pool.query(
        `INSERT INTO auth.staff_action_credentials (user_id, password_hash)
         VALUES ($1, $2)`,
        [userId, await hash(password)],
      );
    }
    const feedbackRows = await pool.query<{ id: string; subject: string }>(
      `INSERT INTO public.feedback (user_id, type, subject, description)
       VALUES ($1, 'feature', 'Concurrent demotion check', 'Disposable fixture'),
              ($1, 'feature', 'Concurrent suspension check', 'Disposable fixture')
       RETURNING id, subject`,
      [student.id],
    );
    const feedbackIds = new Map(
      feedbackRows.rows.map((row) => [row.subject, row.id]),
    );

    await pool.query(`
      CREATE FUNCTION public.${functionName}()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF NEW.subject IN (
          'Concurrent demotion check',
          'Concurrent suspension check'
        ) THEN
          PERFORM pg_sleep(1);
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER ${triggerName}
      BEFORE UPDATE ON public.feedback
      FOR EACH ROW EXECUTE FUNCTION public.${functionName}();
    `);

    adminContext = await createUserContext(browser, admin);
    demotionContext = await createUserContext(browser, demotionTarget);
    suspensionContext = await createUserContext(browser, suspensionTarget);
    const adminCsrf = (await adminContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const demotionCsrf = (await demotionContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    const suspensionCsrf = (await suspensionContext.cookies()).find(
      (cookie) => cookie.name === "csrf_token",
    )?.value;
    if (!adminCsrf || !demotionCsrf || !suspensionCsrf) {
      throw new Error("Concurrent staff fixtures require CSRF cookies.");
    }

    const waitForResolutionUpdate = async () => {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const activeUpdate = await pool.query(
          `SELECT 1
           FROM pg_stat_activity
           WHERE datname = current_database()
             AND state = 'active'
             AND wait_event = 'PgSleep'
             AND query ILIKE '%UPDATE public.feedback%'`,
        );
        if (activeUpdate.rowCount) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error("Feedback update did not reach the concurrency barrier.");
    };

    const assertRevocationWaitsForResolution = async (
      actor: typeof demotionTarget,
      actorContext: NonNullable<typeof demotionContext>,
      actorCsrf: string,
      feedbackId: string,
      action:
        | { role: "student"; reason: string }
        | { action: "suspend"; reason: string },
    ) => {
      const actionPassword = actionPasswords.get(admin.id)!;
      const password = actionPasswords.get(actor.id)!;
      const resolutionPromise = actorContext.request.put(
        `${appBaseURL}/api/admin/feedback/${feedbackId}`,
        {
          headers: { "x-csrf-token": actorCsrf },
          data: { status: "resolved", actionPassword: password },
        },
      );
      await waitForResolutionUpdate();

      let revocationFinished = false;
      const revocationPromise = adminContext!.request
        .put(`${appBaseURL}/api/admin/users/${actor.id}`, {
          headers: { "x-csrf-token": adminCsrf },
          data: { ...action, actionPassword },
        })
        .then((response) => {
          revocationFinished = true;
          return response;
        });

      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(revocationFinished).toBe(false);
      const resolution = await resolutionPromise;
      expect(resolution.status(), await resolution.text()).toBe(200);
      const revocation = await revocationPromise;
      expect(revocation.status(), await revocation.text()).toBe(200);
      expect(
        (
          await pool.query("SELECT status FROM public.feedback WHERE id = $1", [
            feedbackId,
          ])
        ).rows[0].status,
      ).toBe("resolved");
    };

    await assertRevocationWaitsForResolution(
      demotionTarget,
      demotionContext,
      demotionCsrf,
      feedbackIds.get("Concurrent demotion check")!,
      { role: "student", reason: "Concurrent demotion verification" },
    );
    await assertRevocationWaitsForResolution(
      suspensionTarget,
      suspensionContext,
      suspensionCsrf,
      feedbackIds.get("Concurrent suspension check")!,
      { action: "suspend", reason: "Concurrent suspension verification" },
    );
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS ${triggerName} ON public.feedback`);
    await pool.query(`DROP FUNCTION IF EXISTS public.${functionName}()`);
    await adminContext?.close();
    await demotionContext?.close();
    await suspensionContext?.close();
    await deleteUsers(pool, users);
    await pool.end();
  }
});
