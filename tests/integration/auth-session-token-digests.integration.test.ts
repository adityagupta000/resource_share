/** @jest-environment node */

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { Pool } from "pg";
import { POST as recordResourceView } from "@/app/api/resources/[id]/view/route";
import {
  createUserSession,
  digestAuthToken,
  generateJWT,
  getJWTExpirationDate,
  getUserFromToken,
  signOut,
} from "@/lib/auth/self-hosted";
import { closePool } from "@/lib/database/client";
import { assertRequiredPostgresIntegration } from "./required-postgres-env";

assertRequiredPostgresIntegration("PHASE02_SESSION_TOKEN_DIGEST_DB", [
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "DB_APP_USER",
  "DB_APP_PASSWORD",
  "JWT_SECRET",
]);

const enabled = process.env.PHASE02_SESSION_TOKEN_DIGEST_DB === "true";
const describeIfEnabled = enabled ? describe : describe.skip;

describeIfEnabled("PostgreSQL auth session token digests", () => {
  const ownerPool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  const fixtureUserIds: string[] = [];
  let resourceId: string | null = null;

  beforeAll(() => {
    const host = process.env.DB_HOST?.toLowerCase();
    const database = process.env.DB_NAME?.toLowerCase();
    if (
      !["127.0.0.1", "localhost", "::1"].includes(host || "") ||
      !database ||
      !/(test|demo|ci|disposable)/.test(database) ||
      process.env.DB_APP_USER !== "campusconnect_app_login"
    ) {
      throw new Error(
        "Use an isolated local PostgreSQL database and the restricted app login.",
      );
    }
  });

  afterAll(async () => {
    if (resourceId) {
      await ownerPool.query("DELETE FROM public.resources WHERE id = $1", [
        resourceId,
      ]);
    }
    if (fixtureUserIds.length > 0) {
      await ownerPool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
        fixtureUserIds,
      ]);
    }
    await closePool();
    await ownerPool.end();
  });

  it("migrates existing sessions in place and keeps runtime lookups digest-only", async () => {
    const userId = randomUUID();
    const email = `phase02-${userId}@example.test`;
    const rawToken = await generateJWT(userId, email);
    const originalExpiry = getJWTExpirationDate(rawToken);
    const candidateResourceId = randomUUID();
    fixtureUserIds.push(userId);
    resourceId = candidateResourceId;

    await ownerPool.query(
      "ALTER TABLE auth.sessions DROP CONSTRAINT IF EXISTS auth_sessions_token_sha256_hex",
    );
    await ownerPool.query(
      `INSERT INTO auth.users
       (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, 'disposable-fixture-password-hash', NOW(), $3)`,
      [userId, email, JSON.stringify({ name: "Phase 02 fixture" })],
    );
    await ownerPool.query(
      `INSERT INTO public.resources
       (id, title, category, subject, file_url, file_name, file_size, file_type, uploaded_by, views)
       VALUES ($1, 'Phase 02 digest migration fixture', 'notes', 'Phase 02',
               'https://example.test/phase02.txt', 'phase02.txt', 10, 'text/plain', $2, 1)`,
      [candidateResourceId, userId],
    );
    const preMigrationSession = await ownerPool.query<{ id: string }>(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [userId, rawToken, originalExpiry],
    );
    const sessionId = preMigrationSession.rows[0].id;
    await ownerPool.query(
      `INSERT INTO public.resource_view_sessions (resource_id, session_id)
       VALUES ($1, $2)`,
      [candidateResourceId, sessionId],
    );

    const migrationSql = await readFile(
      resolve(
        process.cwd(),
        "database/migrations/20261211_auth_session_token_digests.up.sql",
      ),
      "utf8",
    );
    await ownerPool.query(migrationSql);
    await ownerPool.query(migrationSql);

    const storedSession = await ownerPool.query<{
      id: string;
      token: string;
      expires_at: Date;
    }>(
      "SELECT id, token, expires_at FROM auth.sessions WHERE id = $1",
      [sessionId],
    );
    expect(storedSession.rows[0]).toMatchObject({
      id: sessionId,
      token: digestAuthToken(rawToken),
      expires_at: originalExpiry,
    });
    expect(storedSession.rows[0].token).not.toBe(rawToken);

    const postgresDigest = await ownerPool.query<{ digest: string }>(
      "SELECT encode(digest(convert_to($1, 'UTF8'), 'sha256'), 'hex') AS digest",
      [rawToken],
    );
    expect(storedSession.rows[0].token).toBe(postgresDigest.rows[0].digest);
    const rawTokenRows = await ownerPool.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM auth.sessions WHERE token = $1",
      [rawToken],
    );
    expect(rawTokenRows.rows[0].count).toBe(0);

    const viewReference = await ownerPool.query<{ count: number }>(
      `SELECT count(*)::integer AS count
       FROM public.resource_view_sessions
       WHERE resource_id = $1 AND session_id = $2`,
      [candidateResourceId, sessionId],
    );
    expect(viewReference.rows[0].count).toBe(1);
    await expect(getUserFromToken(rawToken)).resolves.toMatchObject({
      id: userId,
      email,
    });

    const csrfToken = randomUUID();
    const cookieName = process.env.SESSION_COOKIE_NAME || "campusconnect_session";
    const viewResponse = await recordResourceView(
      new NextRequest(
        `http://localhost/api/resources/${candidateResourceId}/view`,
        {
          method: "POST",
          headers: {
            cookie: `${cookieName}=${rawToken}; csrf_token=${csrfToken}`,
            "x-csrf-token": csrfToken,
          },
        },
      ),
      { params: Promise.resolve({ id: candidateResourceId }) },
    );
    expect(viewResponse.status).toBe(200);
    await expect(viewResponse.json()).resolves.toEqual({ views: 1 });
    const resourceViews = await ownerPool.query<{ views: number }>(
      "SELECT views FROM public.resources WHERE id = $1",
      [candidateResourceId],
    );
    expect(resourceViews.rows[0].views).toBe(1);

    const rawTokenForRejectedInsert = await generateJWT(userId, email);
    await expect(
      ownerPool.query(
        `INSERT INTO auth.sessions (user_id, token, expires_at)
         VALUES ($1, $2, $3)`,
        [
          userId,
          rawTokenForRejectedInsert,
          getJWTExpirationDate(rawTokenForRejectedInsert),
        ],
      ),
    ).rejects.toMatchObject({ code: "23514" });

    const newSession = await createUserSession(userId, email);
    const newSessionRow = await ownerPool.query<{ token: string }>(
      "SELECT token FROM auth.sessions WHERE id = $1",
      [newSession.session.id],
    );
    expect(newSessionRow.rows[0].token).toBe(
      digestAuthToken(newSession.token),
    );
    expect(newSessionRow.rows[0].token).not.toBe(newSession.token);
    await expect(getUserFromToken(newSession.token)).resolves.toMatchObject({
      id: userId,
      email,
    });

    const expiredToken = await generateJWT(userId, email);
    await ownerPool.query(
      `INSERT INTO auth.sessions (user_id, token, expires_at, created_at)
       VALUES ($1, $2, NOW() - INTERVAL '1 minute', NOW() - INTERVAL '2 minutes')`,
      [userId, digestAuthToken(expiredToken)],
    );
    await expect(getUserFromToken(expiredToken)).resolves.toBeNull();

    await signOut(rawToken);
    await expect(getUserFromToken(rawToken)).resolves.toBeNull();
    const revokedSession = await ownerPool.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM auth.sessions WHERE id = $1",
      [sessionId],
    );
    expect(revokedSession.rows[0].count).toBe(0);
    const cascadedViewReference = await ownerPool.query<{ count: number }>(
      `SELECT count(*)::integer AS count
       FROM public.resource_view_sessions
       WHERE resource_id = $1 AND session_id = $2`,
      [candidateResourceId, sessionId],
    );
    expect(cascadedViewReference.rows[0].count).toBe(0);
    await signOut(newSession.token);
  });
});
