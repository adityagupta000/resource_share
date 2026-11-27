/** @jest-environment node */

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
  transaction: jest.fn(),
}));

jest.mock("@/lib/security/csrf-tokens", () => ({
  generateCSRFTokens: jest.fn(),
}));

jest.mock("@/lib/security/headers", () => ({
  setSecurityHeaders: jest.fn(),
}));

jest.mock("@/lib/logger", () => ({
  logger: {
    performanceMetric: jest.fn(),
    error: jest.fn(),
    securityEvent: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    apiRequest: jest.fn(),
  },
}));

import { SignJWT } from "jose";
import { NextRequest } from "next/server";
import { withAuth } from "@/lib/api-utils";
import { getUserFromToken, generateJWT, signOut, verifyJWT } from "@/lib/auth/self-hosted";
import { JwtConfigurationError, getJwtSecret } from "@/lib/auth/jwt-secret";
import { verifyJWTOnly } from "@/lib/auth/jwt-only";
import { query } from "@/lib/database/client";
import { proxy } from "@/proxy";

const FAKE_VALID_SECRET =
  "9f3c1a7d5e8b2c4f6a0d3e7b1c9f5a2d8e4b6c0f3a7d1e5b9c2f4a8d6e0b3c7f";
const FAKE_OTHER_SECRET =
  "7b2e5d8a1c4f9b3e6d0a2c5f8b1e4d7a9c3f6b0e2d5a8c1f4b7e9d3a6c0f2b5e";
const mockQuery = jest.mocked(query);

function setSecret(value?: string) {
  if (value === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = value;
  }
}

