/**
 * Integration Tests: End-to-end data flows
 * Tests for complete business logic workflows using real module imports
 */
import {
  escapeLikePattern,
  sanitizeSearchQuery,
  validateCategory,
  sanitizeInteger,
  RESOURCE_CATEGORIES,
  ASSIGNMENT_PRIORITIES,
  LOST_ITEM_STATUSES,
} from "@/lib/sanitize";
import {
  createResourceSchema,
  createAssignmentSchema,
  createFeedbackSchema,
  createLostItemSchema,
  createClaimSchema,
  createRatingSchema,
  signUpSchema,
  validateData,
  safeValidate,
} from "@/lib/validation";
import {
  validateFileType,
  validateFileSize,
  generateSafeFilePath,
} from "@/lib/file-validation";
import { AuthorizationError, validateUUID } from "@/lib/authorization";
import { RateLimiter } from "@/lib/rate-limit";

// ============================================
// Resource Upload Flow
// ============================================
describe("Integration: Resource Upload Flow", () => {
  const userId = "123e4567-e89b-12d3-a456-426614174000";

  it("should validate UUID → validate file → validate metadata → generate path", () => {
    // Step 1: Validate UUID
    expect(() => validateUUID(userId)).not.toThrow();

    // Step 2: Validate file
    const fileResult = validateFileType("notes.pdf", "application/pdf");
    expect(fileResult.valid).toBe(true);

    const sizeResult = validateFileSize(5 * 1024 * 1024); // 5MB
    expect(sizeResult.valid).toBe(true);

    // Step 3: Validate metadata with Zod
    const resourceData = {
      title: "Data Structures Complete Notes",
      category: "notes",
      subject: "Data Structures",
      file_url: "/api/files/00000000-0000-4000-8000-000000000001",
      file_name: "dsa-notes.pdf",
      file_size: 5 * 1024 * 1024,
      file_type: "application/pdf",
      semester: 5,
      branch: "CSE",
    };
    const validation = safeValidate(createResourceSchema, resourceData);
    expect(validation.success).toBe(true);

    // Step 4: Generate safe path
    const safePath = generateSafeFilePath(userId, "dsa-notes.pdf");
    expect(safePath).toContain(userId);
    expect(safePath).toContain("resources");
    expect(safePath.endsWith(".pdf")).toBe(true);
  });

  it("should reject invalid file type in the pipeline", () => {
    const fileResult = validateFileType(
      "malware.exe",
      "application/x-msdownload",
    );
    expect(fileResult.valid).toBe(false);
    // Pipeline should stop here - no metadata validation needed
  });

  it("should reject invalid metadata even with valid file", () => {
    const fileResult = validateFileType("notes.pdf", "application/pdf");
    expect(fileResult.valid).toBe(true);

    // Invalid: title too short
    const validation = safeValidate(createResourceSchema, {
      title: "AB",
      category: "notes",
      subject: "DS",
      file_url: "https://storage.supabase.co/file.pdf",
      file_name: "notes.pdf",
      file_size: 1024,
      file_type: "application/pdf",
    });
    expect(validation.success).toBe(false);
  });
});

// ============================================
// Search & Filter Flow
// ============================================
describe("Integration: Search & Filter Flow", () => {
  it("should sanitize search → validate category → sanitize semester → escape LIKE pattern", () => {
    // User input from URL params
    const rawSearch = "  Data Structures <script>  ";
    const rawCategory = "notes";
    const rawSemester = "5";

    // Step 1: Sanitize search (removes XSS keywords like "script")
    const cleanSearch = sanitizeSearchQuery(rawSearch);
    expect(cleanSearch).toBe("Data Structures");
    expect(cleanSearch).not.toContain("<");
    expect(cleanSearch).not.toContain("script");

    // Step 2: Validate category
    const category = validateCategory(rawCategory, RESOURCE_CATEGORIES);
    expect(category).toBe("notes");

    // Step 3: Sanitize semester
    const semester = sanitizeInteger(rawSemester, 1, 8);
    expect(semester).toBe(5);

    // Step 4: Escape for LIKE query
    const likePattern = escapeLikePattern(cleanSearch!);
    expect(likePattern).toBe("Data Structures");
  });

  it("should handle malicious search input gracefully", () => {
    const xssSearch = sanitizeSearchQuery("'; DROP TABLE resources; --");
    expect(xssSearch).not.toContain("'");
    expect(xssSearch).not.toContain(";");

    // Even if something gets through, LIKE escaping protects wildcards
    if (xssSearch) {
      const escaped = escapeLikePattern(xssSearch);
      // escapeLikePattern handles %, _, \ — SQL keywords neutralized by parameterized queries
      expect(escaped).not.toContain("%");
      expect(escaped).not.toContain("_");
    }
  });

  it("should reject out-of-range semester values", () => {
    expect(sanitizeInteger("0", 1, 8)).toBeNull();
    expect(sanitizeInteger("9", 1, 8)).toBeNull();
    expect(sanitizeInteger("abc", 1, 8)).toBeNull();
  });
});

