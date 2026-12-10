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
        statements: 92,
        branches: 79,
        "server/domain/**/*.ts": {
          statements: 95,
          branches: 87,
        },
      },
    },
  },
});
