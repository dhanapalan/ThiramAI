import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: "src",
  globalSetup: "<rootDir>/__tests__/globalSetup.ts",
  testMatch: ["**/__tests__/**/*.test.ts"],
  moduleNameMapper: {
    "^../db$": "<rootDir>/__tests__/mocks/db.ts",
    "^../../db$": "<rootDir>/__tests__/mocks/db.ts",
    "^../logger$": "<rootDir>/__tests__/mocks/logger.ts",
    "^../../logger$": "<rootDir>/__tests__/mocks/logger.ts",
  },
  // Don't apply module mapper for api tests (they hit live docker)
  projects: [
    {
      displayName: "unit",
      preset: "ts-jest",
      testEnvironment: "node",
      rootDir: "src",
      testMatch: ["**/__tests__/unit/**/*.test.ts"],
      moduleNameMapper: {
        "^../db$": "<rootDir>/__tests__/mocks/db.ts",
        "^../../db$": "<rootDir>/__tests__/mocks/db.ts",
        "^../logger$": "<rootDir>/__tests__/mocks/logger.ts",
        "^../../logger$": "<rootDir>/__tests__/mocks/logger.ts",
        "^nodemailer$": "<rootDir>/__tests__/mocks/nodemailer.ts",
      },
    },
    {
      displayName: "api",
      preset: "ts-jest",
      testEnvironment: "node",
      rootDir: "src",
      globalSetup: "<rootDir>/__tests__/globalSetup.ts",
      testMatch: ["**/__tests__/api/**/*.test.ts"],
    },
  ],
};

export default config;
