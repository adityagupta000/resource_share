const nextJest = require("next/jest");

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files in your test environment
  dir: "./",
});

// Add any custom config to be passed to Jest
const customJestConfig = {
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  testEnvironment: "jest-environment-jsdom",
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/$1",
    "^@/components/(.*)$": "<rootDir>/components/$1",
    "^@/lib/(.*)$": "<rootDir>/lib/$1",
    "^@/hooks/(.*)$": "<rootDir>/hooks/$1",
    "^@/app/(.*)$": "<rootDir>/app/$1",
    "^jose$": "<rootDir>/tests/mocks/jose.ts",
  },
  modulePathIgnorePatterns: [
    "<rootDir>/\\.next/",
    "<rootDir>/node_modules/",
  ],
  collectCoverageFrom: [
    "app/**/*.{js,jsx,ts,tsx}",
    "components/**/*.{js,jsx,ts,tsx}",
    "lib/**/*.{js,jsx,ts,tsx}",
    "hooks/**/*.{js,jsx,ts,tsx}",
    "!**/*.d.ts",
    "!**/node_modules/**",
    "!**/.next/**",
    "!**/coverage/**",
    "!**/tests/**",
  ],
  coverageThreshold: {
    global: {
      branches: 1,
      functions: 0.5,
      lines: 1,
      statements: 1,
    },
  },
  testMatch: ["<rootDir>/tests/**/*.test.ts", "<rootDir>/tests/**/*.test.tsx"],
  transform: {
    "^.+\\.(js|jsx)$": [
      "babel-jest",
      { presets: ["next/babel"] },
    ],
    "^.+\\.(ts|tsx)$": [
      "ts-jest",
      {
        tsconfig: {
          jsx: "react-jsx",
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
        },
      },
    ],
  },
  transformIgnorePatterns: ["node_modules/(?!(jose)/)"],
  // ============================================
  // TEST REPORTING - INDUSTRY STANDARDS
  // ============================================
  reporters: [
    "default",
    // HTML Report for detailed test results
    [
      "jest-html-reporters",
      {
        publicPath: "./test-reports",
        filename: "test-report.html",
        pageTitle: "CampusConnect Test Report",
        expand: true,
        openReport: false,
        failureDetails: true,
        logs: true,
        screenshots: false,
        preserveDirectory: false,
      },
    ],
    // JUnit XML Report for CI/CD integration (GitHub Actions, GitLab CI, etc.)
    [
      "jest-junit",
      {
        outputDirectory: "./test-reports",
        outputName: "junit.xml",
        classNameTemplate: "{classname}",
        titleTemplate: "{title}",
        ancestorSeparator: " › ",
        usePathAsClassName: true,
      },
    ],
  ],
  coverageReporters: [
    "text",
    "text-summary",
    "lcov",
    "html",
    "json-summary",
    "json",
  ],
  coverageDirectory: "./test-reports/coverage",
};

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async
module.exports = createJestConfig(customJestConfig);
