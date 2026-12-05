/** @jest-environment node */

import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

describe("safe error logging", () => {
  it("omits error messages and unapproved query context", () => {
    const canary = "synthetic-canary-do-not-log-01";
    const consoleError = jest.spyOn(console, "error").mockImplementation();

    try {
      logSafeError(
        "database.query_failed",
        new Error(`query rejected for ${canary}`),
        {
          operation: "SELECT",
          stage: "database_read",
          requestId: "c548c226-f8f2-4c12-9dab-8572c349a2f6",
          userId: canary,
          email: canary,
          token: canary,
          rawDestination: `/dashboard?next=${canary}`,
          sql: `SELECT '${canary}'`,
          params: canary,
        },
      );

      const output = consoleError.mock.calls.flat().join("\n");
      expect(output).toContain("database.query_failed");
      expect(output).not.toContain(canary);
      expect(output).not.toContain('"sql"');
      expect(output).not.toContain('"params"');
      expect(output).not.toContain('"userId"');
      expect(output).not.toContain('"email"');
      expect(output).not.toContain('"token"');
      expect(output).not.toContain('"rawDestination"');
      expect(output).toContain('"stage":"database_read"');
      expect(output).toContain('"requestId":"c548c226-f8f2-4c12-9dab-8572c349a2f6"');
    } finally {
      consoleError.mockRestore();
    }
  });

  it("uses only constrained error codes or error names as categories", () => {
    const sensitiveMarker = "synthetic-token-and-connection-string";
    const sqlError = Object.assign(
      new Error(`query rejected with ${sensitiveMarker}`),
      { code: "23505" },
    );
    const unsafeCodeError = Object.assign(new Error("failure"), {
      code: `postgres://${sensitiveMarker}`,
    });

    expect(getSafeErrorCategory(sqlError)).toBe("23505");
    expect(getSafeErrorCategory(unsafeCodeError)).toBe("Error");
    expect(getSafeErrorCategory(sensitiveMarker)).toBe("UnknownError");
  });
});
