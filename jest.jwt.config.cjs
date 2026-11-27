// Isolated runner: jose v6 is ESM-only and needs a Node Web Crypto environment.
module.exports = {
  rootDir: ".",
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  testEnvironment: "node",
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/$1",
  },
  testMatch: [
    "<rootDir>/tests/lib/jwt-secret.test.ts",
    "<rootDir>/tests/integration/auth-session-revocation.integration.test.ts",
    "<rootDir>/tests/integration/revoked-session-route-matrix.test.ts",
    "<rootDir>/tests/lib/logger-safe.test.ts",
    "<rootDir>/tests/api/cron-cleanup-auth.test.ts",
    "<rootDir>/tests/api/internal-error-redaction.test.ts",
    "<rootDir>/tests/lib/auth-middleware.test.ts",
    "<rootDir>/tests/middleware-api-auth.test.ts",
    "<rootDir>/tests/api/api-utils-response.test.ts",
    "<rootDir>/tests/api/lost-item-messages-access.test.ts",
    "<rootDir>/tests/api/claims.test.ts",
  ],
  transform: {
    "^.+\\.[tj]sx?$": [
      "ts-jest",
      {
        tsconfig: {
          jsx: "react-jsx",
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
          allowJs: true,
          module: "commonjs",
        },
      },
    ],
  },
  transformIgnorePatterns: ["/node_modules/(?!jose/)"],
};
