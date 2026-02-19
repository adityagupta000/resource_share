/**
 * Smoke Tests - Build Verification Testing
 * Critical path verification to ensure core functionality works
 * These tests should run quickly and catch major breakages
 */

import { NextRequest, NextResponse } from "next/server";

// ============================================
// Application Health & Configuration
// ============================================
describe("Smoke: Application Health", () => {
  it("should have required environment variables defined", () => {
    // These are validated in lib/env.ts but we'll check runtime availability
    expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toBeDefined();
    expect(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBeDefined();
  });

  it("should export all required sanitization functions", () => {
    const {
      escapeLikePattern,
      sanitizeSearchQuery,
      validateCategory,
      sanitizeInteger,
      validateEnum,
      sanitizeFileName,
      isValidInternalRedirect,
    } = require("@/lib/sanitize");

    expect(typeof escapeLikePattern).toBe("function");
    expect(typeof sanitizeSearchQuery).toBe("function");
    expect(typeof validateCategory).toBe("function");
    expect(typeof sanitizeInteger).toBe("function");
    expect(typeof validateEnum).toBe("function");
    expect(typeof sanitizeFileName).toBe("function");
    expect(typeof isValidInternalRedirect).toBe("function");
  });

  it("should export all required validation schemas", () => {
    const {
      signUpSchema,
      createResourceSchema,
      createAssignmentSchema,
      createClaimSchema,
      validateData,
      safeValidate,
    } = require("@/lib/validation");

    expect(signUpSchema).toBeDefined();
    expect(createResourceSchema).toBeDefined();
    expect(createAssignmentSchema).toBeDefined();
    expect(createClaimSchema).toBeDefined();
    expect(typeof validateData).toBe("function");
    expect(typeof safeValidate).toBe("function");
  });

  it("should export all required authorization functions", () => {
    const {
      validateUUID,
      verifyResourceOwnership,
      verifyAssignmentOwnership,
      verifyLostItemOwnership,
      verifyAdminRole,
      AuthorizationError,
      ResourceNotFoundError,
    } = require("@/lib/authorization");

    expect(typeof validateUUID).toBe("function");
    expect(typeof verifyResourceOwnership).toBe("function");
    expect(typeof verifyAssignmentOwnership).toBe("function");
    expect(typeof verifyLostItemOwnership).toBe("function");
    expect(typeof verifyAdminRole).toBe("function");
    expect(AuthorizationError).toBeDefined();
    expect(ResourceNotFoundError).toBeDefined();
  });

  it("should export all required file validation functions", () => {
    const {
      validateFileType,
      validateFileSize,
      verifyFileSignature,
      scanForMaliciousContent,
      generateSafeFilePath,
    } = require("@/lib/file-validation");

    expect(typeof validateFileType).toBe("function");
    expect(typeof validateFileSize).toBe("function");
    expect(typeof verifyFileSignature).toBe("function");
    expect(typeof scanForMaliciousContent).toBe("function");
    expect(typeof generateSafeFilePath).toBe("function");
  });
});

// ============================================
// Critical Security Functions
// ============================================
describe("Smoke: Critical Security Functions", () => {
  it("should sanitize malicious input (XSS protection)", () => {
    const { sanitizeSearchQuery } = require("@/lib/sanitize");

    const result = sanitizeSearchQuery("<script>alert('xss')</script>");
    expect(result).not.toContain("<script>");
    expect(result).not.toContain("alert");
  });

  it("should validate UUID format (IDOR protection)", () => {
    const { validateUUID } = require("@/lib/authorization");

    expect(() => validateUUID("invalid-uuid")).toThrow();
    expect(() =>
      validateUUID("123e4567-e89b-12d3-a456-426614174000"),
    ).not.toThrow();
  });

  it("should validate file types (upload security)", () => {
    const { validateFileType } = require("@/lib/file-validation");

    const pdfResult = validateFileType(
      "document.pdf",
      "application/pdf",
      "resources",
    );
    expect(pdfResult.valid).toBe(true);

    const exeResult = validateFileType(
      "malware.exe",
      "application/x-msdownload",
      "resources",
    );
    expect(exeResult.valid).toBe(false);
  });

  it("should enforce file size limits", () => {
    const { validateFileSize } = require("@/lib/file-validation");

    const validFile = { size: 10 * 1024 * 1024 }; // 10MB
    const tooLarge = { size: 100 * 1024 * 1024 }; // 100MB

    expect(validateFileSize(validFile.size, 50 * 1024 * 1024).valid).toBe(true);
    expect(validateFileSize(tooLarge.size, 50 * 1024 * 1024).valid).toBe(false);
  });

  it("should escape SQL LIKE patterns", () => {
    const { escapeLikePattern } = require("@/lib/sanitize");

    expect(escapeLikePattern("100%")).toBe("100\\%");
    expect(escapeLikePattern("_test_")).toBe("\\_test\\_");
  });
});

// ============================================
// Critical Data Validation
// ============================================
describe("Smoke: Critical Data Validation", () => {
  it("should validate signup data correctly", () => {
    const { signUpSchema } = require("@/lib/validation");

    const validData = {
      email: "test@example.com",
      password: "StrongPass123!",
      repeatPassword: "StrongPass123!",
      name: "John Doe",
      roll_number: "2021CS001",
      semester: 5,
      branch: "CSE",
    };

    const result = signUpSchema.safeParse(validData);
    expect(result.success).toBe(true);
  });

  it("should reject weak passwords", () => {
    const { signUpSchema } = require("@/lib/validation");

    const weakPassword = {
      email: "test@example.com",
      password: "weak",
      repeatPassword: "weak",
      name: "John Doe",
      roll_number: "2021CS001",
      semester: 5,
      branch: "CSE",
    };

    const result = signUpSchema.safeParse(weakPassword);
    expect(result.success).toBe(false);
  });

  it("should validate resource creation data", () => {
    const { createResourceSchema } = require("@/lib/validation");

    const validResource = {
      title: "Data Structures Notes",
      subject: "Computer Science",
      category: "notes",
      file_url: "https://example.com/file.pdf",
      file_name: "ds-notes.pdf",
      file_size: 1024000,
      file_type: "application/pdf",
      semester: 3,
      branch: "CSE",
    };

    const result = createResourceSchema.safeParse(validResource);
    expect(result.success).toBe(true);
  });

  it("should validate assignment creation data", () => {
    const { createAssignmentSchema } = require("@/lib/validation");

    const validAssignment = {
      title: "Math Assignment 1",
      description: "Solve problems 1-10",
      due_date: new Date("2026-03-01").toISOString(),
      priority: "high",
      status: "pending",
    };

    const result = createAssignmentSchema.safeParse(validAssignment);
    expect(result.success).toBe(true);
  });
});

// ============================================
// Rate Limiting
// ============================================
describe("Smoke: Rate Limiting", () => {
  it("should enforce rate limits", async () => {
    const { RateLimiter } = require("@/lib/rate-limit");

    const limiter = new RateLimiter({
      interval: 60000,
      uniqueTokenPerInterval: 100,
    });
    const identifier = "test-user-ip";

    const result1 = await limiter.check(identifier, 2);
    expect(result1.success).toBe(true);

    const result2 = await limiter.check(identifier, 2);
    expect(result2.success).toBe(true);

    const result3 = await limiter.check(identifier, 2);
    expect(result3.success).toBe(false); // Third request blocked
  });

  it("should allow requests after reset", async () => {
    const { RateLimiter } = require("@/lib/rate-limit");

    const limiter = new RateLimiter({
      interval: 100,
      uniqueTokenPerInterval: 100,
    });
    const identifier = "test-reset";

    await limiter.check(identifier, 2);
    await limiter.check(identifier, 2);
    const blockedResult = await limiter.check(identifier, 2);
    expect(blockedResult.success).toBe(false);

    // Wait for window to reset
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 150);
    });

    const resetResult = await limiter.check(identifier, 2);
    expect(resetResult.success).toBe(true); // Should work after reset
  });
});

