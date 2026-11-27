/** @jest-environment node */

import { logSafeError } from "@/lib/logger";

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
          sql: `SELECT '${canary}'`,
          params: canary,
        },
      );

      const output = JSON.stringify(consoleError.mock.calls);
      expect(output).toContain("database.query_failed");
      expect(output).not.toContain(canary);
      expect(output).not.toContain('"sql"');
      expect(output).not.toContain('"params"');
    } finally {
      consoleError.mockRestore();
    }
  });
});
