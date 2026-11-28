import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["./tests/setupTests.ts"],
    include: ["tests/**/*.test.ts", "tests/**/*.spec.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["dist/**", "node_modules/**", "web_client/**", "tests/**", "shared/**", "**/*.interfaces.ts"],
      reporter: ["text", "lcov"],
    },
  },
});
