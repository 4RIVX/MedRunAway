import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["server/**/*.ts", "shared/**/*.ts", "src/**/*.ts"],
      exclude: ["**/*.test.ts", "shared/types.ts", "server/index.ts", "e2e/**"],
      reporter: ["text", "html"],
      thresholds: {
        statements: 95,
        branches: 83,
        functions: 96,
        lines: 96,
        "server/domain/**/*.ts": {
          statements: 96,
          branches: 88,
        },
      },
    },
  },
});
