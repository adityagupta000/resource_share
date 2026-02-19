/**
 * Unit Tests: lib/sanitize.ts
 * Comprehensive tests for all input sanitization utilities
 */
import {
  escapeLikePattern,
  sanitizeSearchQuery,
  validateCategory,
  sanitizeInteger,
  validateEnum,
  sanitizeFileName,
  isValidInternalRedirect,
  RESOURCE_CATEGORIES,
  ASSIGNMENT_PRIORITIES,
  ASSIGNMENT_STATUSES,
  FEEDBACK_TYPES,
  FEEDBACK_STATUSES,
  LOST_ITEM_STATUSES,
  BRANCHES,
} from "@/lib/sanitize";

// ============================================
// escapeLikePattern
// ============================================
describe("escapeLikePattern", () => {
  it("should return empty string for null/undefined/empty", () => {
    expect(escapeLikePattern("")).toBe("");
    expect(escapeLikePattern(null as any)).toBe("");
    expect(escapeLikePattern(undefined as any)).toBe("");
  });

  it("should return empty for non-string inputs", () => {
    expect(escapeLikePattern(123 as any)).toBe("");
    expect(escapeLikePattern({} as any)).toBe("");
    expect(escapeLikePattern([] as any)).toBe("");
  });

  it("should not modify safe strings", () => {
    expect(escapeLikePattern("hello world")).toBe("hello world");
    expect(escapeLikePattern("normal text")).toBe("normal text");
    expect(escapeLikePattern("abc123")).toBe("abc123");
  });

  it("should escape % wildcard", () => {
    expect(escapeLikePattern("100%")).toBe("100\\%");
    expect(escapeLikePattern("%search%")).toBe("\\%search\\%");
    expect(escapeLikePattern("%%%")).toBe("\\%\\%\\%");
  });

  it("should escape _ wildcard", () => {
    expect(escapeLikePattern("user_name")).toBe("user\\_name");
    expect(escapeLikePattern("__init__")).toBe("\\_\\_init\\_\\_");
  });

  it("should escape backslashes first to prevent double-escaping", () => {
    expect(escapeLikePattern("path\\file")).toBe("path\\\\file");
    expect(escapeLikePattern("\\")).toBe("\\\\");
  });

  it("should handle combined special chars correctly", () => {
    expect(escapeLikePattern("100% of_users\\data")).toBe(
      "100\\% of\\_users\\\\data",
    );
    expect(escapeLikePattern("\\%_")).toBe("\\\\\\%\\_");
  });

  it("should handle very long strings", () => {
    const longString = "a".repeat(10000) + "%" + "b".repeat(10000);
    const result = escapeLikePattern(longString);
    expect(result).toContain("\\%");
    expect(result.length).toBe(20002);
  });
});

// ============================================
// sanitizeSearchQuery
// ============================================
describe("sanitizeSearchQuery", () => {
  it("should return null for falsy inputs", () => {
    expect(sanitizeSearchQuery(null)).toBeNull();
    expect(sanitizeSearchQuery(undefined)).toBeNull();
    expect(sanitizeSearchQuery("")).toBeNull();
  });

  it("should trim whitespace", () => {
    expect(sanitizeSearchQuery("  hello  ")).toBe("hello");
    expect(sanitizeSearchQuery("\thello\n")).toBe("hello");
  });

  it("should truncate to 100 characters", () => {
    const longQuery = "a".repeat(200);
    const result = sanitizeSearchQuery(longQuery);
    expect(result!.length).toBeLessThanOrEqual(100);
  });

  it("should allow alphanumeric and common punctuation", () => {
    expect(sanitizeSearchQuery("Data Structures")).toBe("Data Structures");
    expect(sanitizeSearchQuery("DSA-notes")).toBe("DSA-notes");
    expect(sanitizeSearchQuery("Math (Sem 5)")).toBe("Math (Sem 5)");
    expect(sanitizeSearchQuery("Dr. Smith, Prof.")).toBe("Dr. Smith, Prof.");
  });

  it("should strip XSS characters", () => {
    // Regex keeps \w \s \- . , () — removes <>'"&{}=
    // Also strips dangerous keywords: script, alert, img, onerror, etc.
    expect(sanitizeSearchQuery("<script>alert('xss')</script>")).toBe("(xss)");
    expect(sanitizeSearchQuery("hello&world")).toBe("helloworld");
    expect(sanitizeSearchQuery('{"key":"val"}')).toBe("keyval");
  });

  it("should strip SQL injection patterns", () => {
    const result = sanitizeSearchQuery("'; DROP TABLE--");
    expect(result).not.toContain("'");
    expect(result).not.toContain(";");
  });

  it("should return null if empty after sanitization", () => {
    expect(sanitizeSearchQuery("<>")).toBeNull();
    expect(sanitizeSearchQuery("   ")).toBeNull();
  });

  it("should handle unicode by stripping non-word chars", () => {
    expect(sanitizeSearchQuery("café")).toBe("caf");
    expect(sanitizeSearchQuery("日本語")).toBeNull();
  });
});

