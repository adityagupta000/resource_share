/**
 * Unit Tests: lib/file-validation.ts
 * Tests for file upload security validation
 */
import {
  validateFileType,
  validateFileSize,
  verifyFileSignature,
  scanForMaliciousContent,
  generateSafeFilePath,
  validateUploadedFile,
} from "@/lib/file-validation";
import { logger } from "@/lib/logger";

// ============================================
// validateFileType
// ============================================
describe("validateFileType", () => {
  describe("document types", () => {
    it("should accept PDF files", () => {
      const result = validateFileType("report.pdf", "application/pdf");
      expect(result.valid).toBe(true);
    });

    it("should accept Word documents (.doc)", () => {
      const result = validateFileType("essay.doc", "application/msword");
      expect(result.valid).toBe(true);
    });

    it("should accept Word documents (.docx)", () => {
      const result = validateFileType(
        "essay.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      );
      expect(result.valid).toBe(true);
    });

    it("should accept PowerPoint (.ppt)", () => {
      const result = validateFileType(
        "slides.ppt",
        "application/vnd.ms-powerpoint",
      );
      expect(result.valid).toBe(true);
    });

    it("should accept PowerPoint (.pptx)", () => {
      const result = validateFileType(
        "slides.pptx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      );
      expect(result.valid).toBe(true);
    });

    it("should accept text files", () => {
      const result = validateFileType("readme.txt", "text/plain");
      expect(result.valid).toBe(true);
    });

    it("should accept Excel files (.xls, .xlsx)", () => {
      expect(
        validateFileType("data.xls", "application/vnd.ms-excel").valid,
      ).toBe(true);
      expect(
        validateFileType(
          "data.xlsx",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ).valid,
      ).toBe(true);
    });
  });

  describe("rejection of dangerous files", () => {
    it("should reject executable files", () => {
      const result = validateFileType("virus.exe", "application/x-msdownload");
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });

    it("should reject JavaScript files", () => {
      const result = validateFileType("script.js", "text/javascript");
      expect(result.valid).toBe(false);
    });

    it("should reject HTML files", () => {
      const result = validateFileType("page.html", "text/html");
      expect(result.valid).toBe(false);
    });

    it("should reject PHP files", () => {
      const result = validateFileType("shell.php", "application/x-httpd-php");
      expect(result.valid).toBe(false);
    });

    it("should reject SVG files (XSS vector)", () => {
      const result = validateFileType("image.svg", "image/svg+xml");
      expect(result.valid).toBe(false);
    });

    it("should reject ZIP files", () => {
      const result = validateFileType("archive.zip", "application/zip");
      expect(result.valid).toBe(false);
    });
  });

  describe("image types with allowImages flag", () => {
    it("should reject images when allowImages=false", () => {
      expect(validateFileType("photo.jpg", "image/jpeg").valid).toBe(false);
      expect(validateFileType("photo.png", "image/png").valid).toBe(false);
    });

    it("should accept images when allowImages=true", () => {
      expect(validateFileType("photo.jpg", "image/jpeg", true).valid).toBe(
        true,
      );
      expect(validateFileType("photo.png", "image/png", true).valid).toBe(true);
      expect(validateFileType("photo.gif", "image/gif", true).valid).toBe(true);
      expect(validateFileType("photo.webp", "image/webp", true).valid).toBe(
        true,
      );
    });

    it("should reject documents when allowImages=true", () => {
      expect(
        validateFileType("report.pdf", "application/pdf", true).valid,
      ).toBe(false);
    });
  });

  describe("MIME type mismatch", () => {
    it("should reject extension/MIME mismatch", () => {
      // PDF extension but wrong MIME
      const result = validateFileType("file.pdf", "text/html");
      expect(result.valid).toBe(false);
    });
  });

  describe("case sensitivity", () => {
    it("should handle uppercase extensions", () => {
      // Extension is lowercased via slice
      const result = validateFileType("REPORT.PDF", "application/pdf");
      expect(result.valid).toBe(true);
    });
  });
});

// ============================================
// validateFileSize
// ============================================
describe("validateFileSize", () => {
  it("should accept files within size limit", () => {
    expect(validateFileSize(1024).valid).toBe(true); // 1KB
    expect(validateFileSize(10 * 1024 * 1024).valid).toBe(true); // 10MB
  });

  describe("uploaded text scan logging", () => {
    it("does not log private file contents when the text reader fails", async () => {
      const marker = "synthetic-private-file-content";
      const file = new File(["synthetic content"], "private.txt", {
        type: "text/plain",
      });
      Object.defineProperty(file, "text", {
        configurable: true,
        value: jest.fn().mockRejectedValue(new Error(`Could not read ${marker}`)),
      });
      const logError = jest.spyOn(logger, "error").mockImplementation(() => {});

      try {
        await expect(
          validateUploadedFile(file, { verifySignature: false }),
        ).resolves.toEqual({ valid: true });

        expect(logError).toHaveBeenCalledWith(
          "file_validation.text_scan_failed",
          expect.any(Error),
          expect.objectContaining({
            operation: "scan_uploaded_text",
            stage: "read_content",
            errorCategory: "Error",
          }),
        );
        expect(JSON.stringify(logError.mock.calls)).not.toContain(marker);
      } finally {
        logError.mockRestore();
      }
    });
  });

  it("should accept files at exactly max size", () => {
    const maxSize = 50 * 1024 * 1024;
    expect(validateFileSize(maxSize).valid).toBe(true);
  });

  it("should reject files exceeding default 50MB limit", () => {
    const result = validateFileSize(51 * 1024 * 1024);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("50");
  });

  it("should reject empty files (0 bytes)", () => {
    const result = validateFileSize(0);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("empty");
  });

  it("should respect custom max size", () => {
    const customMax = 5 * 1024 * 1024; // 5MB
    expect(validateFileSize(4 * 1024 * 1024, customMax).valid).toBe(true);
    expect(validateFileSize(6 * 1024 * 1024, customMax).valid).toBe(false);
  });

  it("should handle 1 byte file", () => {
    expect(validateFileSize(1).valid).toBe(true);
  });
});

// ============================================
// verifyFileSignature (magic bytes)
// ============================================
describe("verifyFileSignature", () => {
  it("should verify PDF signature (%PDF)", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e]);
    const result = await verifyFileSignature(
      pdfBytes.buffer,
      "application/pdf",
    );
    expect(result.valid).toBe(true);
  });

  it("should reject fake PDF (wrong bytes)", async () => {
    const fakeBytes = new Uint8Array([0x00, 0x00, 0x00, 0x00]);
    const result = await verifyFileSignature(
      fakeBytes.buffer,
      "application/pdf",
    );
    expect(result.valid).toBe(false);
    expect(result.error).toContain("signature");
  });

  it("should verify JPEG signature", async () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
    const result = await verifyFileSignature(jpegBytes.buffer, "image/jpeg");
    expect(result.valid).toBe(true);
  });

  it("should verify PNG signature", async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const result = await verifyFileSignature(pngBytes.buffer, "image/png");
    expect(result.valid).toBe(true);
  });

  it("should verify GIF87a signature", async () => {
    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]);
    const result = await verifyFileSignature(gifBytes.buffer, "image/gif");
    expect(result.valid).toBe(true);
  });

  it("should verify GIF89a signature", async () => {
    const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    const result = await verifyFileSignature(gifBytes.buffer, "image/gif");
    expect(result.valid).toBe(true);
  });

  it("should verify the complete WebP RIFF header", async () => {
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0,
      0x57, 0x45, 0x42, 0x50,
    ]);
    expect(
      (await verifyFileSignature(webpBytes.buffer, "image/webp")).valid,
    ).toBe(true);
  });

  it("should reject a RIFF file that is not WebP", async () => {
    const riffBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0,
      0x41, 0x56, 0x49, 0x20,
    ]);
    expect(
      (await verifyFileSignature(riffBytes.buffer, "image/webp")).valid,
    ).toBe(false);
  });

  it("should allow unknown MIME types (with warning)", async () => {
    const consoleSpy = jest.spyOn(console, "warn").mockImplementation();
    const bytes = new Uint8Array([0x00, 0x00]);
    const result = await verifyFileSignature(
      bytes.buffer,
      "application/octet-stream",
    );
    expect(result.valid).toBe(true);
    consoleSpy.mockRestore();
  });

  it("should detect renamed executable disguised as PDF", async () => {
    // MZ header (EXE) claimed as PDF
    const exeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
    const result = await verifyFileSignature(
      exeBytes.buffer,
      "application/pdf",
    );
    expect(result.valid).toBe(false);
  });
});

