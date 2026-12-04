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

  it("fails when an expected suite has no passing tests", () => {
    const report = {
      testResults: REQUIRED_POSTGRES_SUITES.map((name) => ({
        name: `/workspace/${name}`,
        status: "passed",
        assertionResults: [{ status: "pending" }],
      })),
    };

    expect(getRequiredSuiteResultErrors(report)).toHaveLength(
      REQUIRED_POSTGRES_SUITES.length,
    );
  });

  it("allows an optional skipped test when the suite itself ran", () => {
    const report = {
      testResults: REQUIRED_POSTGRES_SUITES.map((name, index) => ({
        name: `/workspace/${name}`,
        status: "passed",
        assertionResults:
          index === 2
            ? [{ status: "passed" }, { status: "pending" }]
            : [{ status: "passed" }],
      })),
    };

    expect(getRequiredSuiteResultErrors(report)).toEqual([]);
  });
});