// ============================================
// validateCategory
// ============================================
describe("validateCategory", () => {
  it("should return null for falsy input", () => {
    expect(validateCategory(undefined, RESOURCE_CATEGORIES)).toBeNull();
    expect(validateCategory("", RESOURCE_CATEGORIES)).toBeNull();
  });

  it("should return valid categories", () => {
    for (const cat of RESOURCE_CATEGORIES) {
      expect(validateCategory(cat, RESOURCE_CATEGORIES)).toBe(cat);
    }
  });

  it("should reject invalid categories (case-sensitive)", () => {
    expect(validateCategory("NOTES", RESOURCE_CATEGORIES)).toBeNull();
    expect(validateCategory("Notes", RESOURCE_CATEGORIES)).toBeNull();
    expect(validateCategory("invalid", RESOURCE_CATEGORIES)).toBeNull();
  });

  it("should reject injection attempts", () => {
    expect(
      validateCategory("notes' OR '1'='1", RESOURCE_CATEGORIES),
    ).toBeNull();
    expect(
      validateCategory("notes; DROP TABLE", RESOURCE_CATEGORIES),
    ).toBeNull();
  });

  it("should work with different category lists", () => {
    expect(validateCategory("low", [...ASSIGNMENT_PRIORITIES])).toBe("low");
    expect(validateCategory("critical", [...ASSIGNMENT_PRIORITIES])).toBeNull();
  });
});

// ============================================
// sanitizeInteger
// ============================================
describe("sanitizeInteger", () => {
  it("should return null for falsy input", () => {
    expect(sanitizeInteger(undefined)).toBeNull();
    expect(sanitizeInteger("")).toBeNull();
  });

  it("should parse valid integers", () => {
    expect(sanitizeInteger("5")).toBe(5);
    expect(sanitizeInteger("0")).toBe(0);
    expect(sanitizeInteger("-1")).toBe(-1);
    expect(sanitizeInteger("100")).toBe(100);
  });

  it("should return null for non-numeric strings", () => {
    expect(sanitizeInteger("abc")).toBeNull();
    expect(sanitizeInteger("NaN")).toBeNull();
    expect(sanitizeInteger("Infinity")).toBeNull();
  });

  it("should enforce min boundary", () => {
    expect(sanitizeInteger("5", 1)).toBe(5);
    expect(sanitizeInteger("0", 1)).toBeNull();
    expect(sanitizeInteger("-1", 0)).toBeNull();
  });

  it("should enforce max boundary", () => {
    expect(sanitizeInteger("5", undefined, 10)).toBe(5);
    expect(sanitizeInteger("11", undefined, 10)).toBeNull();
  });

  it("should enforce both min and max (semester range)", () => {
    expect(sanitizeInteger("1", 1, 8)).toBe(1);
    expect(sanitizeInteger("8", 1, 8)).toBe(8);
    expect(sanitizeInteger("0", 1, 8)).toBeNull();
    expect(sanitizeInteger("9", 1, 8)).toBeNull();
  });
});

// ============================================
// validateEnum
// ============================================
describe("validateEnum", () => {
  it("should return null for falsy input", () => {
    expect(validateEnum(undefined, FEEDBACK_TYPES)).toBeNull();
    expect(validateEnum("", FEEDBACK_TYPES)).toBeNull();
  });

  it("should validate all feedback types", () => {
    for (const type of FEEDBACK_TYPES) {
      expect(validateEnum(type, FEEDBACK_TYPES)).toBe(type);
    }
  });

  it("should validate all assignment statuses", () => {
    for (const status of ASSIGNMENT_STATUSES) {
      expect(validateEnum(status, [...ASSIGNMENT_STATUSES])).toBe(status);
    }
  });

  it("should validate all lost item statuses", () => {
    for (const status of LOST_ITEM_STATUSES) {
      expect(validateEnum(status, [...LOST_ITEM_STATUSES])).toBe(status);
    }
  });

  it("should reject invalid enum values (case-sensitive)", () => {
    expect(validateEnum("BUG", FEEDBACK_TYPES)).toBeNull();
    expect(validateEnum("Bug", FEEDBACK_TYPES)).toBeNull();
    expect(validateEnum("invalid", FEEDBACK_TYPES)).toBeNull();
  });
});