// ============================================
// Cache Configuration
// ============================================
describe("Smoke: Cache Tags", () => {
  it("should export all cache tags", () => {
    const { CACHE_TAGS } = require("@/lib/cache");

    expect(CACHE_TAGS.RESOURCES).toBe("resources");
    expect(CACHE_TAGS.ASSIGNMENTS).toBe("assignments");
    expect(CACHE_TAGS.LOST_ITEMS).toBe("lost_items");
    expect(CACHE_TAGS.FEEDBACK).toBe("feedback");
    expect(CACHE_TAGS.PROFILES).toBe("profiles");
    expect(CACHE_TAGS.RATINGS).toBe("ratings");
    expect(CACHE_TAGS.CLAIMS).toBe("claims");
    expect(CACHE_TAGS.MESSAGES).toBe("messages");
  });
});

// ============================================
// Type Exports
// ============================================
describe("Smoke: Type Definitions", () => {
  it("should export all required types", () => {
    const types = require("@/lib/types");

    expect(types).toBeDefined();
    // Types are only available at compile time, this ensures the module loads
  });
});

// ============================================
// Build Verification
// ============================================
describe("Smoke: Build Verification", () => {
  it("should successfully import all critical modules", () => {
    expect(() => require("@/lib/sanitize")).not.toThrow();
    expect(() => require("@/lib/validation")).not.toThrow();
    expect(() => require("@/lib/authorization")).not.toThrow();
    expect(() => require("@/lib/file-validation")).not.toThrow();
    expect(() => require("@/lib/rate-limit")).not.toThrow();
    expect(() => require("@/lib/cache")).not.toThrow();
    expect(() => require("@/lib/types")).not.toThrow();
  });

  it("should have all constants defined", () => {
    const {
      RESOURCE_CATEGORIES,
      ASSIGNMENT_PRIORITIES,
      ASSIGNMENT_STATUSES,
      FEEDBACK_TYPES,
      FEEDBACK_STATUSES,
      LOST_ITEM_STATUSES,
      BRANCHES,
    } = require("@/lib/sanitize");

    expect(RESOURCE_CATEGORIES).toHaveLength(4);
    expect(ASSIGNMENT_PRIORITIES).toHaveLength(3);
    expect(ASSIGNMENT_STATUSES).toHaveLength(3);
    expect(FEEDBACK_TYPES).toHaveLength(4);
    expect(FEEDBACK_STATUSES).toHaveLength(4);
    expect(LOST_ITEM_STATUSES).toHaveLength(3);
    expect(BRANCHES).toHaveLength(8);
  });
});

