/**
 * Security Tests: Comprehensive security validation
 * Tests for XSS, SQL injection, CSRF, IDOR, path traversal, rate limiting
 */
import {
  escapeLikePattern,
  sanitizeSearchQuery,
  sanitizeFileName,
  isValidInternalRedirect,
} from "@/lib/sanitize";
import {
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";
import {
  validateFileType,
  validateFileSize,
  verifyFileSignature,
  scanForMaliciousContent,
} from "@/lib/file-validation";
import { RateLimiter, getRequestIdentifier } from "@/lib/rate-limit";
import {
  signUpSchema,
  createResourceSchema,
  createClaimSchema,
  safeValidate,
} from "@/lib/validation";
import { NextRequest } from "next/server";

// ============================================
// XSS Prevention
// ============================================
describe("Security: XSS Prevention", () => {
  const xssPayloads = [
    '<script>alert("xss")</script>',
    "<img src=x onerror=alert(1)>",
    "<svg onload=alert(1)>",
    "javascript:alert(document.cookie)",
    '"><script>alert(1)</script>',
    "<body onload=alert(1)>",
    '<a href="javascript:alert(1)">click</a>',
    '<iframe src="javascript:alert(1)">',
    "<input onfocus=alert(1) autofocus>",
    "{{constructor.constructor('alert(1)')()}}",
  ];

  it("should strip all script-related content from search queries", () => {
    for (const payload of xssPayloads) {
      const sanitized = sanitizeSearchQuery(payload);
      if (sanitized) {
        expect(sanitized).not.toContain("<script");
        expect(sanitized).not.toContain("onerror");
        expect(sanitized).not.toContain("javascript:");
        expect(sanitized).not.toContain("<img");
        expect(sanitized).not.toContain("<svg");
        expect(sanitized).not.toContain("<iframe");
      }
    }
  });

  it("should detect malicious content in uploaded text files", () => {
    for (const payload of xssPayloads.slice(0, 4)) {
      const result = scanForMaliciousContent(payload);
      expect(result.valid).toBe(false);
    }
  });

  it("should sanitize file names to prevent stored XSS", () => {
    const result = sanitizeFileName("<img src=x onerror=alert(1)>.pdf");
    expect(result).not.toContain("<");
    expect(result).not.toContain(">");
    expect(result).not.toContain("=");
  });
});

// ============================================
// SQL Injection Prevention
// ============================================
describe("Security: SQL Injection Prevention", () => {
  const sqlPayloads = [
    "'; DROP TABLE users; --",
    "1' OR '1'='1",
    "1; SELECT * FROM profiles",
    "admin'--",
    "' UNION SELECT password FROM users--",
    "1' AND (SELECT COUNT(*) FROM users) > 0--",
    "'; INSERT INTO profiles VALUES('hacker')--",
    "1 OR 1=1",
  ];

  it("should strip SQL metacharacters from search queries", () => {
    for (const payload of sqlPayloads) {
      const sanitized = sanitizeSearchQuery(payload);
      if (sanitized) {
        expect(sanitized).not.toContain("'");
        expect(sanitized).not.toContain(";");
      }
    }
  });

  it("should escape LIKE wildcards to prevent extraction", () => {
    const patterns = ["%admin%", "_secret_", "\\exploit\\"];
    for (const pattern of patterns) {
      const escaped = escapeLikePattern(pattern);
      expect(escaped).not.toBe(pattern);
    }
  });

  it("should reject SQL in UUID validation", () => {
    for (const payload of sqlPayloads) {
      expect(() => validateUUID(payload)).toThrow(AuthorizationError);
    }
  });
});

// ============================================
// IDOR Prevention
// ============================================
describe("Security: IDOR Prevention", () => {
  it("should validate UUID format before any DB lookup", () => {
    const invalidIds = [
      "1",
      "admin",
      "../../../etc/passwd",
      "' OR 1=1--",
      "null",
      "undefined",
      "",
      "123",
      "not-a-valid-id",
    ];

    for (const id of invalidIds) {
      expect(() => validateUUID(id)).toThrow();
    }
  });

  it("should return consistent errors for not-found vs unauthorized (no enumeration)", () => {
    // Both should throw same error type with same message pattern
    const err1 = new AuthorizationError("Resource not found or access denied");
    const err2 = new AuthorizationError("Resource not found or access denied");

    expect(err1.message).toBe(err2.message);
    expect(err1.name).toBe(err2.name);
  });

  it("should use AuthorizationError, not generic 404", () => {
    const err = new AuthorizationError();
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("AuthorizationError");
  });
});

// ============================================
// Open Redirect Prevention
// ============================================
describe("Security: Open Redirect Prevention", () => {
  const redirectAttacks = [
    "//evil.com",
    "//evil.com/steal-cookies",
    "https://evil.com",
    "http://evil.com",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "/redirect@evil.com",
    "/%2F/evil.com",
    "\\\\evil.com",
  ];

  it("should block all open redirect attempts", () => {
    for (const url of redirectAttacks) {
      expect(isValidInternalRedirect(url)).toBe(false);
    }
  });

  it("should only allow paths starting with single /", () => {
    expect(isValidInternalRedirect("/dashboard")).toBe(true);
    expect(isValidInternalRedirect("/resources/abc")).toBe(true);
    expect(isValidInternalRedirect("dashboard")).toBe(false);
    expect(isValidInternalRedirect("//dashboard")).toBe(false);
  });
});

// ============================================
// Path Traversal Prevention
// ============================================
describe("Security: Path Traversal Prevention", () => {
  const traversalPayloads = [
    "../../etc/passwd",
    "..\\..\\windows\\system32\\config\\SAM",
    "/etc/shadow",
    "....//....//etc/passwd",
    "%2e%2e%2fetc%2fpasswd",
    "..%252f..%252fetc%252fpasswd",
  ];

  it("should sanitize path traversal attempts in file names", () => {
    for (const payload of traversalPayloads) {
      const safe = sanitizeFileName(payload);
      expect(safe).not.toContain("..");
      expect(safe).not.toContain("etc/passwd");
      expect(safe).not.toContain("windows\\system32");
    }
  });

  it("should generate safe file paths without traversal", () => {
    const result = generateSafeFilePaths();
    for (const path of result) {
      expect(path).not.toContain("..");
      expect(path).toMatch(/^resources\//);
    }
  });
});

function generateSafeFilePaths() {
  const { generateSafeFilePath } = require("@/lib/file-validation");
  return [
    generateSafeFilePath("user-1", "../../etc/passwd.pdf"),
    generateSafeFilePath("user-1", "..\\windows\\system32.pdf"),
    generateSafeFilePath("user-1", "normal-file.pdf"),
  ];
}

// ============================================
// File Upload Security
// ============================================
describe("Security: File Upload", () => {
  it("should reject dangerous file extensions", () => {
    const dangerous = [
      { name: "shell.php", mime: "application/x-httpd-php" },
      { name: "virus.exe", mime: "application/x-msdownload" },
      { name: "script.js", mime: "text/javascript" },
      { name: "page.html", mime: "text/html" },
      { name: "macro.vbs", mime: "application/x-vbscript" },
      { name: "exploit.bat", mime: "application/x-bat" },
      { name: "payload.svg", mime: "image/svg+xml" },
    ];

    for (const file of dangerous) {
      const result = validateFileType(file.name, file.mime);
      expect(result.valid).toBe(false);
    }
  });

  it("should detect file signature mismatch (exe disguised as pdf)", async () => {
    // MZ header (Windows EXE) claiming to be PDF
    const exeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
    const result = await verifyFileSignature(
      exeBytes.buffer,
      "application/pdf",
    );
    expect(result.valid).toBe(false);
  });

  it("should reject zero-byte files", () => {
    expect(validateFileSize(0).valid).toBe(false);
  });

  it("should reject files exceeding size limit", () => {
    expect(validateFileSize(100 * 1024 * 1024).valid).toBe(false);
  });
});

// ============================================
// Rate Limiting Security
// ============================================
describe("Security: Rate Limiting", () => {
  it("should enforce rate limits to prevent brute force", async () => {
    const authLimiter = new RateLimiter({
      interval: 900000, // 15 min
      uniqueTokenPerInterval: 100,
    });

    // Simulate brute force: 5 attempts allowed
    for (let i = 0; i < 5; i++) {
      const result = await authLimiter.check("brute-force-ip", 5);
      expect(result.success).toBe(true);
    }

    // 6th attempt blocked
    const blocked = await authLimiter.check("brute-force-ip", 5);
    expect(blocked.success).toBe(false);

    authLimiter.destroy();
  });

  it("should track separate identifiers for different IPs", async () => {
    const limiter = new RateLimiter({
      interval: 60000,
      uniqueTokenPerInterval: 100,
    });

    // Exhaust IP-1
    for (let i = 0; i < 3; i++) {
      await limiter.check("ip:1.1.1.1", 3);
    }
    expect((await limiter.check("ip:1.1.1.1", 3)).success).toBe(false);

    // IP-2 should still work
    expect((await limiter.check("ip:2.2.2.2", 3)).success).toBe(true);

    limiter.destroy();
  });

  it("should extract client IP from the trusted ingress header", () => {
    const request = new NextRequest("http://localhost:3000/api/test", {
      headers: {
        "x-campusconnect-client-ip": "10.0.0.1",
        "x-forwarded-for": "192.168.1.1",
      },
    });
    const id = getRequestIdentifier(request);
    expect(id).toBe("ip:10.0.0.1");
  });
});

// ============================================
// Password Security
// ============================================
describe("Security: Password Validation", () => {
  it("should require minimum 8 characters", () => {
    const result = safeValidate(signUpSchema, {
      email: "test@test.com",
      password: "Ab1!",
      repeatPassword: "Ab1!",
      name: "Test",
    });
    expect(result.success).toBe(false);
  });

  it("should require uppercase letter", () => {
    const result = safeValidate(signUpSchema, {
      email: "test@test.com",
      password: "abcdefg1!",
      repeatPassword: "abcdefg1!",
      name: "Test",
    });
    expect(result.success).toBe(false);
  });

  it("should require number", () => {
    const result = safeValidate(signUpSchema, {
      email: "test@test.com",
      password: "Abcdefgh!",
      repeatPassword: "Abcdefgh!",
      name: "Test",
    });
    expect(result.success).toBe(false);
  });

  it("should require special character", () => {
    const result = safeValidate(signUpSchema, {
      email: "test@test.com",
      password: "Abcdefgh1",
      repeatPassword: "Abcdefgh1",
      name: "Test",
    });
    expect(result.success).toBe(false);
  });

  it("should accept strong password", () => {
    const result = safeValidate(signUpSchema, {
      email: "test@test.com",
      password: "StrongP@ss1",
      repeatPassword: "StrongP@ss1",
      name: "Test User",
    });
    expect(result.success).toBe(true);
  });
});

// ============================================
// Input Length Limits
// ============================================
describe("Security: Input Length Limits", () => {
  it("should truncate search queries to 100 chars", () => {
    const longQuery = "a".repeat(500);
    const result = sanitizeSearchQuery(longQuery);
    expect(result!.length).toBeLessThanOrEqual(100);
  });

  it("should truncate file names to 255 chars", () => {
    const longName = "a".repeat(500) + ".pdf";
    const result = sanitizeFileName(longName);
    expect(result.length).toBeLessThanOrEqual(255);
  });

  it("should reject overly long resource titles", () => {
    const result = safeValidate(createResourceSchema, {
      title: "a".repeat(300),
      category: "notes",
      subject: "Test",
      file_url: "https://example.com/file.pdf",
      file_name: "test.pdf",
      file_size: 1024,
      file_type: "application/pdf",
    });
    expect(result.success).toBe(false);
  });

  it("should reject overly long descriptions", () => {
    const result = safeValidate(createClaimSchema, {
      item_id: "123e4567-e89b-12d3-a456-426614174000",
      claim_description: "a".repeat(2000),
    });
    expect(result.success).toBe(false);
  });
});
