"use strict";

jest.mock("argon2", () => ({ hash: jest.fn() }));
jest.mock("pg", () => ({ Pool: jest.fn() }));

const { logProvisioningFailure } = require("../../scripts/seed-admin");

describe("admin provisioning operational logs", () => {
  it("keeps database credentials and account addresses out of failure logs", () => {
    const marker = "synthetic-admin-account-password-marker";
    const error = Object.assign(
      new Error(
        `postgresql://admin@example.test:${marker}@db.example.test/app`,
      ),
      { code: "28P01" },
    );
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    try {
      logProvisioningFailure(error);

      const output = errorSpy.mock.calls
        .map(([message]) => String(message))
        .join("\n");
      expect(output).toContain("admin_provisioning_failed");
      expect(output).toContain('"code":"28P01"');
      expect(output).toContain('"run_id"');
      expect(output).not.toContain(marker);
      expect(output).not.toContain("admin@example.test");
      expect(output).not.toContain("postgresql://");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
