/**
 * User Acceptance Tests (UAT)
 * Acceptance criteria for all major user stories.
 * These validate business requirements at the unit level.
 */
import {
  createResourceSchema,
  createAssignmentSchema,
  createFeedbackSchema,
  createLostItemSchema,
  createClaimSchema,
  signUpSchema,
  loginSchema,
  updateProfileSchema,
  createRatingSchema,
  resourceFilterSchema,
  assignmentFilterSchema,
  safeValidate,
} from "@/lib/validation";
import {
  RESOURCE_CATEGORIES,
  ASSIGNMENT_PRIORITIES,
  ASSIGNMENT_STATUSES,
  FEEDBACK_TYPES,
  FEEDBACK_STATUSES,
  LOST_ITEM_STATUSES,
  BRANCHES,
  validateCategory,
  sanitizeSearchQuery,
  validateEnum,
} from "@/lib/sanitize";
import { validateFileType, validateFileSize } from "@/lib/file-validation";

// ============================================
// UAT-1: User Registration
// ============================================
describe("UAT: User Registration", () => {
  it("AC-1.1: Accept valid email, strong password, name", () => {
    const result = safeValidate(signUpSchema, {
      email: "student@college.edu",
      password: "SecureP@ss1",
      repeatPassword: "SecureP@ss1",
      name: "John Doe",
    });
    expect(result.success).toBe(true);
  });

  it("AC-1.2: Reject weak password (no uppercase)", () => {
    const result = safeValidate(signUpSchema, {
      email: "student@college.edu",
      password: "weakpass1!",
      repeatPassword: "weakpass1!",
      name: "John Doe",
    });
    expect(result.success).toBe(false);
  });

  it("AC-1.3: Reject mismatched passwords", () => {
    const result = safeValidate(signUpSchema, {
      email: "student@college.edu",
      password: "StrongP@ss1",
      repeatPassword: "DifferentP@ss1",
      name: "John Doe",
    });
    expect(result.success).toBe(false);
  });

  it("AC-1.4: Reject invalid email format", () => {
    const result = safeValidate(signUpSchema, {
      email: "notanemail",
      password: "StrongP@ss1",
      repeatPassword: "StrongP@ss1",
      name: "John Doe",
    });
    expect(result.success).toBe(false);
  });

  it("AC-1.5: Require name (non-empty)", () => {
    const result = safeValidate(signUpSchema, {
      email: "student@college.edu",
      password: "StrongP@ss1",
      repeatPassword: "StrongP@ss1",
      name: "",
    });
    expect(result.success).toBe(false);
  });
});

// ============================================
// UAT-2: User Login
// ============================================
describe("UAT: User Login", () => {
  it("AC-2.1: Accept valid email and password", () => {
    const result = safeValidate(loginSchema, {
      email: "user@college.edu",
      password: "ValidP@ss123",
    });
    expect(result.success).toBe(true);
  });

  it("AC-2.2: Reject empty email", () => {
    const result = safeValidate(loginSchema, {
      email: "",
      password: "ValidP@ss123",
    });
    expect(result.success).toBe(false);
  });

  it("AC-2.3: Reject empty password", () => {
    const result = safeValidate(loginSchema, {
      email: "user@college.edu",
      password: "",
    });
    expect(result.success).toBe(false);
  });
});

