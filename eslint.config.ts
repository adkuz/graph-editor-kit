import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import stylistic from "@stylistic/eslint-plugin";

const functionDeclarations = [
  "function",
  {
    selector: 'ExportNamedDeclaration[declaration.type="FunctionDeclaration"]',
  },
  {
    selector:
      'ExportDefaultDeclaration[declaration.type="FunctionDeclaration"]',
  },
  {
    selector:
      "VariableDeclaration[declarations.0.init.type=/^(ArrowFunctionExpression|FunctionExpression)$/]",
  },
  {
    selector:
      "ExportNamedDeclaration[declaration.declarations.0.init.type=/^(ArrowFunctionExpression|FunctionExpression)$/]",
  },
];

const moduleConstants = [
  { selector: 'Program > VariableDeclaration[kind="const"]' },
  { selector: 'Program > ExportNamedDeclaration[declaration.kind="const"]' },
];

export default [
  { ignores: ["**/dist/**", "**/coverage/**", "demo/graph-demo.html"] },
  js.configs.recommended,
  {
    plugins: { "@stylistic": stylistic },
    rules: {
      "no-var": "error",
      "prefer-const": "error",
      "@stylistic/no-multiple-empty-lines": ["error", { max: 1 }],
      "@stylistic/padding-line-between-statements": [
        "error",
        { blankLine: "always", prev: functionDeclarations, next: "*" },
        { blankLine: "always", prev: "*", next: functionDeclarations },
        { blankLine: "always", prev: moduleConstants, next: moduleConstants },
      ],
    },
  },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ["demo/**/*.tsx", "packages/react-flow/src/**/*.tsx"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: [
      "eslint.config.ts",
      "demo/build.ts",
      "packages/react-flow/scripts/**/*.ts",
      "test/**/*.ts",
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["src/**/*.ts"],
    // The current public API deliberately accepts untrusted JSON at the PG boundary.
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-control-regex": "off",
    },
  },
];
