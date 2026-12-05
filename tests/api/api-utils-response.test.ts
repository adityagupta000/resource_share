jest.mock("@/lib/auth/middleware", () => {
  class UnauthorizedError extends Error {}
  class ForbiddenError extends Error {
    constructor(
      readonly userId: string,
      readonly role: string | null,
    ) {
      super("Forbidden");
    }
  }

  return {
    UnauthorizedError,
    ForbiddenError,
    requireAuth: jest.fn(),
    requireRole: jest.fn(),
  };
});

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

jest.mock("@/lib/rate-limit", () => ({
  apiLimiter: { check: jest.fn() },
}));

jest.mock("@/lib/logger", () => ({
  getSafeErrorCategory: jest.fn(() => "Error"),
  logSafeError: jest.fn(),
  logger: {
    performanceMetric: jest.fn(),
    error: jest.fn(),
    securityEvent: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    apiRequest: jest.fn(),
  },
}));

import { NextRequest, NextResponse } from "next/server";
import {
  ForbiddenError,
  requireAuth,
  requireRole,
} from "@/lib/auth/middleware";
import { withAdminAuth, withAuth } from "@/lib/api-utils";

const mockRequireAuth = jest.mocked(requireAuth);
const mockRequireRole = jest.mocked(requireRole);

describe("withAuth response handling", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      id: "user-b",
      email: "user-b@example.test",
    });
  });

  it("preserves a handler Response status and body", async () => {
    const handlerResponse = NextResponse.json(
      { assignment: { id: "assignment-1" } },
      { status: 201 },
    );

    const response = await withAuth(
      async () => handlerResponse,
      new NextRequest("http://localhost/api/assignments"),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      assignment: { id: "assignment-1" },
    });
  });

  it("serializes ordinary data returned by a handler", async () => {
    const response = await withAuth(
      async () => ({ userId: "user-b" }),
      new NextRequest("http://localhost/api/private"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({ userId: "user-b" });
  });

  it("requires a database-authorized role for admin handlers", async () => {
    mockRequireRole.mockResolvedValue({
      id: "admin-user",
      email: "admin@example.test",
      role: "admin",
    });

    const response = await withAdminAuth(
      async () => ({ ok: true }),
      new NextRequest("http://localhost/api/admin"),
    );

    expect(mockRequireRole).toHaveBeenCalledWith(
      expect.any(NextRequest),
      ["admin", "moderator"],
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each(["student", "moderator"])(
    "returns a non-cacheable 403 for authenticated %s",
    async (role) => {
      mockRequireRole.mockRejectedValue(
        new ForbiddenError(`${role}-user`, role),
      );

      const response = await withAdminAuth(
        async () => ({ ok: true }),
        new NextRequest("http://localhost/api/admin"),
      );

      expect(response.status).toBe(403);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    },
  );
});
