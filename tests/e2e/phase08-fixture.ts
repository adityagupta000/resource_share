import { randomUUID } from "crypto";
import type { Browser, BrowserContext } from "@playwright/test";
import { SignJWT } from "jose";
import { Pool } from "pg";
import { digestAuthToken } from "@/lib/auth/self-hosted";

export const phase08Enabled =
  process.env.PHASE08_DATABASE_E2E === "true" &&
  Boolean(
    process.env.DB_HOST &&
      process.env.DB_NAME &&
      process.env.DB_USER &&
      process.env.DB_PASSWORD &&
      process.env.DB_APP_USER &&
      process.env.DB_APP_PASSWORD &&
      process.env.JWT_SECRET,
  );

export const appBaseURL =
  process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
export const sessionCookieName =
  process.env.SESSION_COOKIE_NAME || "campusconnect_session";

export interface Phase08User {
  id: string;
  email: string;
  name: string;
  role: "student" | "admin" | "moderator";
  token: string;
}

export function createOwnerPool() {
  return new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || "5432"),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
}

export async function createUsers(
  pool: Pool,
  roles: Phase08User["role"][] = ["student"],
): Promise<Phase08User[]> {
  if (!process.env.JWT_SECRET) {
    throw new Error("Phase 08 browser tests require JWT_SECRET.");
  }
  const users: Phase08User[] = [];

  for (const role of roles) {
    const id = randomUUID();
    const email = `phase08-${id}@example.test`;
    const name = `Phase 08 ${role} ${id.slice(0, 8)}`;
    const token = await new SignJWT({ email })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));

    await pool.query(
      `INSERT INTO auth.users
       (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
       VALUES ($1, $2, 'disposable-test-hash', NOW(), $3)`,
      [id, email, JSON.stringify({ name })],
    );
    await pool.query(
      `INSERT INTO auth.sessions (user_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
      [id, digestAuthToken(token)],
    );
    if (role !== "student") {
      await pool.query("UPDATE public.profiles SET role = $1 WHERE id = $2", [
        role,
        id,
      ]);
    }

    users.push({ id, email, name, role, token });
  }

  return users;
}

export async function createUserContext(
  browser: Browser,
  user: Phase08User,
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: appBaseURL });
  const csrfToken = randomUUID();
  await context.addCookies([
    {
      name: sessionCookieName,
      value: user.token,
      domain: "localhost",
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
    {
      name: "csrf_token",
      value: csrfToken,
      domain: "localhost",
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
    {
      name: "csrf_token_value",
      value: csrfToken,
      domain: "localhost",
      path: "/",
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    },
  ]);
  return context;
}

export async function deleteUsers(pool: Pool, users: Phase08User[]) {
  await pool.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [
    users.map((user) => user.id),
  ]);
}