// ============================================
// scanForMaliciousContent
// ============================================
describe("scanForMaliciousContent", () => {
  it("should accept clean text content", () => {
    expect(scanForMaliciousContent("Hello, World!").valid).toBe(true);
    expect(scanForMaliciousContent("This is a normal document.").valid).toBe(
      true,
    );
  });

  it("should detect <script> tags", () => {
    const result = scanForMaliciousContent('<script>alert("xss")</script>');
    expect(result.valid).toBe(false);
    expect(result.error).toContain("malicious");
  });

  it("should detect javascript: protocol", () => {
    const result = scanForMaliciousContent("javascript:alert(1)");
    expect(result.valid).toBe(false);
  });

  it("should detect onerror event handlers", () => {
    const result = scanForMaliciousContent("<img onerror=alert(1)>");
    expect(result.valid).toBe(false);
  });

  it("should detect onload event handlers", () => {
    const result = scanForMaliciousContent("<body onload=alert(1)>");
    expect(result.valid).toBe(false);
  });

  it("should detect SQL injection patterns (DROP TABLE)", () => {
    const result = scanForMaliciousContent("DROP TABLE users FROM database");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("SQL");
  });

  it("should detect SQL injection (DELETE FROM)", () => {
    const result = scanForMaliciousContent("DELETE everything FROM users");
    expect(result.valid).toBe(false);
  });

  it("should not flag normal text with SQL-like words", () => {
    expect(scanForMaliciousContent("How to drop a course").valid).toBe(true);
    // Note: "Delete ... from" triggers SQL pattern (\bDELETE\b.*\bFROM\b)
    // This is intentionally strict for security
    expect(scanForMaliciousContent("Please remove this line").valid).toBe(true);
  });
});

