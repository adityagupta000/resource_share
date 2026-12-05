/**
 * Unit Tests: lib/validation.ts
 * Comprehensive tests for all Zod validation schemas
 */
import {
  createResourceSchema,
  updateResourceSchema,
  createAssignmentSchema,
  createFeedbackSchema,
  resolveFeedbackSchema,
  updateFeedbackSchema,
  createLostItemSchema,
  updateLostItemSchema,
  createClaimSchema,
  claimDecisionSchema,
  createLostItemMessageSchema,
  createRatingSchema,
  signUpSchema,
  loginSchema,
  passwordResetSchema,
  resourceFilterSchema,
  validateData,
  safeValidate,
} from "@/lib/validation";

// ============================================
// createResourceSchema
// ============================================
describe("createResourceSchema", () => {
  const validResource = {
    title: "Data Structures Notes",
    category: "notes",
    subject: "DSA",
    file_url: "/api/files/00000000-0000-4000-8000-000000000001",
    file_name: "dsa-notes.pdf",
    file_size: 1024,
    file_type: "application/pdf",
  };

  it("should accept valid resource data", () => {
    expect(() => createResourceSchema.parse(validResource)).not.toThrow();
  });

  it("should accept with optional fields", () => {
    const data = {
      ...validResource,
      description: "Comprehensive notes",
      semester: 5,
      branch: "CSE",
      tags: ["dsa", "algorithms"],
    };
    expect(() => createResourceSchema.parse(data)).not.toThrow();
  });

  it("should reject title shorter than 3 chars", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, title: "ab" }),
    ).toThrow();
  });

  it("should reject title longer than 200 chars", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, title: "a".repeat(201) }),
    ).toThrow();
  });

  it("should reject invalid category", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, category: "invalid" }),
    ).toThrow();
  });

  it("should accept all valid categories", () => {
    for (const cat of ["notes", "pyq", "assignment", "books"]) {
      expect(() =>
        createResourceSchema.parse({ ...validResource, category: cat }),
      ).not.toThrow();
    }
  });

  it("should reject subject shorter than 2 chars", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, subject: "A" }),
    ).toThrow();
  });

  it("should reject invalid semester range", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, semester: 0 }),
    ).toThrow();
    expect(() =>
      createResourceSchema.parse({ ...validResource, semester: 9 }),
    ).toThrow();
  });

  it("should reject invalid branch", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, branch: "INVALID" }),
    ).toThrow();
  });

  it("should reject too many tags", () => {
    expect(() =>
      createResourceSchema.parse({
        ...validResource,
        tags: Array(11).fill("tag"),
      }),
    ).toThrow();
  });

  it("should reject invalid file_url", () => {
    expect(() =>
      createResourceSchema.parse({ ...validResource, file_url: "not-a-url" }),
    ).toThrow();
    expect(() =>
      createResourceSchema.parse({
        ...validResource,
        file_url: "https://unrelated.example/file.pdf",
      }),
    ).toThrow();
  });
});

// ============================================
// updateResourceSchema
// ============================================
describe("updateResourceSchema", () => {
  it("should allow partial updates", () => {
    expect(() =>
      updateResourceSchema.parse({ title: "New Title" }),
    ).not.toThrow();
    expect(() => updateResourceSchema.parse({ category: "pyq" })).not.toThrow();
    expect(() => updateResourceSchema.parse({})).toThrow();
  });

  it("allows nullable database fields and rejects server-managed fields", () => {
    expect(
      updateResourceSchema.parse({
        description: null,
        semester: null,
        branch: null,
        tags: null,
      }),
    ).toEqual({
      description: null,
      semester: null,
      branch: null,
      tags: null,
    });
    expect(() =>
      updateResourceSchema.parse({
        title: "Updated",
        file_url: "/api/files/00000000-0000-4000-8000-000000000001",
      }),
    ).toThrow();
    expect(() =>
      updateResourceSchema.parse({ verified: "true" }),
    ).toThrow();
  });
});

