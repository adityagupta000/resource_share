/** @jest-environment node */

import { randomUUID } from "crypto";
import { generateJWT, getUserFromToken, signOut } from "@/lib/auth/self-hosted";
import { getPool, query } from "@/lib/database/client";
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

describeIfEnabled("PostgreSQL-backed authentication session validation", () => {
  const fixtureUserIds: string[] = [];
  const fixtureItemIds: string[] = [];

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
      await getPool().end();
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
      [user.id, token, expiration],
    );

    await expect(getUserFromToken(token)).resolves.toMatchObject({
      id: user.id,
      email: user.email,
    });

    await signOut(token);

    await expect(getUserFromToken(token)).resolves.toBeNull();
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
      [sessionOwner.id, token, expiration],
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
      [user.id, firstToken, expiration, secondToken],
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
