import {
  escapeLikePattern,
  sanitizeSearchQuery,
  validateCategory,
  sanitizeInteger,
} from "@/lib/sanitize";

describe("Sanitization Utils", () => {
  describe("escapeLikePattern", () => {
    it("should escape SQL LIKE wildcards", () => {
      expect(escapeLikePattern("test%query")).toBe("test\\%query");
      expect(escapeLikePattern("test_query")).toBe("test\\_query");
    });

    it("should escape backslashes", () => {
      expect(escapeLikePattern("test\\query")).toBe("test\\\\query");
    });

    it("should handle multiple special characters", () => {
      const result = escapeLikePattern("test%_query\\");
      expect(result).toContain("\\%");
      expect(result).toContain("\\_");
      expect(result).toContain("\\\\");
    });

    it("should handle empty string", () => {
      expect(escapeLikePattern("")).toBe("");
    });

    it("should handle non-string input", () => {
      expect(escapeLikePattern(null as any)).toBe("");
      expect(escapeLikePattern(undefined as any)).toBe("");
    });
  });

  describe("sanitizeSearchQuery", () => {
    it("should return null for empty input", () => {
      expect(sanitizeSearchQuery("")).toBeNull();
      expect(sanitizeSearchQuery(null)).toBeNull();
      expect(sanitizeSearchQuery(undefined)).toBeNull();
    });

    it("should preserve normal text", () => {
      const result = sanitizeSearchQuery("javascript tutorial");
      expect(result).toBeTruthy();
      expect(result).toContain("javascript");
      expect(result).toContain("tutorial");
    });

    it("should remove potentially dangerous characters", () => {
      const result = sanitizeSearchQuery("test<script>alert('xss')</script>");
      expect(result).not.toContain("<");
      expect(result).not.toContain(">");
      expect(result).not.toContain("'");
    });

    it("should limit query length to 100 characters", () => {
      const longQuery = "a".repeat(150);
      const result = sanitizeSearchQuery(longQuery);
      expect(result).toBeTruthy();
      expect(result!.length).toBeLessThanOrEqual(100);
    });

    it("should trim whitespace", () => {
      const result = sanitizeSearchQuery("  test query  ");
      expect(result).toBe("test query");
    });

    it("should allow common punctuation", () => {
      const result = sanitizeSearchQuery("test-query (with) notes.");
      expect(result).toContain("-");
      expect(result).toContain(".");
      expect(result).toContain("(");
      expect(result).toContain(")");
    });

    it("should return null if empty after sanitization", () => {
      const result = sanitizeSearchQuery("!@#$%^&*");
      expect(result).toBeNull();
    });
  });

  describe("validateCategory", () => {
    const allowedCategories = ["notes", "pyq", "assignment", "books"] as const;

    it("should validate allowed categories", () => {
      expect(validateCategory("notes", allowedCategories)).toBe("notes");
      expect(validateCategory("pyq", allowedCategories)).toBe("pyq");
      expect(validateCategory("assignment", allowedCategories)).toBe(
        "assignment",
      );
      expect(validateCategory("books", allowedCategories)).toBe("books");
    });

    it("should reject invalid categories", () => {
      expect(validateCategory("invalid", allowedCategories)).toBeNull();
      expect(validateCategory("test", allowedCategories)).toBeNull();
    });

    it("should return null for undefined category", () => {
      expect(validateCategory(undefined, allowedCategories)).toBeNull();
    });

    it("should be case-sensitive", () => {
      expect(validateCategory("NOTES", allowedCategories)).toBeNull();
      expect(validateCategory("Notes", allowedCategories)).toBeNull();
    });
  });

  describe("sanitizeInteger", () => {
    it("should parse valid integers", () => {
      expect(sanitizeInteger("42")).toBe(42);
      expect(sanitizeInteger("0")).toBe(0);
      expect(sanitizeInteger("-10")).toBe(-10);
    });

    it("should return null for non-numeric strings", () => {
      expect(sanitizeInteger("abc")).toBeNull();
      expect(sanitizeInteger("12.34")).toBe(12); // parseInt handles this
    });

    it("should respect minimum value", () => {
      expect(sanitizeInteger("5", 10)).toBeNull();
      expect(sanitizeInteger("15", 10)).toBe(15);
    });

    it("should respect maximum value", () => {
      expect(sanitizeInteger("15", undefined, 10)).toBeNull();
      expect(sanitizeInteger("5", undefined, 10)).toBe(5);
    });

    it("should handle undefined and empty input", () => {
      expect(sanitizeInteger(undefined)).toBeNull();
      expect(sanitizeInteger("")).toBeNull();
    });

    it("should work with both min and max", () => {
      expect(sanitizeInteger("5", 1, 10)).toBe(5);
      expect(sanitizeInteger("0", 1, 10)).toBeNull();
      expect(sanitizeInteger("11", 1, 10)).toBeNull();
    });
  });
});
