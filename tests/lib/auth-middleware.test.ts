jest.mock("@/lib/auth/self-hosted", () => ({
  getUserFromToken: jest.fn(),
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

import { NextRequest, NextResponse } from "next/server";
import * as selfHostedAuth from "@/lib/auth/self-hosted";
import * as database from "@/lib/database/client";
import {
  ForbiddenError,
  requireAuth,
  requireRole,
  setSessionCookie,
  UnauthorizedError,
} from "@/lib/auth/middleware";

const mockGetUserFromToken = jest.mocked(selfHostedAuth.getUserFromToken);
const mockQuery = jest.mocked(database.query);

function createRequest(token?: string): NextRequest {
  const request = new NextRequest("http://localhost/api/private", {
    headers: {
      "x-user-id": "admin-user",
      "x-user-email": "admin@example.test",
    },
  });

  Object.defineProperty(request, "cookies", {
    value: {
      get: (name: string) =>
        name === "campusconnect_session" && token ? { value: token } : undefined,
    },
  });

  return request;
}

describe("requireAuth", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not accept caller identity headers without a session cookie", async () => {
    await expect(requireAuth(createRequest())).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(mockGetUserFromToken).not.toHaveBeenCalled();
  });

  it("uses the validated session identity instead of forged identity headers", async () => {
    mockGetUserFromToken.mockResolvedValue({
      id: "ordinary-user",
      email: "user@example.test",
      email_confirmed_at: null,
      created_at: new Date(),
      updated_at: new Date(),
      last_sign_in_at: null,
      raw_user_meta_data: {},
    });

    await expect(requireAuth(createRequest("valid-session"))).resolves.toEqual({
      id: "ordinary-user",
      email: "user@example.test",
    });
  });

  describe("setSessionCookie", () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousSecureSetting = process.env.SESSION_COOKIE_SECURE;
    const previousSameSiteSetting = process.env.SESSION_COOKIE_SAMESITE;

    afterEach(() => {
      if (previousNodeEnv === undefined) {
        Reflect.deleteProperty(process.env, "NODE_ENV");
      } else {
        Reflect.set(process.env, "NODE_ENV", previousNodeEnv);
      }
      if (previousSecureSetting === undefined) {
        Reflect.deleteProperty(process.env, "SESSION_COOKIE_SECURE");
      } else {
        Reflect.set(process.env, "SESSION_COOKIE_SECURE", previousSecureSetting);
      }
      if (previousSameSiteSetting === undefined) {
        Reflect.deleteProperty(process.env, "SESSION_COOKIE_SAMESITE");
      } else {
        Reflect.set(process.env, "SESSION_COOKIE_SAMESITE", previousSameSiteSetting);
      }
    });

    it("supports local Compose HTTP when its production runtime explicitly opts out", () => {
      Reflect.set(process.env, "NODE_ENV", "production");
      Reflect.set(process.env, "SESSION_COOKIE_SECURE", "false");
      Reflect.deleteProperty(process.env, "SESSION_COOKIE_SAMESITE");
      const response = NextResponse.redirect("http://localhost/dashboard", 303);

      setSessionCookie(response, "synthetic-session", 60);

      const cookie = response.cookies.get("campusconnect_session");
      expect(cookie).toMatchObject({
        value: "synthetic-session",
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
        maxAge: 60,
      });
      expect(cookie?.domain).toBeUndefined();
      expect(response.headers.get("set-cookie")).not.toMatch(/;\s*secure(?:;|$)/i);
    });

    it("keeps local HTTP development usable without an override", () => {
      Reflect.set(process.env, "NODE_ENV", "development");
      Reflect.deleteProperty(process.env, "SESSION_COOKIE_SECURE");
      const response = NextResponse.redirect("http://localhost/dashboard", 303);

      setSessionCookie(response, "synthetic-session", 60);

      const cookie = response.cookies.get("campusconnect_session");
      expect(cookie).toMatchObject({
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/",
        maxAge: 60,
      });
    });

    it("sets HTTPS production attributes and expires no later than the JWT", () => {
      Reflect.set(process.env, "NODE_ENV", "production");
      Reflect.set(process.env, "SESSION_COOKIE_SECURE", "true");
      Reflect.set(process.env, "SESSION_COOKIE_SAMESITE", "lax");
      const response = NextResponse.redirect("https://demo.example.test/dashboard", 303);
      const jwtExpiry = Math.floor(Date.now() / 1000) + 120;
      const encodedPayload = Buffer.from(
        JSON.stringify({ exp: jwtExpiry }),
      ).toString("base64url");

      setSessionCookie(
        response,
        `header.${encodedPayload}.signature`,
      );

      const cookie = response.cookies.get("campusconnect_session");
      expect(cookie).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
      });
      expect(cookie?.domain).toBeUndefined();
      expect(cookie?.maxAge).toBeGreaterThan(0);
      expect(cookie?.maxAge).toBeLessThanOrEqual(120);
      const cookieExpiry =
        cookie?.expires instanceof Date ? cookie.expires.getTime() : cookie?.expires;
      expect(typeof cookieExpiry).toBe("number");
      expect(
        Math.abs(Number(cookieExpiry) - jwtExpiry * 1000),
      ).toBeLessThan(1500);
      expect(response.headers.get("set-cookie")).toMatch(/;\s*secure(?:;|$)/i);
    });

    it("defaults production cookies to Secure when the deployment flag is absent", () => {
      Reflect.set(process.env, "NODE_ENV", "production");
      Reflect.deleteProperty(process.env, "SESSION_COOKIE_SECURE");
      const response = NextResponse.redirect("https://demo.example.test/dashboard", 303);

      setSessionCookie(response, "synthetic-session", 60);

      expect(response.cookies.get("campusconnect_session")?.secure).toBe(true);
    });
  });

  it("rejects a token whose session is revoked or invalid", async () => {
    mockGetUserFromToken.mockResolvedValue(null);

    await expect(requireAuth(createRequest("revoked-session"))).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it("uses the database role and ignores forged role identity headers", async () => {
    mockGetUserFromToken.mockResolvedValue({
      id: "ordinary-user",
      email: "user@example.test",
      email_confirmed_at: null,
      created_at: new Date(),
      updated_at: new Date(),
      last_sign_in_at: null,
      raw_user_meta_data: {},
    });
    mockQuery.mockResolvedValue({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [{ role: "student" }],
    });

    await expect(
      requireRole(createRequest("valid-session"), ["admin", "moderator"]),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("returns an allowed role only after database validation", async () => {
    mockGetUserFromToken.mockResolvedValue({
      id: "admin-user",
      email: "admin@example.test",
      email_confirmed_at: null,
      created_at: new Date(),
      updated_at: new Date(),
      last_sign_in_at: null,
      raw_user_meta_data: {},
    });
    mockQuery.mockResolvedValue({
      command: "SELECT",
      rowCount: 1,
      oid: 0,
      fields: [],
      rows: [{ role: "admin" }],
    });

    await expect(
      requireRole(createRequest("valid-session"), ["admin", "moderator"]),
    ).resolves.toMatchObject({
      id: "admin-user",
      role: "admin",
    });
  });
});
