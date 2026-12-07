/** @jest-environment node */

import { NextRequest } from "next/server";

const mockVerifyPreviewToken = jest.fn();
const mockGetUserFromToken = jest.fn();

jest.mock("@/lib/preview/session", () => ({
  PREVIEW_COOKIE_NAME: "campusconnect_preview",
  verifyPreviewToken: (...args: unknown[]) => mockVerifyPreviewToken(...args),
}));
jest.mock("@/lib/auth/self-hosted", () => ({
  getUserFromToken: (...args: unknown[]) => mockGetUserFromToken(...args),
}));
jest.mock("@/lib/database/client", () => ({ query: jest.fn() }));

import {
  ForbiddenError,
  requireAuth,
  UnauthorizedError,
} from "@/lib/auth/middleware";

describe("preview session API boundary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("never falls through to a real admin session while preview is active", async () => {
    mockVerifyPreviewToken.mockResolvedValue({
      id: "33333333-3333-4333-8333-333333333333",
      role: "admin",
    });
    const request = new NextRequest("http://localhost/api/admin/users", {
      headers: {
        cookie:
          "campusconnect_preview=signed-preview; campusconnect_session=real-admin-session",
      },
    });

    await expect(requireAuth(request)).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockGetUserFromToken).not.toHaveBeenCalled();
  });

  it("fails closed for an invalid preview cookie even when a real session exists", async () => {
    mockVerifyPreviewToken.mockResolvedValue(null);
    const request = new NextRequest("http://localhost/api/admin/users", {
      headers: {
        cookie:
          "campusconnect_preview=invalid; campusconnect_session=real-admin-session",
      },
    });

    await expect(requireAuth(request)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(mockGetUserFromToken).not.toHaveBeenCalled();
  });

  it("continues to authenticate normally after preview has been exited", async () => {
    mockGetUserFromToken.mockResolvedValue({
      id: "real-admin-id",
      email: "admin@example.test",
    });
    const request = new NextRequest("http://localhost/api/admin/users", {
      headers: { cookie: "campusconnect_session=real-admin-session" },
    });

    await expect(requireAuth(request)).resolves.toMatchObject({
      id: "real-admin-id",
    });
  });
});