// ============================================
// Component Exports
// ============================================
describe("Smoke: Component Availability", () => {
  it("should export DeleteConfirmationDialog component", () => {
    const {
      DeleteConfirmationDialog,
    } = require("@/components/delete-confirmation-dialog");
    expect(DeleteConfirmationDialog).toBeDefined();
  });

  it("should export ThemeToggle component", () => {
    const { ThemeToggle } = require("@/components/theme-toggle");
    expect(ThemeToggle).toBeDefined();
  });

  it("should export Pagination component", () => {
    const { Pagination } = require("@/components/pagination");
    expect(Pagination).toBeDefined();
  });
});

// ============================================
// Critical Path: Authentication Flow
// ============================================
describe("Smoke: Authentication Critical Path", () => {
  it("should validate login credentials", () => {
    const { z } = require("zod");

    const loginSchema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });

    const validLogin = {
      email: "user@example.com",
      password: "password123",
    };

    const result = loginSchema.safeParse(validLogin);
    expect(result.success).toBe(true);
  });

  it("should validate signup credentials", () => {
    const { signUpSchema } = require("@/lib/validation");

    const validSignup = {
      email: "newuser@example.com",
      password: "StrongPass123!",
      repeatPassword: "StrongPass123!",
      name: "New User",
      roll_number: "2026CS999",
      semester: 1,
      branch: "CSE",
    };

    const result = signUpSchema.safeParse(validSignup);
    expect(result.success).toBe(true);
  });
});

// ============================================
// Critical Path: Resource Management
// ============================================
describe("Smoke: Resource Management Critical Path", () => {
  it("should validate resource categories", () => {
    const { RESOURCE_CATEGORIES, validateCategory } = require("@/lib/sanitize");

    expect(validateCategory("notes", RESOURCE_CATEGORIES)).toBe("notes");
    expect(validateCategory("pyq", RESOURCE_CATEGORIES)).toBe("pyq");
    expect(validateCategory("books", RESOURCE_CATEGORIES)).toBe("books");
    expect(validateCategory("invalid", RESOURCE_CATEGORIES)).toBeNull();
  });

  it("should validate semester range", () => {
    const { sanitizeInteger } = require("@/lib/sanitize");

    expect(sanitizeInteger("1", 1, 8)).toBe(1);
    expect(sanitizeInteger("8", 1, 8)).toBe(8);
    expect(sanitizeInteger("0", 1, 8)).toBeNull();
    expect(sanitizeInteger("9", 1, 8)).toBeNull();
  });
});

// ============================================
// Error Handling
// ============================================
describe("Smoke: Error Handling", () => {
  it("should create AuthorizationError correctly", () => {
    const { AuthorizationError } = require("@/lib/authorization");

    const error = new AuthorizationError("Access denied");
    expect(error.message).toBe("Access denied");
    expect(error.name).toBe("AuthorizationError");
  });

  it("should create ResourceNotFoundError correctly", () => {
    const { ResourceNotFoundError } = require("@/lib/authorization");

    const error = new ResourceNotFoundError("Resource not found");
    expect(error.message).toBe("Resource not found");
    expect(error.name).toBe("ResourceNotFoundError");
  });
});
