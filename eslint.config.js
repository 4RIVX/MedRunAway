import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "dist-server/**",
      "coverage/**",
      "node_modules/**",
      ".idea/**",
      ".agentbridge/**",
      ".refact/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked.map((config) => ({
    ...config,
    files: ["**/*.ts"],
  })),
  {
    files: ["**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "server",
                "server/*",
                "../server",
                "../server/*",
                "../../server",
                "../../server/*",
              ],
              message:
                "Client modules must not import server implementation code.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["**/*.js", "**/*.config.ts"],
    languageOptions: {
      globals: globals.node,
    },
  },
);
