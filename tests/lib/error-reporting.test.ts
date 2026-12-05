/** @jest-environment jsdom */

import { reportComponentError } from "@/lib/error-reporting";

describe("client error reporting", () => {
  it("omits messages, component stacks, and sensitive URL query values", async () => {
    const marker = "synthetic-reset-token-marker";
    const previousNodeEnv = process.env.NODE_ENV;
    const previousFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    Reflect.set(process.env, "NODE_ENV", "development");
    global.fetch = fetchMock as typeof fetch;
    window.history.replaceState(
      {},
      "",
      `/auth/reset-password?token=${marker}`,
    );

    try {
      await reportComponentError(
        "ResetPasswordPage",
        new Error(`Sensitive component failure ${marker}`),
        { componentStack: `Private stack content ${marker}` },
      );

      const output = JSON.stringify([
        consoleSpy.mock.calls,
        fetchMock.mock.calls,
      ]);
      expect(output).toContain("errorCategory");
      expect(output).toContain("ResetPasswordPage");
      expect(output).not.toContain(marker);
      expect(output).not.toContain("Sensitive component failure");
      expect(output).not.toContain("Private stack content");
    } finally {
      consoleSpy.mockRestore();
      global.fetch = previousFetch;
      if (previousNodeEnv === undefined) {
        Reflect.deleteProperty(process.env, "NODE_ENV");
      } else {
        if (previousNodeEnv === undefined) {
          Reflect.deleteProperty(process.env, "NODE_ENV");
        } else {
          Reflect.set(process.env, "NODE_ENV", previousNodeEnv);
        }
      }
    }
  });
});
