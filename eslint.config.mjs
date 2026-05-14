import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.vite/**",
      "**/drizzle/**",
      "**/data/**",
      "**/uploads/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Empty catch is intentional for defensive JSON.parse / fallbacks in this codebase.
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Over-eager — fires on the common `let x = ""; try { x = ... } catch {...}` pattern.
      "no-useless-assignment": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // We use `unknown` casts and selective `any` in places where tldraw's types are weak.
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
);
