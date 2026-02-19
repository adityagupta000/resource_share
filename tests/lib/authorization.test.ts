/**
 * Unit Tests: lib/authorization.ts
 * Tests for IDOR prevention, UUID validation, and ownership verification
 */
import {
  AuthorizationError,
  ResourceNotFoundError,
  validateUUID,
  verifyResourceOwnership,
  verifyAssignmentOwnership,
  verifyLostItemOwnership,
  verifyFeedbackOwnership,
  verifyAdminRole,
  verifyResourceOwnershipOrAdmin,
  verifyFeedbackAccess,
  authorizeResourceAccess,
} from "@/lib/authorization";

// ============================================
// Helper to create mock Supabase client
// ============================================
function createMockSupabase(overrides: Record<string, any> = {}) {
  const defaultChain = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: null, error: null }),
    ...overrides,
  };

  return {
    from: jest.fn(() => defaultChain),
    _chain: defaultChain,
  } as any;
}

// ============================================
// Error classes
// ============================================
describe("AuthorizationError", () => {
  it("should create error with default message", () => {
    const err = new AuthorizationError();
    expect(err.message).toBe("Access denied");
    expect(err.name).toBe("AuthorizationError");
    expect(err).toBeInstanceOf(Error);
  });

  it("should create error with custom message", () => {
    const err = new AuthorizationError("Custom message");
    expect(err.message).toBe("Custom message");
  });
});

describe("ResourceNotFoundError", () => {
  it("should create error with default message", () => {
    const err = new ResourceNotFoundError();
    expect(err.message).toBe("Resource not found");
    expect(err.name).toBe("ResourceNotFoundError");
    expect(err).toBeInstanceOf(Error);
  });

  it("should create error with custom message", () => {
    const err = new ResourceNotFoundError("Item missing");
    expect(err.message).toBe("Item missing");
  });
});

// ============================================
// validateUUID
// ============================================
describe("validateUUID", () => {
  it("should accept valid UUID v4", () => {
    expect(() =>
      validateUUID("123e4567-e89b-12d3-a456-426614174000"),
    ).not.toThrow();
  });

  it("should accept lowercase UUIDs", () => {
    expect(() =>
      validateUUID("a1b2c3d4-e5f6-7890-abcd-ef1234567890"),
    ).not.toThrow();
  });

  it("should accept uppercase UUIDs", () => {
    expect(() =>
      validateUUID("A1B2C3D4-E5F6-7890-ABCD-EF1234567890"),
    ).not.toThrow();
  });

  it("should reject empty string", () => {
    expect(() => validateUUID("")).toThrow(AuthorizationError);
  });

  it("should reject non-UUID strings", () => {
    expect(() => validateUUID("not-a-uuid")).toThrow(AuthorizationError);
    expect(() => validateUUID("12345")).toThrow(AuthorizationError);
  });

  it("should reject UUID-like SQL injection", () => {
    expect(() =>
      validateUUID("123e4567-e89b-12d3-a456-426614174000' OR 1=1--"),
    ).toThrow(AuthorizationError);
  });

  it("should reject UUID with extra characters", () => {
    expect(() => validateUUID("123e4567-e89b-12d3-a456-426614174000X")).toThrow(
      AuthorizationError,
    );
  });

  it("should reject UUID with wrong segment lengths", () => {
    expect(() => validateUUID("123-456-789-012-345")).toThrow(
      AuthorizationError,
    );
  });
});

