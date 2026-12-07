import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { getJwtSecret, JwtConfigurationError } from "@/lib/auth/jwt-secret";

export const PREVIEW_COOKIE_NAME = "campusconnect_preview";
export const PREVIEW_ROLES = ["student", "moderator", "admin"] as const;
export type PreviewRole = (typeof PREVIEW_ROLES)[number];

export const PREVIEW_USER_IDS: Record<PreviewRole, string> = {
  student: "11111111-1111-4111-8111-111111111111",
  moderator: "22222222-2222-4222-8222-222222222222",
  admin: "33333333-3333-4333-8333-333333333333",
};

export type PreviewSession = {
  id: string;
  role: PreviewRole;
  expiresAt: number;
};

export function isPreviewRole(value: unknown): value is PreviewRole {
  return (
    typeof value === "string" &&
    PREVIEW_ROLES.includes(value as PreviewRole)
  );
}

export async function createPreviewToken(role: PreviewRole): Promise<string> {
  return new SignJWT({ preview: true, role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(PREVIEW_USER_IDS[role])
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(getJwtSecret());
}

export async function verifyPreviewToken(
  token: string,
): Promise<PreviewSession | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (
      payload.preview !== true ||
      !isPreviewRole(payload.role) ||
      payload.sub !== PREVIEW_USER_IDS[payload.role] ||
      typeof payload.jti !== "string" ||
      typeof payload.iat !== "number" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }

    return {
      id: payload.sub,
      role: payload.role,
      expiresAt: payload.exp,
    };
  } catch (error) {
    if (error instanceof JwtConfigurationError) {
      throw error;
    }
    return null;
  }
}
