import { assertRequiredPostgresIntegration } from "./required-postgres-env";

const {
  REQUIRED_POSTGRES_SUITES,
  getRequiredSuiteResultErrors,
}: {
  REQUIRED_POSTGRES_SUITES: readonly string[];
  getRequiredSuiteResultErrors: (report: unknown) => string[];
} = require("../../scripts/verify-required-postgres-suites.js");

const requiredFlag = "TEST_POSTGRES_INTEGRATION";
const requiredVariable = "TEST_POSTGRES_DATABASE";
const enforcementVariable = "CAMPUSCONNECT_REQUIRE_POSTGRES_INTEGRATION";
const environmentKeys = [
  requiredFlag,
  requiredVariable,
  enforcementVariable,
] as const;

describe("required PostgreSQL integration environment guard", () => {
  const previousValues = new Map<string, string | undefined>();

  beforeEach(() => {
    for (const key of environmentKeys) {
      previousValues.set(key, process.env[key]);
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of environmentKeys) {
      const previousValue = previousValues.get(key);
      if (previousValue === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previousValue;
      }
    }
  });

  it("allows opt-in suites to skip when the CI enforcement marker is absent", () => {
    expect(() =>
      assertRequiredPostgresIntegration(requiredFlag, [requiredVariable]),
    ).not.toThrow();
  });

  it("fails when CI enforcement is enabled but the suite flag is missing", () => {
    process.env[enforcementVariable] = "true";

    expect(() =>
      assertRequiredPostgresIntegration(requiredFlag, [requiredVariable]),
    ).toThrow(`${requiredFlag}=true is required`);
  });

  it("fails when CI enforcement is enabled but database settings are missing", () => {
    process.env[enforcementVariable] = "true";
    process.env[requiredFlag] = "true";

    expect(() =>
      assertRequiredPostgresIntegration(requiredFlag, [requiredVariable]),
    ).toThrow(requiredVariable);
  });

  it("requires every expected PostgreSQL suite to appear with passing tests", () => {
    const report = {
      testResults: REQUIRED_POSTGRES_SUITES.map((name) => ({
        name: `C:\\workspace\\${name.replace(/\//g, "\\")}`,
        status: "passed",
        assertionResults: [{ status: "passed" }],
      })),
    };

    expect(getRequiredSuiteResultErrors(report)).toEqual([]);
    report.testResults.pop();
    expect(
      getRequiredSuiteResultErrors(report).some((error) =>
        error.includes("did not appear in the Jest results"),
      ),
    ).toBe(true);
  });

  it("fails when an expected suite is wholly skipped", () => {
    const report = {
      testResults: REQUIRED_POSTGRES_SUITES.map((name, index) => ({
        name: `/workspace/${name}`,
        status: index === 2 ? "skipped" : "passed",
        assertionResults:
          index === 2
            ? [{ status: "pending" }]
            : [{ status: "passed" }],
      })),
    };

    expect(getRequiredSuiteResultErrors(report)).toEqual([
      expect.stringContaining("did not pass (status: skipped)"),
    ]);
  });

  it("accepts Jest's focused status for a passing suite with a pending test", () => {
    const report = {
      testResults: REQUIRED_POSTGRES_SUITES.map((name, index) => ({
        name: `/workspace/${name}`,
        status: index === 2 ? "focused" : "passed",
        assertionResults:
          index === 2
            ? [{ status: "passed" }, { status: "pending" }]
            : [{ status: "passed" }],
      })),
    };

    expect(getRequiredSuiteResultErrors(report)).toEqual([]);
  });

  it("fails when an expected suite has a failing test", () => {
    const report = {
      testResults: REQUIRED_POSTGRES_SUITES.map((name, index) => ({
        name: `/workspace/${name}`,
        status: index === 2 ? "failed" : "passed",
        assertionResults:
          index === 2
            ? [{ status: "passed" }, { status: "failed" }]
            : [{ status: "passed" }],
      })),
    };

    expect(getRequiredSuiteResultErrors(report)).toEqual([
      expect.stringContaining("did not pass (status: failed)"),
    ]);
  });
});