// ============================================
// sanitizeFileName
// ============================================
describe("sanitizeFileName", () => {
  it("should allow safe file names", () => {
    expect(sanitizeFileName("document.pdf")).toBe("document.pdf");
    expect(sanitizeFileName("my-file_v2.docx")).toBe("my-file_v2.docx");
  });

  it("should replace spaces and unsafe chars", () => {
    expect(sanitizeFileName("file name.pdf")).toBe("file_name.pdf");
    expect(sanitizeFileName("file<script>.pdf")).toBe("file_script_.pdf");
  });

  it("should prevent path traversal", () => {
    const result = sanitizeFileName("../../etc/passwd");
    expect(result).not.toContain("..");
    expect(result).not.toContain("/");
  });

  it("should remove leading dots", () => {
    expect(sanitizeFileName(".hidden")).toBe("hidden");
    expect(sanitizeFileName(".env")).toBe("env");
  });

  it("should collapse multiple dots", () => {
    expect(sanitizeFileName("file..txt")).toBe("file.txt");
    expect(sanitizeFileName("file...txt")).toBe("file.txt");
  });

  it("should truncate to 255 characters", () => {
    const longName = "a".repeat(300) + ".pdf";
    expect(sanitizeFileName(longName).length).toBeLessThanOrEqual(255);
  });

  it("should handle empty string", () => {
    expect(sanitizeFileName("")).toBe("");
  });
});

// ============================================
// isValidInternalRedirect
// ============================================
describe("isValidInternalRedirect", () => {
  it("should allow valid internal paths", () => {
    expect(isValidInternalRedirect("/dashboard")).toBe(true);
    expect(isValidInternalRedirect("/resources")).toBe(true);
    expect(isValidInternalRedirect("/admin/users")).toBe(true);
  });

  it("should reject protocol-relative URLs", () => {
    expect(isValidInternalRedirect("//evil.com")).toBe(false);
    expect(isValidInternalRedirect("//evil.com/path")).toBe(false);
  });

  it("should reject external URLs", () => {
    expect(isValidInternalRedirect("https://evil.com")).toBe(false);
    expect(isValidInternalRedirect("http://evil.com")).toBe(false);
  });

  it("should reject paths not starting with /", () => {
    expect(isValidInternalRedirect("dashboard")).toBe(false);
    expect(isValidInternalRedirect("")).toBe(false);
    expect(isValidInternalRedirect("javascript:void(0)")).toBe(false);
  });

  it("should reject encoded bypass attempts", () => {
    expect(isValidInternalRedirect("/%2F/evil.com")).toBe(false);
    expect(isValidInternalRedirect("/%5C%5Cevil.com")).toBe(false);
  });

  it("should reject @ symbol bypass", () => {
    expect(isValidInternalRedirect("/redirect@evil.com")).toBe(false);
  });

  it("should handle malformed URIs gracefully", () => {
    expect(isValidInternalRedirect("/%ZZ")).toBe(false);
  });
});

// ============================================
// Constants
// ============================================
describe("Constants", () => {
  it("should have correct resource categories", () => {
    expect(RESOURCE_CATEGORIES).toEqual([
      "notes",
      "pyq",
      "assignment",
      "books",
    ]);
  });

  it("should have correct assignment priorities", () => {
    expect(ASSIGNMENT_PRIORITIES).toEqual(["low", "medium", "high"]);
  });

  it("should have correct assignment statuses", () => {
    expect(ASSIGNMENT_STATUSES).toEqual([
      "pending",
      "in-progress",
      "completed",
    ]);
  });

  it("should have correct feedback types", () => {
    expect(FEEDBACK_TYPES).toEqual(["bug", "feature", "report", "other"]);
  });

  it("should have correct branches count", () => {
    expect(BRANCHES).toHaveLength(8);
    expect(BRANCHES).toContain("CSE");
    expect(BRANCHES).toContain("AI/ML");
    expect(BRANCHES).toContain("Data Science");
  });
});
