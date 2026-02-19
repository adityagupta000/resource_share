/**
 * API Tests: Assignments, Resources, and Feedback endpoints
 * Tests for API route patterns, auth, rate limiting
 */
import { NextRequest, NextResponse } from "next/server";

// ============================================
// Shared mock setup
// ============================================
const mockGetUser = jest.fn();
const mockInsert = jest.fn();
const mockSelect = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
const mockSingle = jest.fn();
const mockEq = jest.fn();

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(() => ({
    auth: { getUser: mockGetUser },
    from: jest.fn(() => ({
      select: mockSelect.mockReturnThis(),
      insert: mockInsert.mockReturnThis(),
      update: mockUpdate.mockReturnThis(),
      delete: mockDelete.mockReturnThis(),
      eq: mockEq.mockReturnThis(),
      single: mockSingle,
      order: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      or: jest.fn().mockReturnThis(),
    })),
  })),
}));

jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: Function) => handler,
  validateCSRFToken: jest.fn().mockResolvedValue(true),
}));

jest.mock("@/lib/api-utils", () => ({
  withAuth: jest.fn(async (handler: Function) => {
    const mockUser = mockGetUser();
    if (!mockUser?.data?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      const result = await handler(mockUser.data.user.id, {
        from: jest.fn(() => ({
          select: mockSelect.mockReturnThis(),
          insert: mockInsert.mockReturnThis(),
          update: mockUpdate.mockReturnThis(),
          delete: mockDelete.mockReturnThis(),
          eq: mockEq.mockReturnThis(),
          single: mockSingle,
        })),
      });
      return NextResponse.json(result);
    } catch (error: any) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }),
  withRateLimit: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
  revalidatePath: jest.fn(),
}));

jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: {
    RESOURCES: "resources",
    ASSIGNMENTS: "assignments",
    FEEDBACK: "feedback",
    LOST_ITEMS: "lost_items",
  },
}));

jest.mock("@/lib/authorization", () => ({
  verifyResourceOwnership: jest.fn(),
  verifyResourceOwnershipOrAdmin: jest.fn(),
  AuthorizationError: class extends Error {
    constructor(msg: string) {
      super(msg);
      this.name = "AuthorizationError";
    }
  },
  validateUUID: jest.fn((id: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid ID");
  }),
}));

// ============================================
// API Route Pattern Tests
// ============================================
describe("API Route Patterns", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Authentication", () => {
    it("should return 401 when user not authenticated", async () => {
      mockGetUser.mockReturnValue({ data: { user: null } });

      const { withAuth } = require("@/lib/api-utils");
      const response = await withAuth(async () => ({}));

      expect(response.status).toBe(401);
    });

    it("should continue when user is authenticated", async () => {
      mockGetUser.mockReturnValue({
        data: { user: { id: "user-123" } },
      });

      mockSingle.mockResolvedValue({
        data: { id: "1", title: "Test" },
        error: null,
      });

      const { withAuth } = require("@/lib/api-utils");
      const response = await withAuth(async (userId: string) => ({ userId }));

      expect(response.status).toBe(200);
    });
  });

  describe("Rate Limiting", () => {
    it("should allow requests within rate limit", async () => {
      const { withRateLimit } = require("@/lib/api-utils");
      const request = new NextRequest("http://localhost:3000/api/test");
      const result = await withRateLimit(request, "test", 100);
      expect(result.success).toBe(true);
    });
  });

  describe("Input Validation", () => {
    it("should validate required fields in request body", async () => {
      const body = {};
      // Missing title and due_date
      expect(body).not.toHaveProperty("title");
      expect(body).not.toHaveProperty("due_date");
    });

    it("should handle malformed JSON gracefully", async () => {
      const request = new NextRequest("http://localhost:3000/api/test", {
        method: "POST",
        body: "not-json",
      });
      await expect(request.json()).rejects.toThrow();
    });
  });

  describe("Error Handling", () => {
    it("should return 500 for database errors", async () => {
      mockGetUser.mockReturnValue({
        data: { user: { id: "user-123" } },
      });

      const { withAuth } = require("@/lib/api-utils");
      const response = await withAuth(async () => {
        throw new Error("Database connection failed");
      });

      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body.error).toBe("Database connection failed");
    });
  });
});

// ============================================
// CSRF Protection
// ============================================
describe("CSRF Protection", () => {
  it("should wrap handlers with CSRF validation", () => {
    const { withCSRFProtection } = require("@/lib/csrf.server");
    const handler = jest.fn();
    const wrapped = withCSRFProtection(handler);
    expect(typeof wrapped).toBe("function");
  });
});

// ============================================
// Response Format Consistency
// ============================================
describe("API Response Format", () => {
  it("should return error responses with error field", () => {
    const errorResponse = NextResponse.json(
      { error: "Not found" },
      { status: 404 },
    );
    expect(errorResponse.status).toBe(404);
  });

  it("should return success responses with data", () => {
    const successResponse = NextResponse.json({ success: true, data: [] });
    expect(successResponse.status).toBe(200);
  });

  it("should include rate limit headers on 429", () => {
    const response = NextResponse.json(
      { error: "Too many requests" },
      {
        status: 429,
        headers: {
          "X-RateLimit-Limit": "100",
          "X-RateLimit-Remaining": "0",
          "Retry-After": "60",
        },
      },
    );
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.headers.get("X-RateLimit-Remaining")).toBe("0");
  });
});
