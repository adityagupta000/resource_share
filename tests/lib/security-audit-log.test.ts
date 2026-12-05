/** @jest-environment node */

import { query } from "@/lib/database/client";
import {
  logSecurityEvent,
  SecurityEventType,
  SecurityLog,
  SecuritySeverity,
} from "@/lib/security/audit-log";

jest.mock("@/lib/database/client", () => ({
  query: jest.fn(),
}));

const queryMock = jest.mocked(query);
let infoSpy: jest.SpyInstance;

function getRecordedValues() {
  const call = queryMock.mock.calls[0];
  if (!call) {
    throw new Error("Expected an audit database insert");
  }
  const values = call[1];
  if (!values) {
    throw new Error("Expected audit insert values");
  }
  return values;
}

describe("security audit writer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    infoSpy = jest.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("stores only the validated identifier, IP, and fixed failure reason", async () => {
    const email = "student@example.test";
    const password = "Synthetic-Password-123!";
    queryMock.mockResolvedValueOnce({ rows: [] } as never);

    await SecurityLog.loginFailed(email, "203.0.113.20", "invalid_credentials");

    const values = getRecordedValues();
    expect(values).toEqual([
      SecurityEventType.LOGIN_FAILED,
      SecuritySeverity.MEDIUM,
      null,
      "203.0.113.20",
      null,
      JSON.stringify({ email, reason: "invalid_credentials" }),
      `Login failed for ${email}: invalid_credentials`,
    ]);
    expect(JSON.stringify(values)).not.toContain(password);
    expect(JSON.stringify(values)).not.toContain("cookie");
    expect(JSON.stringify(values)).not.toContain("token");
    expect(JSON.stringify(values)).not.toContain("raw request body");
    const generalLog = JSON.stringify(infoSpy.mock.calls);
    expect(generalLog).not.toContain(email);
    expect(generalLog).not.toContain("203.0.113.20");
  });

  it("uses a separate category for database failure", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] } as never);

    await SecurityLog.loginDatabaseFailure(
      "student@example.test",
      "203.0.113.20",
    );

    const values = getRecordedValues();
    expect(values[0]).toBe(SecurityEventType.LOGIN_DATABASE_FAILURE);
    expect(JSON.parse(values[5] as string)).toEqual({
      email: "student@example.test",
    });
  });

  it("records malformed requests without an identifier or request body", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] } as never);

    await SecurityLog.loginRequestInvalid("203.0.113.20");

    const values = getRecordedValues();
    expect(values[0]).toBe(SecurityEventType.LOGIN_REQUEST_INVALID);
    expect(values[2]).toBeNull();
    expect(values[5]).toBe(
      JSON.stringify({ reason: "malformed_json" }),
    );
    expect(values[6]).toBe("Login request body could not be parsed");
  });

  it("does not throw when audit persistence is unavailable", async () => {
    const marker = "synthetic-audit-sensitive-details";
    const auditError = new Error(`synthetic audit database outage ${marker}`);
    queryMock.mockRejectedValueOnce(auditError);
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      logSecurityEvent({
        eventType: SecurityEventType.LOGIN_DATABASE_FAILURE,
        severity: SecuritySeverity.MEDIUM,
      }),
    ).resolves.toBeUndefined();
    const generalLog = JSON.stringify(errorSpy.mock.calls);
    expect(generalLog).toContain("security.audit_persistence_failed");
    expect(generalLog).not.toContain(marker);
  });
});