describe("write endpoint schemas", () => {
  it("validates partial lost-item updates while preserving nullable fields", () => {
    expect(
      updateLostItemSchema.parse({
        reward_offered: null,
        date_lost: null,
        item_image_url: null,
      }),
    ).toEqual({
      reward_offered: null,
      date_lost: null,
      item_image_url: null,
    });
    expect(
      updateLostItemSchema.parse({
        item_image_url:
          "/uploads/lost-items/123e4567-e89b-12d3-a456-426614174000/legacy.png",
      }),
    ).toMatchObject({
      item_image_url:
        "/uploads/lost-items/123e4567-e89b-12d3-a456-426614174000/legacy.png",
    });
    expect(() =>
      updateLostItemSchema.parse({
        item_image_url: "https://unrelated.example/image.png",
      }),
    ).toThrow();
    expect(() => updateLostItemSchema.parse({ status: "pending" })).toThrow();
    expect(() => updateLostItemSchema.parse({})).toThrow();
  });

  it("validates claim decisions and bounded non-empty messages", () => {
    expect(claimDecisionSchema.parse({ action: "approve" })).toEqual({
      action: "approve",
    });
    expect(() =>
      claimDecisionSchema.parse({ action: "approved" }),
    ).toThrow();
    expect(() =>
      createLostItemMessageSchema.parse({
        itemId: "00000000-0000-4000-8000-000000000001",
        receiverId: "00000000-0000-4000-8000-000000000002",
        messageText: "   ",
      }),
    ).toThrow();
  });
});

// ============================================
// createAssignmentSchema
// ============================================
describe("createAssignmentSchema", () => {
  const validAssignment = {
    title: "Lab Assignment 1",
    due_date: new Date().toISOString(),
  };

  it("should accept valid assignment", () => {
    expect(() => createAssignmentSchema.parse(validAssignment)).not.toThrow();
  });

  it("should default priority to medium", () => {
    const result = createAssignmentSchema.parse(validAssignment);
    expect(result.priority).toBe("medium");
  });

  it("should accept all priority levels", () => {
    for (const priority of ["low", "medium", "high"]) {
      expect(() =>
        createAssignmentSchema.parse({ ...validAssignment, priority }),
      ).not.toThrow();
    }
  });

  it("should reject missing title", () => {
    expect(() =>
      createAssignmentSchema.parse({ due_date: new Date().toISOString() }),
    ).toThrow();
  });

  it("should reject missing due_date", () => {
    expect(() => createAssignmentSchema.parse({ title: "Test" })).toThrow();
  });

  it("should reject invalid due_date format", () => {
    expect(() =>
      createAssignmentSchema.parse({
        ...validAssignment,
        due_date: "not-a-date",
      }),
    ).toThrow();
  });

  it("should reject title shorter than 3 chars", () => {
    expect(() =>
      createAssignmentSchema.parse({ ...validAssignment, title: "ab" }),
    ).toThrow();
  });
});

// ============================================
// createFeedbackSchema
// ============================================
describe("createFeedbackSchema", () => {
  const validFeedback = {
    type: "bug",
    subject: "Login Issue",
    description: "Cannot login with valid credentials",
  };

  it("should accept valid feedback", () => {
    expect(() => createFeedbackSchema.parse(validFeedback)).not.toThrow();
  });

  it("should accept all feedback types", () => {
    for (const type of ["bug", "feature", "report", "other"]) {
      expect(() =>
        createFeedbackSchema.parse({ ...validFeedback, type }),
      ).not.toThrow();
    }
  });

  it("should accept all priority levels", () => {
    for (const priority of ["low", "medium", "high", "critical"]) {
      expect(() =>
        createFeedbackSchema.parse({ ...validFeedback, priority }),
      ).not.toThrow();
    }
  });

  it("should reject subject shorter than 5 chars", () => {
    expect(() =>
      createFeedbackSchema.parse({ ...validFeedback, subject: "Hi" }),
    ).toThrow();
  });

  it("should reject description shorter than 10 chars", () => {
    expect(() =>
      createFeedbackSchema.parse({ ...validFeedback, description: "Short" }),
    ).toThrow();
  });

  it("should reject description longer than 2000 chars", () => {
    expect(() =>
      createFeedbackSchema.parse({
        ...validFeedback,
        description: "a".repeat(2001),
      }),
    ).toThrow();
  });
});

