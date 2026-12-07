/** @jest-environment node */

import { NextRequest } from "next/server";

const mockCreatePreviewToken = jest.fn(async (role: unknown) => `signed-${role}`);

jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: unknown) => handler,
}));
jest.mock("@/lib/preview/session", () => ({
  PREVIEW_COOKIE_NAME: "campusconnect_preview",
  createPreviewToken: (role: string) => mockCreatePreviewToken(role),
  isPreviewRole: (value: unknown) =>
    value === "student" || value === "moderator" || value === "admin",
}));

import { POST } from "@/app/api/preview/start/route";

function request(role: unknown) {
  return new NextRequest("http://localhost/api/preview/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
}

describe("POST /api/preview/start", () => {
  it.each(["student", "moderator", "admin"] as const)(
    "issues only the fixed %s preview session",
    async (role) => {
      const response = await POST(request(role));
      const cookie = response.headers.get("set-cookie");

      expect(response.status).toBe(200);
      expect(mockCreatePreviewToken).toHaveBeenCalledWith(role);
      expect(await response.json()).toEqual({ success: true });
      expect(cookie).toContain("campusconnect_preview=");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=lax");
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    },
  );

  it.each(["owner", "superuser", 1, null])(
    "rejects a non-preview role (%p)",
    async (role) => {
      const response = await POST(request(role));

      expect(response.status).toBe(400);
      expect(response.headers.get("set-cookie")).toBeNull();
    },
  );
});