// ============================================
// generateSafeFilePath
// ============================================
describe("generateSafeFilePath", () => {
  it("should include userId in path", () => {
    const result = generateSafeFilePath("user-123", "test.pdf");
    expect(result).toContain("user-123");
  });

  it("should include prefix in path", () => {
    const result = generateSafeFilePath("user-123", "test.pdf", "avatars");
    expect(result.startsWith("avatars/")).toBe(true);
  });

  it("should default prefix to resources", () => {
    const result = generateSafeFilePath("user-123", "test.pdf");
    expect(result.startsWith("resources/")).toBe(true);
  });

  it("should preserve file extension", () => {
    const result = generateSafeFilePath("user-123", "document.pdf");
    expect(result.endsWith(".pdf")).toBe(true);
  });

  it("should add timestamp for uniqueness", () => {
    const result1 = generateSafeFilePath("user-123", "test.pdf");
    const result2 = generateSafeFilePath("user-123", "test.pdf");
    // Paths should be unique (different timestamps/random suffixes)
    // They may be the same if called instantly, so just check format
    expect(result1).toMatch(/^resources\/user-123\/\d+-[a-z0-9]+\.pdf$/);
    expect(result2).toMatch(/^resources\/user-123\/\d+-[a-z0-9]+\.pdf$/);
  });

  it("should prevent path traversal in file names", () => {
    const result = generateSafeFilePath("user-123", "../../etc/passwd.pdf");
    expect(result).not.toContain("..");
    expect(result).toContain("user-123");
  });

  it("should handle files with no extension", () => {
    const result = generateSafeFilePath("user-123", "Makefile");
    expect(result).toBeDefined();
  });
});