// ============================================
// verifyResourceOwnership
// ============================================
describe("verifyResourceOwnership", () => {
  const userId = "user-123";
  const resourceId = "res-456";

  it("should pass when user owns the resource", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { uploaded_by: userId },
        error: null,
      }),
    });

    await expect(
      verifyResourceOwnership(supabase, userId, resourceId),
    ).resolves.toBeUndefined();
  });

  it("should throw when user doesn't own the resource", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { uploaded_by: "other-user" },
        error: null,
      }),
    });

    await expect(
      verifyResourceOwnership(supabase, userId, resourceId),
    ).rejects.toThrow(AuthorizationError);
  });

  it("should throw when resource doesn't exist", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Not found" },
      }),
    });

    await expect(
      verifyResourceOwnership(supabase, userId, resourceId),
    ).rejects.toThrow(AuthorizationError);
  });

  it("should return consistent error regardless of reason (IDOR protection)", async () => {
    const notOwner = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { uploaded_by: "other" },
        error: null,
      }),
    });
    const notFound = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Not found" },
      }),
    });

    const err1 = await verifyResourceOwnership(
      notOwner,
      userId,
      resourceId,
    ).catch((e) => e);
    const err2 = await verifyResourceOwnership(
      notFound,
      userId,
      resourceId,
    ).catch((e) => e);

    // Same error message to prevent enumeration
    expect(err1.message).toBe(err2.message);
  });
});

// ============================================
// verifyAssignmentOwnership
// ============================================
describe("verifyAssignmentOwnership", () => {
  const userId = "user-123";

  it("should pass when user owns the assignment", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { user_id: userId },
        error: null,
      }),
    });

    await expect(
      verifyAssignmentOwnership(supabase, userId, "assign-1"),
    ).resolves.toBeUndefined();
  });

  it("should throw when user doesn't own the assignment", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { user_id: "other-user" },
        error: null,
      }),
    });

    await expect(
      verifyAssignmentOwnership(supabase, userId, "assign-1"),
    ).rejects.toThrow(AuthorizationError);
  });
});

// ============================================
// verifyLostItemOwnership
// ============================================
describe("verifyLostItemOwnership", () => {
  const userId = "user-123";

  it("should pass when user owns the item", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { user_id: userId },
        error: null,
      }),
    });

    await expect(
      verifyLostItemOwnership(supabase, userId, "item-1"),
    ).resolves.toBeUndefined();
  });

  it("should throw when user doesn't own the item", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { user_id: "other-user" },
        error: null,
      }),
    });

    await expect(
      verifyLostItemOwnership(supabase, userId, "item-1"),
    ).rejects.toThrow(AuthorizationError);
  });
});

// ============================================
// verifyFeedbackOwnership
// ============================================
describe("verifyFeedbackOwnership", () => {
  const userId = "user-123";

  it("should pass when user owns the feedback", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { user_id: userId },
        error: null,
      }),
    });

    await expect(
      verifyFeedbackOwnership(supabase, userId, "fb-1"),
    ).resolves.toBeUndefined();
  });

  it("should throw for non-owner", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { user_id: "other-user" },
        error: null,
      }),
    });

    await expect(
      verifyFeedbackOwnership(supabase, userId, "fb-1"),
    ).rejects.toThrow(AuthorizationError);
  });
});

// ============================================
// verifyAdminRole
// ============================================
describe("verifyAdminRole", () => {
  it("should pass for admin users", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { role: "admin" },
        error: null,
      }),
    });

    await expect(verifyAdminRole(supabase, "user-1")).resolves.toBeUndefined();
  });

  it("should pass for moderator users", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { role: "moderator" },
        error: null,
      }),
    });

    await expect(verifyAdminRole(supabase, "user-1")).resolves.toBeUndefined();
  });

  it("should throw for student users", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { role: "student" },
        error: null,
      }),
    });

    await expect(verifyAdminRole(supabase, "user-1")).rejects.toThrow(
      AuthorizationError,
    );
    await expect(verifyAdminRole(supabase, "user-1")).rejects.toThrow(
      "Administrator access required",
    );
  });

  it("should throw when profile not found", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Not found" },
      }),
    });

    await expect(verifyAdminRole(supabase, "user-1")).rejects.toThrow(
      AuthorizationError,
    );
  });
});

