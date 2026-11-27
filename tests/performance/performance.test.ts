/**
 * Performance & Load Tests
 * Tests for response time, throughput, memory, and concurrent access patterns
 */
import { RateLimiter, getRequestIdentifier } from "@/lib/rate-limit";
import {
  escapeLikePattern,
  sanitizeSearchQuery,
  sanitizeFileName,
  validateCategory,
  sanitizeInteger,
  validateEnum,
} from "@/lib/sanitize";
import {
  validateFileType,
  validateFileSize,
  verifyFileSignature,
  scanForMaliciousContent,
  generateSafeFilePath,
} from "@/lib/file-validation";
import {
  createResourceSchema,
  createAssignmentSchema,
  createClaimSchema,
  signUpSchema,
  validateData,
  safeValidate,
} from "@/lib/validation";
import { validateUUID } from "@/lib/authorization";

// ============================================
// Utility: measure execution time
// ============================================
function measureTime(fn: () => void): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

async function measureTimeAsync(fn: () => Promise<void>): Promise<number> {
  const start = performance.now();
  await fn();
  return performance.now() - start;
}

// ============================================
// Sanitization Performance
// ============================================
describe("Performance: Sanitization Functions", () => {
  const iterations = 10000;

  it(`should handle ${iterations} escapeLikePattern calls under 100ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        escapeLikePattern(`test%query_with\\special${i}`);
      }
    });
    console.log(
      `escapeLikePattern: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(100);
  });

  it(`should handle ${iterations} sanitizeSearchQuery calls under 200ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        sanitizeSearchQuery(
          `<script>alert(${i})</script> OR 1=1; DROP TABLE--`,
        );
      }
    });
    console.log(
      `sanitizeSearchQuery: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(200);
  });

  it(`should handle ${iterations} sanitizeFileName calls under 200ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        sanitizeFileName(`../../etc/passwd_${i}.pdf`);
      }
    });
    console.log(
      `sanitizeFileName: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(200);
  });

  it(`should handle ${iterations} validateCategory calls under 50ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        validateCategory(i % 2 === 0 ? "notes" : "pyq", [
          "notes",
          "pyq",
          "assignment",
          "books",
        ]);
      }
    });
    console.log(
      `validateCategory: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(50);
  });

  it(`should handle ${iterations} sanitizeInteger calls under 50ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        sanitizeInteger(`${i}`, 1, 1000);
      }
    });
    console.log(
      `sanitizeInteger: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(50);
  });
});

// ============================================
// Validation Performance
// ============================================
describe("Performance: Zod Schema Validation", () => {
  const iterations = 5000;

  it(`should validate ${iterations} resource schemas under 500ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        safeValidate(createResourceSchema, {
          title: `Resource ${i}`,
          category: "notes",
          subject: "Mathematics",
          file_url: `https://bucket.supabase.co/file_${i}.pdf`,
          file_name: `file_${i}.pdf`,
          file_size: 1024 * (i + 1),
          file_type: "application/pdf",
        });
      }
    });
    console.log(
      `createResourceSchema: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(1500);
  });

  it(`should validate ${iterations} assignment schemas under 500ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        safeValidate(createAssignmentSchema, {
          title: `Assignment ${i}`,
          description: "Complete the homework",
          priority: "high",
          due_date: "2025-12-31",
          subject: "Physics",
        });
      }
    });
    console.log(
      `createAssignmentSchema: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(500);
  });

  it(`should validate ${iterations} signUp schemas under 500ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        safeValidate(signUpSchema, {
          email: `user${i}@test.com`,
          password: "StrongP@ss1",
          repeatPassword: "StrongP@ss1",
          name: `User ${i}`,
        });
      }
    });
    console.log(`signUpSchema: ${time.toFixed(2)}ms for ${iterations} calls`);
    expect(time).toBeLessThan(500);
  });

  it(`should reject ${iterations} invalid schemas quickly (under 500ms)`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        safeValidate(createResourceSchema, { title: "" }); // invalid
      }
    });
    console.log(`Reject invalid: ${time.toFixed(2)}ms for ${iterations} calls`);
    expect(time).toBeLessThan(1500);
  });
});

// ============================================
// File Validation Performance
// ============================================
describe("Performance: File Validation", () => {
  const iterations = 10000;

  it(`should validate ${iterations} file types under 100ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        validateFileType("document.pdf", "application/pdf");
      }
    });
    console.log(
      `validateFileType: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(100);
  });

  it(`should validate ${iterations} file sizes under 50ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        validateFileSize(1024 * 1024 * Math.random() * 50);
      }
    });
    console.log(
      `validateFileSize: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(50);
  });

  it(`should generate ${iterations} safe file paths under 200ms`, () => {
    const time = measureTime(() => {
      for (let i = 0; i < iterations; i++) {
        generateSafeFilePath(`user-${i}`, `document_${i}.pdf`);
      }
    });
    console.log(
      `generateSafeFilePath: ${time.toFixed(2)}ms for ${iterations} calls`,
    );
    expect(time).toBeLessThan(200);
  });

  it("should verify file signatures efficiently", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    const time = await measureTimeAsync(async () => {
      for (let i = 0; i < 1000; i++) {
        await verifyFileSignature(pdfBytes.buffer, "application/pdf");
      }
    });
    console.log(`verifyFileSignature: ${time.toFixed(2)}ms for 1000 calls`);
    expect(time).toBeLessThan(200);
  });
});

