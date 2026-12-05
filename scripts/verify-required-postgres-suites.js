const fs = require("node:fs");

const REQUIRED_POSTGRES_SUITES = [
  "tests/integration/auth-session-revocation.integration.test.ts",
  "tests/integration/auth-token-lifecycle.integration.test.ts",
  "tests/integration/auth-signup-preservation.integration.test.ts",
  "tests/integration/phase03-database-roles.integration.test.ts",
  "tests/integration/admin-account-actions.integration.test.ts",
  "tests/integration/phase07-conversations-postgres.integration.test.ts",
  "tests/integration/private-uploads-postgres.integration.test.ts",
  "tests/integration/server-page-access.integration.test.ts",
];

function getRequiredSuiteResultErrors(report) {
  if (!report || !Array.isArray(report.testResults)) {
    return ["Jest JSON report has no testResults array."];
  }

  const errors = [];
  for (const expectedPath of REQUIRED_POSTGRES_SUITES) {
    const suite = report.testResults.find(
      (result) =>
        typeof result.name === "string" &&
        result.name.replace(/\\/g, "/").endsWith(expectedPath),
    );

    if (!suite) {
      errors.push(`${expectedPath} did not appear in the Jest results.`);
      continue;
    }

    // Jest 29.7 reports "focused" when a suite has pending tests but no failures.
    if (suite.status !== "passed" && suite.status !== "focused") {
      errors.push(`${expectedPath} did not pass (status: ${suite.status}).`);
      continue;
    }

    const assertionResults = Array.isArray(suite.assertionResults)
      ? suite.assertionResults
      : [];
    if (assertionResults.some((test) => test.status === "failed")) {
      errors.push(`${expectedPath} contains failing tests.`);
      continue;
    }

    const passedTests = assertionResults.filter(
      (test) => test.status === "passed",
    ).length;
    if (passedTests === 0) {
      errors.push(`${expectedPath} ran no passing tests; it may be fully skipped.`);
    }
  }

  return errors;
}

if (require.main === module) {
  const reportPath = process.argv[2] || "test-reports/postgres-integration-results.json";
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const errors = getRequiredSuiteResultErrors(report);

  if (errors.length > 0) {
    console.error(`Required PostgreSQL suite verification failed:\n- ${errors.join("\n- ")}`);
    process.exitCode = 1;
  } else {
    for (const suitePath of REQUIRED_POSTGRES_SUITES) {
      const suite = report.testResults.find(
        (result) =>
          typeof result.name === "string" &&
          result.name.replace(/\\/g, "/").endsWith(suitePath),
      );
      const passedTests = suite.assertionResults.filter(
        (test) => test.status === "passed",
      ).length;
      console.log(`Verified ${suitePath}: ${passedTests} passing test(s).`);
    }
  }
}

module.exports = {
  REQUIRED_POSTGRES_SUITES,
  getRequiredSuiteResultErrors,
};