// ============================================
// updateFeedbackSchema
// ============================================
describe("updateFeedbackSchema", () => {
  it("should accept valid status updates", () => {
    for (const status of ["open", "in-progress", "resolved", "closed"]) {
      expect(() => updateFeedbackSchema.parse({ status })).not.toThrow();
    }
  });

  it("should reject invalid status", () => {
    expect(() => updateFeedbackSchema.parse({ status: "invalid" })).toThrow();
  });

  it("should accept optional admin_notes", () => {
    expect(() =>
      updateFeedbackSchema.parse({
        status: "resolved",
        admin_notes: "Fixed in v2",
      }),
    ).not.toThrow();
  });
});

describe("resolveFeedbackSchema", () => {
  it("accepts only a resolution action", () => {
    expect(resolveFeedbackSchema.parse({ status: "resolved" })).toEqual({
      status: "resolved",
    });
    expect(resolveFeedbackSchema.safeParse({ status: "closed" }).success).toBe(
      false,
    );
    expect(
      resolveFeedbackSchema.safeParse({
        status: "resolved",
        admin_notes: "not part of this action",
      }).success,
    ).toBe(false);
  });
});

// ============================================
// createLostItemSchema
// ============================================
describe("createLostItemSchema", () => {
  const validItem = {
    title: "Blue Backpack",
    description: "Lost near the library on Monday",
    category: "backpack",
    location: "Main Library",
  };

  it("should accept valid lost item", () => {
    expect(() => createLostItemSchema.parse(validItem)).not.toThrow();
  });

  it("should default status to lost", () => {
    const result = createLostItemSchema.parse(validItem);
    expect(result.status).toBe("lost");
  });

  it("should accept all statuses", () => {
    for (const status of ["lost", "found", "claimed"]) {
      expect(() =>
        createLostItemSchema.parse({ ...validItem, status }),
      ).not.toThrow();
    }
  });

  it("should reject title shorter than 3 chars", () => {
    expect(() =>
      createLostItemSchema.parse({ ...validItem, title: "AB" }),
    ).toThrow();
  });

  it("should reject description shorter than 10 chars", () => {
    expect(() =>
      createLostItemSchema.parse({ ...validItem, description: "Short" }),
    ).toThrow();
  });

  it("should reject location shorter than 3 chars", () => {
    expect(() =>
      createLostItemSchema.parse({ ...validItem, location: "AB" }),
    ).toThrow();
  });
});

// ============================================
// createClaimSchema
// ============================================
describe("createClaimSchema", () => {
  it("should accept valid claim", () => {
    expect(() =>
      createClaimSchema.parse({
        item_id: "123e4567-e89b-12d3-a456-426614174000",
        claim_description:
          "This is my backpack, it has a scratch on the left side",
      }),
    ).not.toThrow();
  });

  it("should reject invalid UUID for item_id", () => {
    expect(() =>
      createClaimSchema.parse({
        item_id: "not-a-uuid",
        claim_description: "This is my item with identifying details",
      }),
    ).toThrow();
  });

  it("should reject claim_description shorter than 10 chars", () => {
    expect(() =>
      createClaimSchema.parse({
        item_id: "123e4567-e89b-12d3-a456-426614174000",
        claim_description: "Mine",
      }),
    ).toThrow();
  });

  it("should reject missing item_id", () => {
    expect(() =>
      createClaimSchema.parse({
        claim_description: "This is my item with details",
      }),
    ).toThrow();
  });

  it("trims claim details and rejects unknown fields", () => {
    const parsed = createClaimSchema.parse({
      item_id: "123e4567-e89b-12d3-a456-426614174000",
      claim_description: "  This is my item with details  ",
    });
    expect(parsed.claim_description).toBe("This is my item with details");
    expect(
      createClaimSchema.safeParse({
        item_id: "123e4567-e89b-12d3-a456-426614174000",
        claim_description: "This is my item with details",
        claim_status: "approved",
      }).success,
    ).toBe(false);
  });
});