function requestWithToken(
  token?: string,
  url = "http://localhost/api/private",
): NextRequest {
  const request = new NextRequest(url, {
    headers: {
      "x-user-id": "forged-user",
      "x-user-email": "forged@example.test",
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

describe("JWT secret configuration and authentication", () => {
  let originalSecret: string | undefined;

  beforeEach(() => {
    originalSecret = process.env.JWT_SECRET;
    mockQuery.mockReset();
  });

  afterEach(() => {
    setSecret(originalSecret);
    jest.restoreAllMocks();
  });

  it("does not sign tokens or authenticate protected requests when the secret is missing", async () => {
    setSecret();
    await expect(generateJWT("user-1", "user@example.test")).rejects.toBeInstanceOf(
      JwtConfigurationError,
    );
    await expect(verifyJWT("header.payload.signature")).rejects.toBeInstanceOf(
      JwtConfigurationError,
    );

    const configurationErrorLog = jest.spyOn(console, "error").mockImplementation();
    const publicResponse = await proxy(
      requestWithToken(undefined, "http://localhost/auth/login"),
    );
    expect(publicResponse.status).toBe(200);

    const response = await proxy(requestWithToken("header.payload.signature"));

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toMatchObject({
      error: "Authentication service unavailable",
      requestId: expect.any(String),
    });
    expect(response.headers.get("x-request-id")).toBe(body.requestId);
    expect(configurationErrorLog).toHaveBeenCalledWith(
      "JWT authentication configuration error",
      { requestId: expect.any(String) },
    );
    expect(JSON.stringify(configurationErrorLog.mock.calls)).not.toContain(
      "JWT_SECRET",
    );
    configurationErrorLog.mockRestore();
  });

  it("fails closed with a configuration-specific log for an invalid secret", async () => {
    const invalidSecret = "changeme_in_production";
    setSecret(invalidSecret);
    const configurationErrorLog = jest.spyOn(console, "error").mockImplementation();

    await expect(verifyJWTOnly("header.payload.signature")).rejects.toBeInstanceOf(
      JwtConfigurationError,
    );
    const response = await proxy(requestWithToken("header.payload.signature"));

    expect(response.status).toBe(503);
    expect(configurationErrorLog).toHaveBeenCalledWith(
      "JWT authentication configuration error",
      { requestId: expect.any(String) },
    );
    expect(JSON.stringify(configurationErrorLog.mock.calls)).not.toContain(invalidSecret);
    configurationErrorLog.mockRestore();
  });

  it.each(["", "   ", "\t\n"])("rejects empty or whitespace-only secrets", (secret) => {
    setSecret(secret);
    expect(() => getJwtSecret()).toThrow(JwtConfigurationError);
  });

  it("rejects short secrets", () => {
    setSecret("short-secret");
    expect(() => getJwtSecret()).toThrow(JwtConfigurationError);
  });

  it.each([
    "change-me-in-production",
    "changeme_in_production",
    "local_dev_secret_key_change_in_production",
    "local_dev_jwt_secret_change_for_production",
    "replace-me-with-a-random-secret",
  ])("rejects known placeholder secrets", async (secret) => {
    setSecret(secret);
    expect(() => getJwtSecret()).toThrow(JwtConfigurationError);
    await expect(generateJWT("user-1", "user@example.test")).rejects.toBeInstanceOf(
      JwtConfigurationError,
    );
    await expect(verifyJWT("header.payload.signature")).rejects.toBeInstanceOf(
      JwtConfigurationError,
    );
  });

  it("signs and verifies with one configured key in Node and Edge-compatible paths", async () => {
    setSecret(FAKE_VALID_SECRET);

    const token = await generateJWT("user-1", "user@example.test");
    await expect(verifyJWT(token)).resolves.toMatchObject({
      sub: "user-1",
      email: "user@example.test",
    });
    await expect(verifyJWTOnly(token)).resolves.toMatchObject({
      id: "user-1",
      email: "user@example.test",
    });
  });

  it("rejects a token signed with a different secret", async () => {
    setSecret(FAKE_VALID_SECRET);
    const token = await generateJWT("user-1", "user@example.test");
    const verificationErrorLog = jest.spyOn(console, "error").mockImplementation();

    setSecret(FAKE_OTHER_SECRET);
    await expect(verifyJWT(token)).resolves.toBeNull();
    await expect(verifyJWTOnly(token)).resolves.toBeNull();
    verificationErrorLog.mockRestore();
  });

  it("rejects expired JWTs", async () => {
    setSecret(FAKE_VALID_SECRET);
    const expiredToken = await new SignJWT({
      sub: "user-1",
      email: "user@example.test",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
      .sign(getJwtSecret());
    const verificationErrorLog = jest.spyOn(console, "error").mockImplementation();

    await expect(verifyJWT(expiredToken)).resolves.toBeNull();
    await expect(verifyJWTOnly(expiredToken)).resolves.toBeNull();
    verificationErrorLog.mockRestore();
  });

  it("rejects JWTs with missing required claims or a non-HS256 algorithm", async () => {
    setSecret(FAKE_VALID_SECRET);
    const unsignedExpiryToken = await new SignJWT({
      sub: "user-1",
      email: "user@example.test",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .sign(getJwtSecret());
    const missingEmailToken = await new SignJWT({ sub: "user-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(getJwtSecret());
    const wrongAlgorithmToken = await new SignJWT({
      sub: "user-1",
      email: "user@example.test",
    })
      .setProtectedHeader({ alg: "HS384" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(getJwtSecret());

    for (const token of [
      unsignedExpiryToken,
      missingEmailToken,
      wrongAlgorithmToken,
    ]) {
      await expect(verifyJWT(token)).resolves.toBeNull();
      await expect(verifyJWTOnly(token)).resolves.toBeNull();
    }
  });

  it("still requires a valid database session and revokes it on sign-out", async () => {
    setSecret(FAKE_VALID_SECRET);
    const token = await generateJWT("user-1", "user@example.test");
    const session = {
      id: "session-1",
      user_id: "user-1",
      token,
      expires_at: new Date(Date.now() + 60_000),
      created_at: new Date(),
      ip_address: null,
      user_agent: null,
    };
    const user = {
      id: "user-1",
      email: "user@example.test",
      email_confirmed_at: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
      last_sign_in_at: new Date(),
      raw_user_meta_data: {},
    };

    mockQuery.mockResolvedValueOnce({ rows: [session] } as never);
    mockQuery.mockResolvedValueOnce({ rows: [user] } as never);
    await expect(getUserFromToken(token)).resolves.toEqual(user);
    expect(mockQuery).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("user_id = $2"),
      [token, "user-1"],
    );

    mockQuery.mockResolvedValueOnce({ rows: [] } as never);
    await signOut(token);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("DELETE FROM auth.sessions"),
      [token],
    );

    mockQuery.mockResolvedValueOnce({ rows: [] } as never);
    await expect(getUserFromToken(token)).resolves.toBeNull();

    const edgeResponse = await proxy(requestWithToken(token));
    expect(edgeResponse.status).toBe(200);
    mockQuery.mockResolvedValueOnce({ rows: [] } as never);
    const apiResponse = await withAuth(async () => ({ ok: true }), requestWithToken(token));
    expect(apiResponse.status).toBe(401);
  });

  it("does not allow forged identity headers to authenticate without a session cookie", async () => {
    setSecret(FAKE_VALID_SECRET);
    const edgeResponse = await proxy(requestWithToken());
    expect(edgeResponse.status).toBe(401);

    const apiResponse = await withAuth(async () => ({ ok: true }), requestWithToken());
    expect(apiResponse.status).toBe(401);
  });
});
