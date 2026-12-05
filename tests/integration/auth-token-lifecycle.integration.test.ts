/** @jest-environment node */

import { randomUUID, randomBytes } from "node:crypto";
import {
  createUserSession,
  confirmEmail,
  digestAuthToken,
  generateJWT,
  getJWTExpirationDate,
  getUserFromToken,
  hashPassword,
  requestPasswordReset,
  resendConfirmation,
  resetPassword,
  verifyPassword,
} from "@/lib/auth/self-hosted";
import { getPool, query } from "@/lib/database/client";
import { POST as changePasswordPOST } from "@/app/api/auth/change-password/route";
import { NextRequest } from "next/server";

const enabled = process.env.PHASE01_INTEGRATION_DB === "true";
const describeIfEnabled = enabled ? describe : describe.skip;

describeIfEnabled("PostgreSQL auth token lifecycle", () => {
  const fixtureUserIds: string[] = [];

  beforeAll(() => {
    if (!process.env.DB_HOST || !process.env.DB_PASSWORD) {
      throw new Error(
        "Set explicit disposable DB_HOST and DB_PASSWORD for this integration test.",
      );
    }

    process.env.JWT_SECRET =
      "e3f7a1c9b5d2f6a0c4e8b1d7f3a9c5e2b6d0f4a8c1e7b3d9";
  });

  afterEach(async () => {
    for (const userId of fixtureUserIds.splice(0)) {
      await query("DELETE FROM auth.users WHERE id = $1", [userId]);
    }
  });

  afterAll(async () => {
    if (enabled) {
      await getPool().end();
    }
  });

  async function createFixtureUser({
    emailConfirmed = false,
    confirmationToken = null,
    recoveryToken = null,
    confirmationSentAt = "NOW()",
    recoverySentAt = "NOW()",
  }: {
    emailConfirmed?: boolean;
    confirmationToken?: string | null;
    recoveryToken?: string | null;
    confirmationSentAt?: string;
    recoverySentAt?: string;
  } = {}) {
    const id = randomUUID();
    const email = `${id}@example.test`;
    fixtureUserIds.push(id);

    await query(
      `INSERT INTO auth.users
       (id, email, encrypted_password, email_confirmed_at, confirmation_token,
        confirmation_sent_at, recovery_token, recovery_sent_at, raw_user_meta_data)
       VALUES ($1, $2, 'synthetic-password-hash', $3, $4,
               ${confirmationSentAt}, $5, ${recoverySentAt}, '{}'::jsonb)`,
      [
        id,
        email,
        emailConfirmed ? new Date() : null,
        confirmationToken,
        recoveryToken,
      ],
    );

    return { id, email };
  }

  function changePasswordRequest(
    sessionToken: string,
    csrfToken: string,
    currentPassword: string,
    newPassword: string,
  ) {
    return new NextRequest("http://localhost/api/auth/change-password", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `campusconnect_session=${sessionToken}; csrf_token=${csrfToken}`,
        "x-csrf-token": csrfToken,
        "x-campusconnect-client-ip": "198.51.100.40",
      },
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
  }

  it("stores resent confirmation tokens as digests and consumes them once", async () => {
    const user = await createFixtureUser();
    const resend = await resendConfirmation(user.email);

    expect(resend).not.toBeNull();
    const stored = await query<{ confirmation_token: string }>(
      "SELECT confirmation_token FROM auth.users WHERE id = $1",
      [user.id],
    );
    expect(stored.rows[0].confirmation_token).toBe(
      digestAuthToken(resend!.confirmation_token),
    );
    expect(stored.rows[0].confirmation_token).not.toBe(
      resend!.confirmation_token,
    );
    await expect(
      confirmEmail(stored.rows[0].confirmation_token),
    ).resolves.toBeNull();

    await expect(confirmEmail(resend!.confirmation_token)).resolves.toEqual({
      id: user.id,
      email: user.email,
    });
    await expect(confirmEmail(resend!.confirmation_token)).resolves.toBeNull();
  });

  it("invalidates legacy raw confirmation links and allows resend", async () => {
    const legacyToken = randomBytes(32).toString("hex");
    const user = await createFixtureUser({
      confirmationToken: legacyToken,
    });

    await expect(confirmEmail(legacyToken)).resolves.toBeNull();

    const resend = await resendConfirmation(user.email);
    expect(resend).not.toBeNull();
    await expect(confirmEmail(legacyToken)).resolves.toBeNull();
    await expect(confirmEmail(resend!.confirmation_token)).resolves.toEqual({
      id: user.id,
      email: user.email,
    });
  });

  it("rejects expired confirmation tokens", async () => {
    const expiredToken = randomBytes(32).toString("hex");
    const expiredUser = await createFixtureUser({
      confirmationToken: digestAuthToken(expiredToken),
      confirmationSentAt: "NOW() - INTERVAL '25 hours'",
    });

    await expect(confirmEmail(expiredToken)).resolves.toBeNull();
    const expired = await query<{ email_confirmed_at: Date | null }>(
      "SELECT email_confirmed_at FROM auth.users WHERE id = $1",
      [expiredUser.id],
    );
    expect(expired.rows[0].email_confirmed_at).toBeNull();
  });

  it("stores reset digests and revokes every session in the password transaction", async () => {
    const user = await createFixtureUser({ emailConfirmed: true });
    const resetRequest = await requestPasswordReset(user.email);
    expect(resetRequest).not.toBeNull();
    expect(resetRequest!.user).toEqual({ id: user.id, email: user.email });
    expect(resetRequest!.user).not.toHaveProperty("recovery_token");

    const recovery = await query<{ recovery_token: string }>(
      "SELECT recovery_token FROM auth.users WHERE id = $1",
      [user.id],
    );
    expect(recovery.rows[0].recovery_token).toBe(
      digestAuthToken(resetRequest!.token),
    );
    expect(recovery.rows[0].recovery_token).not.toBe(resetRequest!.token);
    await expect(
      resetPassword(
        recovery.rows[0].recovery_token,
        "Different-Strong-Pass-456!",
      ),
    ).resolves.toBeNull();

    const firstSession = await generateJWT(user.id, user.email);
    const secondSession = await generateJWT(user.id, user.email);
    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3), ($1, $4, $3)`,
      [
        user.id,
        firstSession,
        getJWTExpirationDate(firstSession),
        secondSession,
      ],
    );

    await expect(
      resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
    ).resolves.toEqual({ id: user.id, email: user.email });

    const sessions = await query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM auth.sessions WHERE user_id = $1",
      [user.id],
    );
    expect(sessions.rows[0].count).toBe(0);
    await expect(
      resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();
  });

  it("rejects expired recovery tokens without changing the user", async () => {
    const expiredToken = randomBytes(32).toString("hex");
    const user = await createFixtureUser({
      emailConfirmed: true,
      recoveryToken: digestAuthToken(expiredToken),
      recoverySentAt: "NOW() - INTERVAL '2 hours'",
    });

    await expect(
      resetPassword(expiredToken, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();

    const stored = await query<{ recovery_token: string }>(
      "SELECT recovery_token FROM auth.users WHERE id = $1",
      [user.id],
    );
    expect(stored.rows[0].recovery_token).toBe(digestAuthToken(expiredToken));
  });

  it("invalidates legacy raw recovery links and allows a new reset request", async () => {
    const legacyToken = randomBytes(32).toString("hex");
    const user = await createFixtureUser({
      emailConfirmed: true,
      recoveryToken: legacyToken,
    });

    await expect(
      resetPassword(legacyToken, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();

    const resetRequest = await requestPasswordReset(user.email);
    expect(resetRequest).not.toBeNull();
    await expect(
      resetPassword(legacyToken, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();
    await expect(
      resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
    ).resolves.toMatchObject({ id: user.id });
  });

  it("allows only one of two simultaneous attempts to consume each token", async () => {
    const confirmationUser = await createFixtureUser();
    const confirmation = await resendConfirmation(confirmationUser.email);
    expect(confirmation).not.toBeNull();

    const confirmations = await Promise.all([
      confirmEmail(confirmation!.confirmation_token),
      confirmEmail(confirmation!.confirmation_token),
    ]);
    expect(confirmations.filter(Boolean)).toHaveLength(1);

    const recoveryUser = await createFixtureUser({ emailConfirmed: true });
    const recovery = await requestPasswordReset(recoveryUser.email);
    expect(recovery).not.toBeNull();

    const resets = await Promise.all([
      resetPassword(recovery!.token, "New-Strong-Pass-123!"),
      resetPassword(recovery!.token, "New-Strong-Pass-456!"),
    ]);
    expect(resets.filter(Boolean)).toHaveLength(1);
  });

  it("rolls back the password and token when session revocation fails", async () => {
    const user = await createFixtureUser({ emailConfirmed: true });
    const resetRequest = await requestPasswordReset(user.email);
    expect(resetRequest).not.toBeNull();
    const sessionToken = await generateJWT(user.id, user.email);
    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, sessionToken, getJWTExpirationDate(sessionToken)],
    );

    const triggerSuffix = user.id.replace(/-/g, "_");
    const triggerFunction = `auth.test_revocation_${triggerSuffix}`;
    const triggerName = `test_revocation_${triggerSuffix}`;
    try {
      await query(`
        CREATE OR REPLACE FUNCTION ${triggerFunction}()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
          IF OLD.user_id = '${user.id}'::uuid THEN
            RAISE EXCEPTION 'Synthetic session revocation failure';
          END IF;
          RETURN OLD;
        END;
        $$;
      `);
      await query(`
        CREATE TRIGGER ${triggerName}
        BEFORE DELETE ON auth.sessions
        FOR EACH ROW EXECUTE FUNCTION ${triggerFunction}()
      `);

      await expect(
        resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
      ).rejects.toThrow("Synthetic session revocation failure");

      const state = await query<{
        encrypted_password: string;
        recovery_token: string | null;
        session_count: number;
      }>(
        `SELECT u.encrypted_password, u.recovery_token,
                (SELECT count(*)::integer FROM auth.sessions s WHERE s.user_id = u.id) AS session_count
         FROM auth.users u WHERE u.id = $1`,
        [user.id],
      );
      expect(state.rows[0]).toMatchObject({
        encrypted_password: "synthetic-password-hash",
        recovery_token: digestAuthToken(resetRequest!.token),
        session_count: 1,
      });
    } finally {
      await query(`DROP TRIGGER IF EXISTS ${triggerName} ON auth.sessions`);
      await query(`DROP FUNCTION IF EXISTS ${triggerFunction}()`);
    }
  });

  it("preserves the password and active session when the current password is wrong", async () => {
    const user = await createFixtureUser({ emailConfirmed: true });
    const currentPassword = "Current-Strong-123!";
    const currentHash = await hashPassword(currentPassword);
    await query("UPDATE auth.users SET encrypted_password = $1 WHERE id = $2", [
      currentHash,
      user.id,
    ]);
    const session = await createUserSession(user.id, user.email);
    const csrfToken = randomUUID();

    const response = await changePasswordPOST(
      changePasswordRequest(
        session.token,
        csrfToken,
        "Wrong-Current-123!",
        "New-Strong-456!",
      ),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Current password is incorrect",
    });
    const stored = await query<{ encrypted_password: string }>(
      "SELECT encrypted_password FROM auth.users WHERE id = $1",
      [user.id],
    );
    expect(stored.rows[0].encrypted_password).toBe(currentHash);
    await expect(getUserFromToken(session.token)).resolves.toMatchObject({
      id: user.id,
    });
  });

  it("rejects a weak replacement without changing the password or session", async () => {
    const user = await createFixtureUser({ emailConfirmed: true });
    const currentPassword = "Current-Strong-123!";
    const currentHash = await hashPassword(currentPassword);
    await query("UPDATE auth.users SET encrypted_password = $1 WHERE id = $2", [
      currentHash,
      user.id,
    ]);
    const session = await createUserSession(user.id, user.email);
    const csrfToken = randomUUID();

    const response = await changePasswordPOST(
      changePasswordRequest(
        session.token,
        csrfToken,
        currentPassword,
        "weak",
      ),
    );

    expect(response.status).toBe(400);
    const stored = await query<{ encrypted_password: string }>(
      "SELECT encrypted_password FROM auth.users WHERE id = $1",
      [user.id],
    );
    expect(stored.rows[0].encrypted_password).toBe(currentHash);
    await expect(getUserFromToken(session.token)).resolves.toMatchObject({
      id: user.id,
    });
  });

  it("changes one account's password, invalidates recovery, and signs out all its devices only", async () => {
    const user = await createFixtureUser({
      emailConfirmed: true,
      recoveryToken: digestAuthToken("synthetic-outstanding-recovery-token"),
    });
    const independentUser = await createFixtureUser({ emailConfirmed: true });
    const currentPassword = "Current-Strong-123!";
    const independentPassword = "Independent-Strong-456!";
    const currentHash = await hashPassword(currentPassword);
    const independentHash = await hashPassword(independentPassword);
    await query(
      "UPDATE auth.users SET encrypted_password = $1 WHERE id = $2",
      [currentHash, user.id],
    );
    await query(
      "UPDATE auth.users SET encrypted_password = $1 WHERE id = $2",
      [independentHash, independentUser.id],
    );

    const currentDeviceSession = await createUserSession(user.id, user.email);
    const secondDeviceSession = await createUserSession(user.id, user.email);
    const independentSession = await createUserSession(
      independentUser.id,
      independentUser.email,
    );
    const response = await changePasswordPOST(
      changePasswordRequest(
        currentDeviceSession.token,
        randomUUID(),
        currentPassword,
        "New-Strong-456!",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await getUserFromToken(currentDeviceSession.token)).toBeNull();
    expect(await getUserFromToken(secondDeviceSession.token)).toBeNull();
    await expect(
      getUserFromToken(independentSession.token),
    ).resolves.toMatchObject({ id: independentUser.id });

    const changedUser = await query<{
      encrypted_password: string;
      recovery_token: string | null;
      recovery_sent_at: Date | null;
    }>(
      `SELECT encrypted_password, recovery_token, recovery_sent_at
       FROM auth.users WHERE id = $1`,
      [user.id],
    );
    expect(
      await verifyPassword("New-Strong-456!", changedUser.rows[0].encrypted_password),
    ).toBe(true);
    expect(changedUser.rows[0].recovery_token).toBeNull();
    expect(changedUser.rows[0].recovery_sent_at).toBeNull();
    expect(
      await verifyPassword(
        independentPassword,
        (
          await query<{ encrypted_password: string }>(
            "SELECT encrypted_password FROM auth.users WHERE id = $1",
            [independentUser.id],
          )
        ).rows[0].encrypted_password,
      ),
    ).toBe(true);

    const counts = await query<{
      user_sessions: number;
      independent_sessions: number;
    }>(
      `SELECT
         (SELECT count(*)::integer FROM auth.sessions WHERE user_id = $1) AS user_sessions,
         (SELECT count(*)::integer FROM auth.sessions WHERE user_id = $2) AS independent_sessions`,
      [user.id, independentUser.id],
    );
    expect(counts.rows[0]).toEqual({
      user_sessions: 0,
      independent_sessions: 1,
    });
  });
});