describe("claimDecisionSchema and createLostItemMessageSchema", () => {
  const validMessage = {
    itemId: "123e4567-e89b-12d3-a456-426614174000",
    receiverId: "123e4567-e89b-12d3-a456-426614174001",
    messageText: "  I can share another identifying detail.  ",
  };

  it("accepts only approve or reject decisions", () => {
    expect(claimDecisionSchema.parse({ action: "approve" })).toEqual({
      action: "approve",
    });
    expect(claimDecisionSchema.safeParse({ action: "approved" }).success).toBe(
      false,
    );
    expect(
      claimDecisionSchema.safeParse({ action: "reject", userId: "attacker" })
        .success,
    ).toBe(false);
  });

  it("trims bounded messages and rejects empty, oversized, or malformed input", () => {
    expect(createLostItemMessageSchema.parse(validMessage).messageText).toBe(
      "I can share another identifying detail.",
    );
    expect(
      createLostItemMessageSchema.safeParse({
        ...validMessage,
        messageText: "   ",
      }).success,
    ).toBe(false);
    expect(
      createLostItemMessageSchema.safeParse({
        ...validMessage,
        messageText: "x".repeat(2001),
      }).success,
    ).toBe(false);
    expect(
      createLostItemMessageSchema.safeParse({
        ...validMessage,
        receiverId: "not-a-uuid",
      }).success,
    ).toBe(false);
  });
});

// ============================================
// createRatingSchema
// ============================================
describe("createRatingSchema", () => {
  it("should accept valid rating (1-5)", () => {
    for (let i = 1; i <= 5; i++) {
      expect(() =>
        createRatingSchema.parse({
          resource_id: "123e4567-e89b-12d3-a456-426614174000",
          rating: i,
        }),
      ).not.toThrow();
    }
  });

  it("should reject rating outside 1-5", () => {
    expect(() =>
      createRatingSchema.parse({
        resource_id: "123e4567-e89b-12d3-a456-426614174000",
        rating: 0,
      }),
    ).toThrow();
    expect(() =>
      createRatingSchema.parse({
        resource_id: "123e4567-e89b-12d3-a456-426614174000",
        rating: 6,
      }),
    ).toThrow();
  });

  it("should reject decimal ratings", () => {
    expect(() =>
      createRatingSchema.parse({
        resource_id: "123e4567-e89b-12d3-a456-426614174000",
        rating: 3.5,
      }),
    ).toThrow();
  });

  it("should accept optional comment", () => {
    expect(() =>
      createRatingSchema.parse({
        resource_id: "123e4567-e89b-12d3-a456-426614174000",
        rating: 5,
        comment: "Great resource!",
      }),
    ).not.toThrow();
  });
});

// ============================================
// signUpSchema
// ============================================
describe("signUpSchema", () => {
  const validSignUp = {
    email: "student@example.com",
    password: "StrongP@ss1",
    repeatPassword: "StrongP@ss1",
    name: "John Doe",
  };

  it("should accept valid sign-up data", () => {
    expect(() => signUpSchema.parse(validSignUp)).not.toThrow();
  });

  it("should reject invalid email", () => {
    expect(() =>
      signUpSchema.parse({ ...validSignUp, email: "not-an-email" }),
    ).toThrow();
  });

  it("should reject password shorter than 8 chars", () => {
    expect(() =>
      signUpSchema.parse({
        ...validSignUp,
        password: "S@1a",
        repeatPassword: "S@1a",
      }),
    ).toThrow();
  });

  it("should reject password without uppercase", () => {
    expect(() =>
      signUpSchema.parse({
        ...validSignUp,
        password: "strongp@ss1",
        repeatPassword: "strongp@ss1",
      }),
    ).toThrow();
  });

  it("should reject password without number", () => {
    expect(() =>
      signUpSchema.parse({
        ...validSignUp,
        password: "StrongP@ss",
        repeatPassword: "StrongP@ss",
      }),
    ).toThrow();
  });

  it("should reject password without special character", () => {
    expect(() =>
      signUpSchema.parse({
        ...validSignUp,
        password: "StrongPass1",
        repeatPassword: "StrongPass1",
      }),
    ).toThrow();
  });

  it("should reject mismatching passwords", () => {
    expect(() =>
      signUpSchema.parse({
        ...validSignUp,
        repeatPassword: "DifferentP@ss1",
      }),
    ).toThrow();
  });

  it("should reject name shorter than 2 chars", () => {
    expect(() => signUpSchema.parse({ ...validSignUp, name: "A" })).toThrow();
  });

  it("should normalize email to lowercase", () => {
    const result = signUpSchema.parse({
      ...validSignUp,
      email: "STUDENT@EXAMPLE.COM",
    });
    expect(result.email).toBe("student@example.com");
  });
});

