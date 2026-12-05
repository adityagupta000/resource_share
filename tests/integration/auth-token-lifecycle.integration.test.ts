/** @jest-environment node */

import { randomUUID, randomBytes } from "node:crypto";
import {
  confirmEmail,
  digestAuthToken,
  generateJWT,
  getJWTExpirationDate,
  requestPasswordReset,
  resendConfirmation,
  resetPassword,
  signUp,
} from "@/lib/auth/self-hosted";
import { getPool, query } from "@/lib/database/client";
import { createOwnerPool } from "../e2e/phase08-fixture";
import { assertRequiredPostgresIntegration } from "./required-postgres-env";

assertRequiredPostgresIntegration("PHASE01_INTEGRATION_DB", [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
]);
const enabled = process.env.PHASE01_INTEGRATION_DB === "true";
const describeIfEnabled = enabled ? describe : describe.skip;

describeIfEnabled("PostgreSQL auth token lifecycle", () => {
  const fixtureUserIds: string[] = [];
  const ownerPool = createOwnerPool();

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
      await Promise.all([getPool().end(), ownerPool.end()]);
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

    await expect(confirmEmail(resend!.confirmation_token)).resolves.toMatchObject({
      id: user.id,
    });
    await expect(confirmEmail(resend!.confirmation_token)).resolves.toBeNull();
  });

  it("stores signup confirmation tokens as digests", async () => {
    const email = `${randomUUID()}@example.test`;
    const signup = await signUp(email, "Strong-Test-Pass-123!", {
      name: "Synthetic Token User",
    });
    fixtureUserIds.push(signup.user.id);

    const stored = await query<{ confirmation_token: string }>(
      "SELECT confirmation_token FROM auth.users WHERE id = $1",
      [signup.user.id],
    );
    expect(stored.rows[0].confirmation_token).toBe(
      digestAuthToken(signup.confirmation_token),
    );
    expect(stored.rows[0].confirmation_token).not.toBe(
      signup.confirmation_token,
    );
    await expect(
      confirmEmail(signup.confirmation_token),
    ).resolves.toMatchObject({ id: signup.user.id });
  });

  it("rejects legacy raw confirmation links and allows resend", async () => {
    const legacyToken = randomBytes(32).toString("hex");
    const user = await createFixtureUser({
      confirmationToken: legacyToken,
    });

    await expect(confirmEmail(legacyToken)).resolves.toBeNull();

    const resend = await resendConfirmation(user.email);
    expect(resend).not.toBeNull();
    await expect(confirmEmail(legacyToken)).resolves.toBeNull();
    await expect(confirmEmail(resend!.confirmation_token)).resolves.toMatchObject({
      id: user.id,
    });
    await expect(confirmEmail(resend!.confirmation_token)).resolves.toBeNull();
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
    ).resolves.toMatchObject({ id: user.id });

    const sessions = await query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM auth.sessions WHERE user_id = $1",
      [user.id],
    );
    expect(sessions.rows[0].count).toBe(0);
    await expect(
      resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();
  });

  it("rolls back password and token updates if session revocation fails", async () => {
    const user = await createFixtureUser({ emailConfirmed: true });
    const resetRequest = await requestPasswordReset(user.email);
    expect(resetRequest).not.toBeNull();
    const sessionToken = await generateJWT(user.id, user.email);
    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, sessionToken, getJWTExpirationDate(sessionToken)],
    );

    const suffix = user.id.replace(/-/g, "_");
    const functionName = `auth.test_reset_rollback_${suffix}`;
    const triggerName = `test_reset_rollback_${suffix}`;

    try {
      await ownerPool.query(`
        CREATE FUNCTION ${functionName}()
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
      await ownerPool.query(`
        CREATE TRIGGER ${triggerName}
        BEFORE DELETE ON auth.sessions
        FOR EACH ROW EXECUTE FUNCTION ${functionName}()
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
      await ownerPool.query(
        `DROP TRIGGER IF EXISTS ${triggerName} ON auth.sessions`,
      );
      await ownerPool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    }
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

  it("rejects legacy raw recovery links and allows a new reset request", async () => {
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
    const stored = await query<{ recovery_token: string }>(
      "SELECT recovery_token FROM auth.users WHERE id = $1",
      [user.id],
    );
    expect(stored.rows[0].recovery_token).toBe(
      digestAuthToken(resetRequest!.token),
    );

    await expect(
      resetPassword(legacyToken, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();
    await expect(
      resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
    ).resolves.toMatchObject({ id: user.id });
    await expect(
      resetPassword(resetRequest!.token, "New-Strong-Pass-123!"),
    ).resolves.toBeNull();
  });

  it("allows only one simultaneous consumption of each token type", async () => {
    const confirmationUser = await createFixtureUser();
    const confirmation = await resendConfirmation(confirmationUser.email);
    expect(confirmation).not.toBeNull();

    const confirmationAttempts = await Promise.all([
      confirmEmail(confirmation!.confirmation_token),
      confirmEmail(confirmation!.confirmation_token),
    ]);
    expect(confirmationAttempts.filter(Boolean)).toHaveLength(1);

    const recoveryUser = await createFixtureUser({ emailConfirmed: true });
    const recovery = await requestPasswordReset(recoveryUser.email);
    expect(recovery).not.toBeNull();

    const resetAttempts = await Promise.all([
      resetPassword(recovery!.token, "New-Strong-Pass-123!"),
      resetPassword(recovery!.token, "Different-Strong-Pass-456!"),
    ]);
    expect(resetAttempts.filter(Boolean)).toHaveLength(1);
  });
});
