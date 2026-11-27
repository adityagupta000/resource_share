/** @jest-environment node */

jest.mock("@/lib/auth/middleware", () => ({
  requireAuth: jest.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

jest.mock("@/lib/rate-limit", () => ({
  apiLimiter: { check: jest.fn() },
}));

import { internalServerErrorResponse } from "@/lib/api-utils";

describe("internal API error responses", () => {
  it("returns a generic response and redacts the server error message", async () => {
    const canary = "synthetic-canary-do-not-log-02";
    const consoleError = jest.spyOn(console, "error").mockImplementation();

    try {
      const response = internalServerErrorResponse(
        "database.query_failed",
        new Error(`query rejected for ${canary}`),
      );
      const body = await response.json();
      const logs = JSON.stringify(consoleError.mock.calls);

      expect(response.status).toBe(500);
      expect(body).toMatchObject({
        error: "Internal server error",
        requestId: expect.any(String),
      });
      expect(response.headers.get("x-request-id")).toBe(body.requestId);
      expect(JSON.stringify(body)).not.toContain(canary);
      expect(logs).not.toContain(canary);
    } finally {
      consoleError.mockRestore();
    }
  });
});
