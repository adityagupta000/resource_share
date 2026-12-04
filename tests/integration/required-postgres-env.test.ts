import { assertRequiredPostgresIntegration } from "./required-postgres-env";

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
});
