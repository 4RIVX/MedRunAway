import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    coverage: {
      provider: "v8",
      include: [
        "server/domain/**/*.ts",
        "server/ai/**/*.ts",
        "server/repositories/**/*.ts",
        "shared/**/*.ts",
      ],
      exclude: ["**/*.test.ts", "shared/types.ts", "e2e/**"],
      reporter: ["text", "html"],
      thresholds: {
        "server/domain/**/*.ts": {
          statements: 95,
        },
      },
    },
  },
});
