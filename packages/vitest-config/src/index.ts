import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Not every project has both kinds of test.
    passWithNoTests: true,
    restoreMocks: true,
    unstubEnvs: true,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
      reporter: ["text", "html", "lcov"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "service",
          include: ["tests/**/*.test.ts"],
          // Starting containers is slow.
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
