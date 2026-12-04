const requiredPostgresIntegrationVariable =
  "CAMPUSCONNECT_REQUIRE_POSTGRES_INTEGRATION";

export function assertRequiredPostgresIntegration(
  enableFlag: string,
  requiredEnvironment: readonly string[],
): void {
  if (process.env[requiredPostgresIntegrationVariable] !== "true") {
    return;
  }

  if (process.env[enableFlag] !== "true") {
    throw new Error(
      `${enableFlag}=true is required when ${requiredPostgresIntegrationVariable}=true.`,
    );
  }

  const missing = requiredEnvironment.filter(
    (name) => !process.env[name]?.trim(),
  );
  if (missing.length > 0) {
    throw new Error(
      `Missing required PostgreSQL integration environment: ${missing.join(", ")}.`,
    );
  }
}
