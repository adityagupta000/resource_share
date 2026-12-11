/** @jest-environment node */

import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { GET as getAuthSession } from "@/app/api/auth/session/route";
import {
  EmailNotConfirmedError,
  generateJWT,
  getJWTExpirationDate,
  digestAuthToken,
  getUserFromToken,
  hashPassword,
  signIn,
  signOut,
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
const originalEmailConfirmationRequired =
  process.env.EMAIL_CONFIRMATION_REQUIRED;

describeIfEnabled("PostgreSQL-backed authentication session validation", () => {
  const fixtureUserIds: string[] = [];
  const fixtureItemIds: string[] = [];
  const ownerPool = createOwnerPool();

  beforeAll(() => {
    if (!process.env.DB_HOST || !process.env.DB_PASSWORD) {
      throw new Error(
        "Set explicit disposable DB_HOST and DB_PASSWORD for this integration test.",
      );
    }

    process.env.JWT_SECRET =
      "e3f7a1c9b5d2f6a0c4e8b1d7f3a9c5e2b6d0f4a8c1e7b3d9";
    process.env.EMAIL_CONFIRMATION_REQUIRED = "true";
  });

  afterEach(async () => {
    for (const itemId of fixtureItemIds.splice(0)) {
      await query("DELETE FROM public.lost_items_archive WHERE id = $1", [
        itemId,
      ]);
      await query("DELETE FROM public.lost_items WHERE id = $1", [itemId]);
    }

    for (const userId of fixtureUserIds.splice(0)) {
      await query("DELETE FROM auth.users WHERE id = $1", [userId]);
    }
  });

  afterAll(async () => {
    if (enabled) {
      await Promise.all([getPool().end(), ownerPool.end()]);
    }
    if (originalEmailConfirmationRequired === undefined) {
      delete process.env.EMAIL_CONFIRMATION_REQUIRED;
    } else {
      process.env.EMAIL_CONFIRMATION_REQUIRED =
        originalEmailConfirmationRequired;
    }
  });

  async function createFixtureUser(): Promise<{ id: string; email: string }> {
    const user = {
      id: randomUUID(),
      email: `${randomUUID()}@example.test`,
    };
    fixtureUserIds.push(user.id);

    await query(
      `INSERT INTO auth.users
       (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, $3, NOW(), '{}'::jsonb)`,
      [user.id, user.email, "disposable-fixture-password-hash"],
    );

    return user;
  }

  it("accepts an active DB session, then denies the same JWT after sign-out", async () => {
    const user = await createFixtureUser();
    const token = await generateJWT(user.id, user.email);
    const expiration = new Date(
      JSON.parse(
        Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
      ).exp * 1000,
    );

    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, digestAuthToken(token), expiration],
    );

    const authenticatedUser = await getUserFromToken(token);
    expect(authenticatedUser).toMatchObject({
      id: user.id,
      email: user.email,
    });
    expect(authenticatedUser).not.toHaveProperty("encrypted_password");
    expect(authenticatedUser).not.toHaveProperty("confirmation_token");
    expect(authenticatedUser).not.toHaveProperty("recovery_token");

    await signOut(token);

    await expect(getUserFromToken(token)).resolves.toBeNull();
  });

  it("uses the password hash only for verification and returns a safe identity", async () => {
    const user = await createFixtureUser();
    const password = "Disposable-Auth-Session-Pass!123";
    const passwordHash = await hashPassword(password);
    await query(
      `UPDATE auth.users
       SET encrypted_password = $1,
           email_confirmed_at = NULL,
           confirmation_token = $2,
           recovery_token = $3
       WHERE id = $4`,
      [
        passwordHash,
        "a".repeat(64),
        "b".repeat(64),
        user.id,
      ],
    );

    await expect(signIn(user.email, password)).rejects.toBeInstanceOf(
      EmailNotConfirmedError,
    );

    await query(
      "UPDATE auth.users SET email_confirmed_at = NOW() WHERE id = $1",
      [user.id],
    );
    const result = await signIn(user.email, password);

    expect(result.user).toEqual({ id: user.id, email: user.email });
    expect(result.user).not.toHaveProperty("encrypted_password");
    expect(result.user).not.toHaveProperty("confirmation_token");
    expect(result.user).not.toHaveProperty("recovery_token");

    const sessionUser = await getUserFromToken(result.token);
    expect(sessionUser).toMatchObject({ id: user.id, email: user.email });
    expect(sessionUser).not.toHaveProperty("encrypted_password");
    expect(sessionUser).not.toHaveProperty("confirmation_token");
    expect(sessionUser).not.toHaveProperty("recovery_token");
  });

  it("rejects an existing session after its user is deleted", async () => {
    const user = await createFixtureUser();
    const token = await generateJWT(user.id, user.email);
    const expiration = new Date(
      JSON.parse(
        Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
      ).exp * 1000,
    );

    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, digestAuthToken(token), expiration],
    );

    await query("DELETE FROM auth.users WHERE id = $1", [user.id]);

    await expect(getUserFromToken(token)).resolves.toBeNull();
    const remainingSessions = await query(
      "SELECT id FROM auth.sessions WHERE user_id = $1",
      [user.id],
    );
    expect(remainingSessions.rows).toHaveLength(0);
  });

  it("preserves session retrieval when the public profile row is missing", async () => {
    const user = await createFixtureUser();
    const token = await generateJWT(user.id, user.email);
    await ownerPool.query("DELETE FROM public.profiles WHERE id = $1", [
      user.id,
    ]);
    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [user.id, digestAuthToken(token), getJWTExpirationDate(token)],
    );

    const cookieName =
      process.env.SESSION_COOKIE_NAME || "campusconnect_session";
    const response = await getAuthSession(
      new NextRequest("http://localhost/api/auth/session", {
        headers: { cookie: `${cookieName}=${token}` },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: {
        id: user.id,
        email: user.email,
        name: null,
        roll_number: null,
        semester: null,
        branch: null,
        role: null,
        profile_picture: null,
        reputation_score: null,
        email_confirmed: true,
      },
    });
  });

  it("rejects a JWT whose stored session belongs to a different user", async () => {
    const tokenOwner = await createFixtureUser();
    const sessionOwner = await createFixtureUser();
    const token = await generateJWT(tokenOwner.id, tokenOwner.email);
    const expiration = new Date(
      JSON.parse(
        Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
      ).exp * 1000,
    );

    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)`,
      [sessionOwner.id, digestAuthToken(token), expiration],
    );

    await expect(getUserFromToken(token)).resolves.toBeNull();
  });

  it("revokes only one of two sessions issued in the same second", async () => {
    const user = await createFixtureUser();
    const issuedAt = Date.now();
    const firstToken = await generateJWT(user.id, user.email);
    const secondToken = await generateJWT(user.id, user.email);
    expect(Date.now()).toBeGreaterThanOrEqual(issuedAt);

    const payload = JSON.parse(
      Buffer.from(firstToken.split(".")[1], "base64url").toString("utf8"),
    ) as { exp: number };
    const expiration = new Date(payload.exp * 1000);
    expect(secondToken).not.toBe(firstToken);

    await query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3), ($1, $4, $3)`,
      [
        user.id,
        digestAuthToken(firstToken),
        expiration,
        digestAuthToken(secondToken),
      ],
    );

    await signOut(firstToken);

    await expect(getUserFromToken(firstToken)).resolves.toBeNull();
    await expect(getUserFromToken(secondToken)).resolves.toMatchObject({
      id: user.id,
      email: user.email,
    });
  });

  it("runs expired-item cleanup idempotently", async () => {
    const user = await createFixtureUser();
    const itemResult = await query<{ id: string }>(
      `INSERT INTO public.lost_items
       (user_id, title, description, category, location, created_at)
       VALUES ($1, 'Disposable verification item', 'Synthetic fixture', 'electronics', 'Test location', NOW() - INTERVAL '8 days')
       RETURNING id`,
      [user.id],
    );
    const itemId = itemResult.rows[0].id;
    fixtureItemIds.push(itemId);

    const firstRun = await query<{ cleanup_expired_items: { archived_count: number } }>(
      "SELECT public.cleanup_expired_items() AS cleanup_expired_items",
    );
    const secondRun = await query<{ cleanup_expired_items: { archived_count: number } }>(
      "SELECT public.cleanup_expired_items() AS cleanup_expired_items",
    );

    expect(firstRun.rows[0].cleanup_expired_items.archived_count).toBe(1);
    expect(secondRun.rows[0].cleanup_expired_items.archived_count).toBe(0);
  });
});