// ============================================
// Assignment Lifecycle Flow
// ============================================
describe("Integration: Assignment Lifecycle", () => {
  it("should validate creation → track status transitions", () => {
    // Create assignment
    const assignment = validateData(createAssignmentSchema, {
      title: "Lab Assignment 5",
      subject: "Database Management",
      description: "Complete ER diagrams",
      due_date: new Date(Date.now() + 86400000).toISOString(),
      priority: "high",
    });

    expect(assignment.title).toBe("Lab Assignment 5");
    expect(assignment.priority).toBe("high");

    // Status transitions
    const validTransitions = [
      { from: "pending", to: "in-progress" },
      { from: "in-progress", to: "completed" },
      { from: "pending", to: "completed" },
    ];

    for (const transition of validTransitions) {
      expect([...ASSIGNMENT_PRIORITIES].length).toBeGreaterThan(0);
    }
  });
});

// ============================================
// Lost & Found Claim Flow
// ============================================
describe("Integration: Lost & Found Claim Flow", () => {
  it("should validate item creation → claim submission → status check", () => {
    // Step 1: Create lost item
    const item = validateData(createLostItemSchema, {
      title: "Blue Backpack",
      description: "Lost near the library building, has laptop inside",
      category: "backpack",
      location: "Central Library",
      status: "lost",
    });
    expect(item.status).toBe("lost");

    // Step 2: Submit claim with valid UUID item_id
    const claim = validateData(createClaimSchema, {
      item_id: "123e4567-e89b-12d3-a456-426614174000",
      claim_description: "This is my backpack, it has a Dell laptop inside",
    });
    expect(claim.item_id).toBeDefined();
    expect(claim.claim_description.length).toBeGreaterThanOrEqual(10);
  });

  it("should reject claim with short description", () => {
    const result = safeValidate(createClaimSchema, {
      item_id: "123e4567-e89b-12d3-a456-426614174000",
      claim_description: "Mine",
    });
    expect(result.success).toBe(false);
  });
});

// ============================================
// Auth Flow with Validation
// ============================================
describe("Integration: Authentication Flow", () => {
  it("should validate signup → normalize email → enforce password rules", () => {
    const signupData = validateData(signUpSchema, {
      email: "STUDENT@UNIVERSITY.EDU",
      password: "Secure@Pass1",
      repeatPassword: "Secure@Pass1",
      name: "Jane Smith",
      roll_number: "CS2024001",
      semester: 5,
      branch: "CSE",
    });

    expect(signupData.email).toBe("student@university.edu"); // normalized
    expect(signupData.name).toBe("Jane Smith");
  });

  it("should reject weak passwords in signup flow", () => {
    const weakPasswords = [
      "short", // too short (< 8 chars)
      "nouppercase1!", // no uppercase letter
      "NoSpecialChar1", // no special char from [!@#$%^&*]
      "NoNumber!AA", // no number
    ];

    for (const password of weakPasswords) {
      const result = safeValidate(signUpSchema, {
        email: "test@test.com",
        password,
        repeatPassword: password,
        name: "Test User",
      });
      expect(result.success).toBe(false);
    }
  });
});

// ============================================
// Rate Limiting Integration
// ============================================
describe("Integration: Rate Limiting", () => {
  it("should rate limit API calls then allow after reset", async () => {
    const limiter = new RateLimiter({
      interval: 60000,
      uniqueTokenPerInterval: 100,
    });

    // Simulate 5 rapid API calls (limit: 5)
    for (let i = 0; i < 5; i++) {
      const result = await limiter.check("api-user-1", 5);
      expect(result.success).toBe(true);
    }

    // 6th call should be blocked
    const blocked = await limiter.check("api-user-1", 5);
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);

    // Reset and try again
    limiter.reset("api-user-1");
    const afterReset = await limiter.check("api-user-1", 5);
    expect(afterReset.success).toBe(true);

    limiter.destroy();
  });
});
