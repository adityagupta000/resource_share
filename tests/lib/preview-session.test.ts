/** @jest-environment node */

import { SignJWT } from "jose";

const previewSecret = new Uint8Array(32).fill(7);
jest.mock("@/lib/auth/jwt-secret", () => ({
  getJwtSecret: () => previewSecret,
  JwtConfigurationError: class JwtConfigurationError extends Error {},
}));

import {
  createPreviewToken,
  PREVIEW_USER_IDS,
  verifyPreviewToken,
} from "@/lib/preview/session";

describe("fixed-role preview sessions", () => {
  it.each(["student", "moderator", "admin"] as const)(
    "creates a signed %s persona without accepting a client user id",
    async (role) => {
      const token = await createPreviewToken(role);
      const session = await verifyPreviewToken(token);

      expect(session).toMatchObject({
        id: PREVIEW_USER_IDS[role],
        role,
      });
      expect(session?.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
    },
  );

  it("rejects a signed token that pairs a fixed role with another subject", async () => {
    const token = await new SignJWT({ preview: true, role: "admin" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("00000000-0000-4000-8000-000000000001")
      .setJti("test-id")
      .setIssuedAt()
      .setExpirationTime("2h")
      .sign(previewSecret);

    await expect(verifyPreviewToken(token)).resolves.toBeNull();
  });

  it("rejects invalid and expired tokens", async () => {
    const expiredToken = await new SignJWT({
      preview: true,
      role: "student",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(PREVIEW_USER_IDS.student)
      .setJti("expired-id")
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) - 5)
      .sign(previewSecret);

    await expect(verifyPreviewToken("not-a-token")).resolves.toBeNull();
    await expect(verifyPreviewToken(expiredToken)).resolves.toBeNull();
  });
});