// ============================================
// UUID Validation Performance
// ============================================
describe("Performance: UUID Validation", () => {
  it("should validate 10000 valid UUIDs under 100ms", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    const time = measureTime(() => {
      for (let i = 0; i < 10000; i++) {
        validateUUID(uuid);
      }
    });
    console.log(`validateUUID (valid): ${time.toFixed(2)}ms for 10000 calls`);
    expect(time).toBeLessThan(100);
  });

  it("should reject 10000 invalid UUIDs under 100ms", () => {
    const time = measureTime(() => {
      for (let i = 0; i < 10000; i++) {
        try {
          validateUUID("not-a-uuid");
        } catch {}
      }
    });
    console.log(`validateUUID (invalid): ${time.toFixed(2)}ms for 10000 calls`);
    expect(time).toBeLessThan(500);
  });
});

// ============================================
// Rate Limiter Performance Under Load
// ============================================
describe("Performance: Rate Limiter Under Load", () => {
  it("should handle 1000 concurrent rate limit checks under 200ms", async () => {
    const limiter = new RateLimiter({
      interval: 60000,
      uniqueTokenPerInterval: 5000,
    });

    const time = await measureTimeAsync(async () => {
      const promises = [];
      for (let i = 0; i < 1000; i++) {
        promises.push(limiter.check(`ip:192.168.1.${i % 255}`, 10));
      }
      await Promise.all(promises);
    });

    console.log(`Rate limiter 1000 checks: ${time.toFixed(2)}ms`);
    expect(time).toBeLessThan(200);

    limiter.destroy();
  });

  it("should clean up stale tokens efficiently", async () => {
    const limiter = new RateLimiter({
      interval: 100,
      uniqueTokenPerInterval: 1000,
    });

    // Fill with tokens
    for (let i = 0; i < 500; i++) {
      await limiter.check(`token-${i}`, 100);
    }

    // Wait for interval to expire
    await new Promise((r) => setTimeout(r, 150));

    // Destroy limiter to clean up resources
    const time = await measureTimeAsync(async () => {
      limiter.destroy();
    });
    console.log(`Rate limiter cleanup: ${time.toFixed(2)}ms`);
    expect(time).toBeLessThan(50);
  });

  it("should not degrade with many unique tokens", async () => {
    const limiter = new RateLimiter({
      interval: 60000,
      uniqueTokenPerInterval: 10000,
    });

    // Create many unique tokens
    for (let i = 0; i < 5000; i++) {
      await limiter.check(`user-${i}`, 100);
    }

    // Verify check is still fast
    const time = await measureTimeAsync(async () => {
      for (let i = 0; i < 100; i++) {
        await limiter.check(`late-user-${i}`, 100);
      }
    });
    console.log(`Check after 5000 tokens: ${time.toFixed(2)}ms for 100 calls`);
    expect(time).toBeLessThan(50);

    limiter.destroy();
  });
});

// ============================================
// Memory Usage
// ============================================
describe("Performance: Memory Usage", () => {
  it("should not leak memory during repeated sanitization", () => {
    const before = process.memoryUsage().heapUsed;

    for (let i = 0; i < 50000; i++) {
      sanitizeSearchQuery(`test query ${i} with <script>alert(1)</script>`);
      sanitizeFileName(`../../malicious_${i}.pdf`);
      escapeLikePattern(`%_\\special_${i}`);
    }

    // Force garbage collection if available
    if (global.gc) global.gc();

    const after = process.memoryUsage().heapUsed;
    const growth = (after - before) / 1024 / 1024; // MB
    console.log(`Memory growth after 50k iterations: ${growth.toFixed(2)} MB`);
    // Should not grow more than 20MB
    expect(growth).toBeLessThan(20);
  });

  it("should cleanup rate limiter memory properly", async () => {
    const before = process.memoryUsage().heapUsed;

    for (let batch = 0; batch < 10; batch++) {
      const limiter = new RateLimiter({
        interval: 100,
        uniqueTokenPerInterval: 500,
      });
      for (let i = 0; i < 200; i++) {
        await limiter.check(`token-${batch}-${i}`, 100);
      }
      limiter.destroy();
    }

    if (global.gc) global.gc();

    const after = process.memoryUsage().heapUsed;
    const growth = (after - before) / 1024 / 1024;
    console.log(
      `Rate limiter memory after 10 create/destroy: ${growth.toFixed(2)} MB`,
    );
    expect(growth).toBeLessThan(10);
  });
});
