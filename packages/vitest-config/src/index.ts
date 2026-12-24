import { configDefaults, defineConfig } from "vitest/config";

const SERVICE_TESTS = "src/**/*.service.test.ts";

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
          exclude: [...configDefaults.exclude, SERVICE_TESTS],
        },
      },
      {
        extends: true,
        test: {
          name: "service",
          include: [SERVICE_TESTS],
          // Starting containers is slow.
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
