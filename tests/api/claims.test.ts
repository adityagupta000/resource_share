/**
 * API Tests: Claims endpoint
 * Tests for /api/claims route with CSRF, rate limiting, ownership checks
 */
import { NextRequest } from "next/server";

// Mock all dependencies BEFORE importing the route
const mockGetUser = jest.fn();
const mockFrom = jest.fn();
const mockRateLimit = jest.fn();
const mockCSRFValidation = jest.fn();

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(() => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

jest.mock("@/lib/api-utils", () => ({
  withAuth: jest.fn(),
  withRateLimit: mockRateLimit,
}));

jest.mock("@/lib/csrf.server", () => ({
  withCSRFProtection: (handler: Function) => handler,
  validateCSRFToken: mockCSRFValidation,
}));

jest.mock("next/cache", () => ({
  revalidateTag: jest.fn(),
}));

jest.mock("@/lib/cache", () => ({
  CACHE_TAGS: {
    LOST_ITEMS: "lost_items",
    CLAIMS: "claims",
  },
}));

describe("Claims API", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRateLimit.mockResolvedValue({ success: true });
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-123" } },
    });
  });

  describe("POST /api/claims", () => {
    it("should reject unauthenticated requests (401)", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });
      mockRateLimit.mockResolvedValue({ success: true });

      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({
          item_id: "item-123",
          claim_description: "My item details",
        }),
      });

      const response = await POST(request);
      expect(response.status).toBe(401);
    });

    it("should reject rate-limited requests (429)", async () => {
      mockRateLimit.mockResolvedValue({
        success: false,
        response: new Response(JSON.stringify({ error: "Too many requests" }), {
          status: 429,
        }),
      });

      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({
          item_id: "item-123",
          claim_description: "My item details",
        }),
      });

      const response = await POST(request);
      expect(response.status).toBe(429);
    });

    it("should reject missing required fields (400)", async () => {
      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({ item_id: "item-123" }),
        headers: { "Content-Type": "application/json" },
      });

      const response = await POST(request);
      expect(response.status).toBe(400);
    });

    it("should reject empty claim description (400)", async () => {
      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({
          item_id: "item-123",
          claim_description: "   ",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const response = await POST(request);
      expect(response.status).toBe(400);
    });

    it("should reject claiming own item (403)", async () => {
      // User owns this item
      const selectChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({
          data: { user_id: "user-123" },
          error: null,
        }),
      };
      mockFrom.mockReturnValue(selectChain);

      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({
          item_id: "item-123",
          claim_description: "This is my lost item with my keys",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const response = await POST(request);
      expect(response.status).toBe(403);
      const body = await response.json();
      expect(body.error).toContain("cannot claim your own item");
    });

    it("should reject when item not found (404)", async () => {
      const selectChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({
          data: null,
          error: { message: "Not found" },
        }),
      };
      mockFrom.mockReturnValue(selectChain);

      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({
          item_id: "nonexistent-id",
          claim_description: "This is my lost item with details",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const response = await POST(request);
      expect(response.status).toBe(404);
    });

    it("should create claim successfully (201)", async () => {
      // First call: get item (different owner)
      const selectChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValueOnce({
          data: { user_id: "different-user" },
          error: null,
        }),
      };
      // Second call: insert claim
      const insertChain = {
        select: jest.fn().mockReturnThis(),
        insert: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({
          data: {
            id: "claim-1",
            item_id: "item-123",
            claimer_id: "user-123",
            claim_status: "pending",
          },
          error: null,
        }),
      };
      mockFrom
        .mockReturnValueOnce(selectChain)
        .mockReturnValueOnce(insertChain);

      const { POST } = await import("@/app/api/claims/route");
      const request = new NextRequest("http://localhost:3000/api/claims", {
        method: "POST",
        body: JSON.stringify({
          item_id: "item-123",
          claim_description: "This is my backpack with identifying details",
        }),
        headers: { "Content-Type": "application/json" },
      });

      const response = await POST(request);
      expect(response.status).toBe(201);
    });
  });
});