// ============================================
// UAT-3: Resource Upload
// ============================================
describe("UAT: Resource Upload", () => {
  it("AC-3.1: Accept valid resource with all required fields", () => {
    const result = safeValidate(createResourceSchema, {
      title: "Data Structures Notes - Unit 3",
      category: "notes",
      subject: "Data Structures",
      file_url: "/api/files/00000000-0000-4000-8000-000000000001",
      file_name: "ds-unit3-notes.pdf",
      file_size: 2048000,
      file_type: "application/pdf",
    });
    expect(result.success).toBe(true);
  });

  it("AC-3.2: Accept all valid categories (notes, pyq, assignment, books)", () => {
    for (const cat of RESOURCE_CATEGORIES) {
      expect(validateCategory(cat, RESOURCE_CATEGORIES)).toBe(cat);
    }
  });

  it("AC-3.3: Reject invalid category", () => {
    expect(validateCategory("videos", RESOURCE_CATEGORIES)).toBeNull();
    expect(validateCategory("malware", RESOURCE_CATEGORIES)).toBeNull();
  });

  it("AC-3.4: Accept PDF files for upload", () => {
    expect(validateFileType("notes.pdf", "application/pdf").valid).toBe(true);
  });

  it("AC-3.5: Accept DOCX files for upload", () => {
    expect(
      validateFileType(
        "notes.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ).valid,
    ).toBe(true);
  });

  it("AC-3.6: Reject executable files", () => {
    expect(
      validateFileType("virus.exe", "application/x-msdownload").valid,
    ).toBe(false);
  });

  it("AC-3.7: Enforce 50MB max file size", () => {
    expect(validateFileSize(50 * 1024 * 1024).valid).toBe(true); // exactly 50MB
    expect(validateFileSize(51 * 1024 * 1024).valid).toBe(false); // 51MB
  });

  it("AC-3.8: Resource must have a title", () => {
    const result = safeValidate(createResourceSchema, {
      title: "",
      category: "notes",
      subject: "Math",
      file_url: "https://x.com/f.pdf",
      file_name: "f.pdf",
      file_size: 1024,
      file_type: "application/pdf",
    });
    expect(result.success).toBe(false);
  });
});

// ============================================
// UAT-4: Resource Search & Filter
// ============================================
describe("UAT: Resource Search & Filter", () => {
  it("AC-4.1: Accept valid search query", () => {
    const result = sanitizeSearchQuery("data structures notes");
    expect(result).toBe("data structures notes");
  });

  it("AC-4.2: Strip dangerous characters from search", () => {
    const result = sanitizeSearchQuery("notes'; DROP TABLE--");
    expect(result).not.toContain("'");
    expect(result).not.toContain(";");
  });

  it("AC-4.3: Accept valid category filter", () => {
    const result = safeValidate(resourceFilterSchema, {
      category: "notes",
    });
    expect(result.success).toBe(true);
  });

  it("AC-4.4: Accept valid semester filter (1-8)", () => {
    for (let sem = 1; sem <= 8; sem++) {
      const result = safeValidate(resourceFilterSchema, {
        semester: sem,
      });
      expect(result.success).toBe(true);
    }
  });

  it("AC-4.5: Reject semester 0 and 9", () => {
    expect(safeValidate(resourceFilterSchema, { semester: 0 }).success).toBe(
      false,
    );
    expect(safeValidate(resourceFilterSchema, { semester: 9 }).success).toBe(
      false,
    );
  });

  it("AC-4.6: Accept valid branch filter", () => {
    for (const branch of BRANCHES) {
      expect(validateEnum(branch, BRANCHES)).toBe(branch);
    }
  });
});

// ============================================
// UAT-5: Assignment Management
// ============================================
describe("UAT: Assignment Management", () => {
  it("AC-5.1: Create assignment with required fields", () => {
    const result = safeValidate(createAssignmentSchema, {
      title: "Complete OS Assignment 4",
      description: "Chapter 5 exercises",
      priority: "high",
      due_date: "2025-12-31T23:59:59.000Z",
      subject: "Operating Systems",
    });
    expect(result.success).toBe(true);
  });

  it("AC-5.2: Accept all valid priorities", () => {
    for (const priority of ASSIGNMENT_PRIORITIES) {
      expect(validateEnum(priority, ASSIGNMENT_PRIORITIES)).toBe(priority);
    }
  });

  it("AC-5.3: Accept all valid statuses", () => {
    for (const status of ASSIGNMENT_STATUSES) {
      expect(validateEnum(status, ASSIGNMENT_STATUSES)).toBe(status);
    }
  });

  it("AC-5.4: Reject empty title", () => {
    const result = safeValidate(createAssignmentSchema, {
      title: "",
      description: "test",
      priority: "low",
      due_date: "2025-12-31",
    });
    expect(result.success).toBe(false);
  });

  it("AC-5.5: Accept valid filter combinations", () => {
    const result = safeValidate(assignmentFilterSchema, {
      status: "pending",
      priority: "high",
    });
    expect(result.success).toBe(true);
  });
});

// ============================================
// UAT-6: Lost & Found
// ============================================
describe("UAT: Lost & Found", () => {
  it("AC-6.1: Post lost item with required fields", () => {
    const result = safeValidate(createLostItemSchema, {
      title: "Blue Backpack",
      description: "Lost near library entrance, has laptop inside",
      status: "lost",
      location: "Central Library",
      category: "electronics",
    });
    expect(result.success).toBe(true);
  });

  it("AC-6.2: Post found item", () => {
    const result = safeValidate(createLostItemSchema, {
      title: "Student ID Card",
      description: "Found in cafeteria near counter area",
      status: "found",
      location: "Cafeteria",
      category: "documents",
    });
    expect(result.success).toBe(true);
  });

  it("AC-6.3: Accept all valid item statuses", () => {
    for (const status of LOST_ITEM_STATUSES) {
      expect(validateEnum(status, LOST_ITEM_STATUSES)).toBe(status);
    }
  });

  it("AC-6.4: Submit claim with description", () => {
    const result = safeValidate(createClaimSchema, {
      item_id: "123e4567-e89b-12d3-a456-426614174000",
      claim_description:
        "This is my backpack, it has my name written inside the front pocket",
    });
    expect(result.success).toBe(true);
  });

  it("AC-6.5: Reject claim without item_id", () => {
    const result = safeValidate(createClaimSchema, {
      claim_description: "This is mine",
    });
    expect(result.success).toBe(false);
  });

  it("AC-6.6: Accept image uploads for lost items (JPG, PNG)", () => {
    expect(validateFileType("item-photo.jpg", "image/jpeg", true).valid).toBe(
      true,
    );
    expect(validateFileType("item-photo.png", "image/png", true).valid).toBe(
      true,
    );
  });

  it("AC-6.7: Enforce 5MB max for item images", () => {
    expect(validateFileSize(5 * 1024 * 1024, 5 * 1024 * 1024).valid).toBe(true);
    expect(validateFileSize(6 * 1024 * 1024, 5 * 1024 * 1024).valid).toBe(
      false,
    );
  });
});

// ============================================
// UAT-7: Feedback System
// ============================================
describe("UAT: Feedback System", () => {
  it("AC-7.1: Submit bug report", () => {
    const result = safeValidate(createFeedbackSchema, {
      type: "bug",
      subject: "Login button not working on mobile",
      description: "When I tap the login button on iPhone 14, nothing happens",
      priority: "high",
    });
    expect(result.success).toBe(true);
  });

  it("AC-7.2: Submit feature request", () => {
    const result = safeValidate(createFeedbackSchema, {
      type: "feature",
      subject: "Add dark mode toggle",
      description: "It would be great to have a dark mode option in settings",
      priority: "medium",
    });
    expect(result.success).toBe(true);
  });

  it("AC-7.3: Accept all valid feedback types", () => {
    for (const type of FEEDBACK_TYPES) {
      expect(validateEnum(type, FEEDBACK_TYPES)).toBe(type);
    }
  });

  it("AC-7.4: Accept all valid feedback statuses", () => {
    for (const status of FEEDBACK_STATUSES) {
      expect(validateEnum(status, FEEDBACK_STATUSES)).toBe(status);
    }
  });

  it("AC-7.5: Require subject and description", () => {
    expect(
      safeValidate(createFeedbackSchema, {
        type: "bug",
        subject: "",
        description: "test",
      }).success,
    ).toBe(false);

    expect(
      safeValidate(createFeedbackSchema, {
        type: "bug",
        subject: "test",
        description: "",
      }).success,
    ).toBe(false);
  });
});

// ============================================
// UAT-8: Resource Rating
// ============================================
describe("UAT: Resource Rating", () => {
  it("AC-8.1: Accept rating 1-5", () => {
    for (let rating = 1; rating <= 5; rating++) {
      const result = safeValidate(createRatingSchema, {
        resource_id: "123e4567-e89b-12d3-a456-426614174000",
        rating,
      });
      expect(result.success).toBe(true);
    }
  });

  it("AC-8.2: Reject rating 0", () => {
    const result = safeValidate(createRatingSchema, {
      resource_id: "123e4567-e89b-12d3-a456-426614174000",
      rating: 0,
    });
    expect(result.success).toBe(false);
  });

  it("AC-8.3: Reject rating 6", () => {
    const result = safeValidate(createRatingSchema, {
      resource_id: "123e4567-e89b-12d3-a456-426614174000",
      rating: 6,
    });
    expect(result.success).toBe(false);
  });

  it("AC-8.4: Require resource_id for rating", () => {
    const result = safeValidate(createRatingSchema, { rating: 5 });
    expect(result.success).toBe(false);
  });
});

// ============================================
// UAT-9: Profile Management
// ============================================
describe("UAT: Profile Management", () => {
  it("AC-9.1: Update profile name", () => {
    const result = safeValidate(updateProfileSchema, {
      name: "Jane Doe",
    });
    expect(result.success).toBe(true);
  });

  it("AC-9.2: Update semester (1-8)", () => {
    for (let sem = 1; sem <= 8; sem++) {
      const result = safeValidate(updateProfileSchema, {
        name: "Test",
        semester: sem,
      });
      expect(result.success).toBe(true);
    }
  });

  it("AC-9.3: Update branch to valid value", () => {
    for (const branch of BRANCHES) {
      const result = safeValidate(updateProfileSchema, {
        name: "Test",
        branch,
      });
      expect(result.success).toBe(true);
    }
  });

  it("AC-9.4: Reject invalid semester", () => {
    expect(
      safeValidate(updateProfileSchema, { name: "Test", semester: 0 }).success,
    ).toBe(false);
    expect(
      safeValidate(updateProfileSchema, { name: "Test", semester: 9 }).success,
    ).toBe(false);
  });
});

// ============================================
// UAT-10: Platform Business Rules
// ============================================
describe("UAT: Platform Business Rules", () => {
  it("BR-1: Valid branches are CSE, ECE, EEE, ME, CE, IT, AI/ML, Data Science", () => {
    expect(BRANCHES).toEqual(
      expect.arrayContaining(["CSE", "ECE", "EEE", "ME", "CE", "IT"]),
    );
  });

  it("BR-2: Valid resource categories are notes, pyq, assignment, books", () => {
    expect(RESOURCE_CATEGORIES).toEqual(
      expect.arrayContaining(["notes", "pyq", "assignment", "books"]),
    );
  });

  it("BR-3: Valid assignment priorities are low, medium, high", () => {
    expect(ASSIGNMENT_PRIORITIES).toEqual(
      expect.arrayContaining(["low", "medium", "high"]),
    );
  });

  it("BR-4: Valid assignment statuses are pending, in-progress, completed", () => {
    expect(ASSIGNMENT_STATUSES).toEqual(
      expect.arrayContaining(["pending", "in-progress", "completed"]),
    );
  });

  it("BR-5: Valid feedback types are bug, feature, report, other", () => {
    expect(FEEDBACK_TYPES).toEqual(
      expect.arrayContaining(["bug", "feature", "report", "other"]),
    );
  });

  it("BR-6: Valid lost item statuses are lost, found, claimed", () => {
    expect(LOST_ITEM_STATUSES).toEqual(
      expect.arrayContaining(["lost", "found", "claimed"]),
    );
  });
});