// ============================================
// loginSchema
// ============================================
describe("loginSchema", () => {
  it("should accept valid login", () => {
    expect(() =>
      loginSchema.parse({ email: "user@example.com", password: "pass" }),
    ).not.toThrow();
  });

  it("should reject invalid email", () => {
    expect(() =>
      loginSchema.parse({ email: "invalid", password: "pass" }),
    ).toThrow();
  });

  it("should reject empty password", () => {
    expect(() =>
      loginSchema.parse({ email: "user@example.com", password: "" }),
    ).toThrow();
  });
});

// ============================================
// passwordResetSchema
// ============================================
describe("passwordResetSchema", () => {
  it("should accept valid password reset", () => {
    expect(() =>
      passwordResetSchema.parse({
        password: "NewStrongP@ss1",
        confirmPassword: "NewStrongP@ss1",
      }),
    ).not.toThrow();
  });

  it("should reject mismatching passwords", () => {
    expect(() =>
      passwordResetSchema.parse({
        password: "NewStrongP@ss1",
        confirmPassword: "DifferentP@ss1",
      }),
    ).toThrow();
  });

  it("should apply same password rules as signup", () => {
    expect(() =>
      passwordResetSchema.parse({
        password: "weakpass",
        confirmPassword: "weakpass",
      }),
    ).toThrow();
  });
});

// ============================================
// resourceFilterSchema
// ============================================
describe("resourceFilterSchema", () => {
  it("should accept empty filters with defaults", () => {
    const result = resourceFilterSchema.parse({});
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(20);
  });

  it("should accept valid filters", () => {
    expect(() =>
      resourceFilterSchema.parse({
        category: "notes",
        semester: 5,
        branch: "CSE",
        search: "DSA",
      }),
    ).not.toThrow();
  });

  it("should reject invalid page size", () => {
    expect(() => resourceFilterSchema.parse({ pageSize: 5 })).toThrow();
    expect(() => resourceFilterSchema.parse({ pageSize: 200 })).toThrow();
  });
});

// ============================================
// validateData / safeValidate helpers
// ============================================
describe("validateData", () => {
  it("should return parsed data for valid input", () => {
    const result = validateData(loginSchema, {
      email: "user@example.com",
      password: "pass",
    });
    expect(result.email).toBe("user@example.com");
  });

  it("should throw for invalid input", () => {
    expect(() =>
      validateData(loginSchema, { email: "bad", password: "" }),
    ).toThrow();
  });
});

describe("safeValidate", () => {
  it("should return success for valid data", () => {
    const result = safeValidate(loginSchema, {
      email: "user@example.com",
      password: "pass",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("user@example.com");
    }
  });

  it("should return error message for invalid data", () => {
    const result = safeValidate(loginSchema, { email: "bad", password: "" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("email");
    }
  });

  it("should concatenate multiple errors", () => {
    const result = safeValidate(createFeedbackSchema, {});
    expect(result.success).toBe(false);
    if (!result.success) {
      // Should mention multiple missing fields
      expect(result.error).toBeTruthy();
      expect(result.error.split(",").length).toBeGreaterThanOrEqual(2);
    }
  });
});