// ============================================
// verifyResourceOwnershipOrAdmin
// ============================================
describe("verifyResourceOwnershipOrAdmin", () => {
  const userId = "user-123";
  const resourceId = "res-456";

  it("should pass for resource owner (even if not admin)", async () => {
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(),
    };
    // First call: resource query (returns owner)
    // Second call: profile query (returns student)
    chain.single
      .mockResolvedValueOnce({ data: { uploaded_by: userId }, error: null })
      .mockResolvedValueOnce({ data: { role: "student" }, error: null });

    const supabase = { from: jest.fn(() => chain) } as any;

    await expect(
      verifyResourceOwnershipOrAdmin(supabase, userId, resourceId),
    ).resolves.toBeUndefined();
  });

  it("should pass for admin (even if not owner)", async () => {
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(),
    };
    chain.single
      .mockResolvedValueOnce({
        data: { uploaded_by: "other-user" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { role: "admin" }, error: null });

    const supabase = { from: jest.fn(() => chain) } as any;

    await expect(
      verifyResourceOwnershipOrAdmin(supabase, userId, resourceId),
    ).resolves.toBeUndefined();
  });

  it("should throw for non-owner non-admin", async () => {
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(),
    };
    chain.single
      .mockResolvedValueOnce({
        data: { uploaded_by: "other-user" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { role: "student" }, error: null });

    const supabase = { from: jest.fn(() => chain) } as any;

    await expect(
      verifyResourceOwnershipOrAdmin(supabase, userId, resourceId),
    ).rejects.toThrow(AuthorizationError);
  });
});

// ============================================
// verifyFeedbackAccess
// ============================================
describe("verifyFeedbackAccess", () => {
  const userId = "user-123";

  it("should pass for feedback owner", async () => {
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(),
    };
    chain.single
      .mockResolvedValueOnce({ data: { user_id: userId }, error: null })
      .mockResolvedValueOnce({ data: { role: "student" }, error: null });

    const supabase = { from: jest.fn(() => chain) } as any;

    await expect(
      verifyFeedbackAccess(supabase, userId, "fb-1"),
    ).resolves.toBeUndefined();
  });

  it("should pass for admin viewing any feedback", async () => {
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(),
    };
    chain.single
      .mockResolvedValueOnce({ data: { user_id: "other" }, error: null })
      .mockResolvedValueOnce({ data: { role: "admin" }, error: null });

    const supabase = { from: jest.fn(() => chain) } as any;

    await expect(
      verifyFeedbackAccess(supabase, userId, "fb-1"),
    ).resolves.toBeUndefined();
  });

  it("should throw for non-owner non-admin", async () => {
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(),
    };
    chain.single
      .mockResolvedValueOnce({ data: { user_id: "other" }, error: null })
      .mockResolvedValueOnce({ data: { role: "student" }, error: null });

    const supabase = { from: jest.fn(() => chain) } as any;

    await expect(
      verifyFeedbackAccess(supabase, userId, "fb-1"),
    ).rejects.toThrow(AuthorizationError);
  });
});

// ============================================
// authorizeResourceAccess
// ============================================
describe("authorizeResourceAccess", () => {
  const userId = "user-123";
  const validUUID = "123e4567-e89b-12d3-a456-426614174000";

  it("should validate UUID format first", async () => {
    const supabase = createMockSupabase();

    await expect(
      authorizeResourceAccess(supabase, userId, "bad-uuid"),
    ).rejects.toThrow(AuthorizationError);
    await expect(
      authorizeResourceAccess(supabase, userId, "bad-uuid"),
    ).rejects.toThrow("Invalid resource identifier");
  });

  it("should check ownership when requireOwnership=true", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { uploaded_by: userId },
        error: null,
      }),
    });

    await expect(
      authorizeResourceAccess(supabase, userId, validUUID, true),
    ).resolves.toBeUndefined();
  });

  it("should just check existence when requireOwnership=false", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: { id: validUUID },
        error: null,
      }),
    });

    await expect(
      authorizeResourceAccess(supabase, userId, validUUID, false),
    ).resolves.toBeUndefined();
  });

  it("should throw ResourceNotFoundError when resource not found and ownership not required", async () => {
    const supabase = createMockSupabase({
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Not found" },
      }),
    });

    await expect(
      authorizeResourceAccess(supabase, userId, validUUID, false),
    ).rejects.toThrow(ResourceNotFoundError);
  });
});
