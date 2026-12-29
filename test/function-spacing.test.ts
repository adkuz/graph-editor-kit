import test from "node:test";
import assert from "node:assert/strict";
import { ESLint } from "eslint";

const paddingRule = "@stylistic/padding-line-between-statements";

const extraLinesRule = "@stylistic/no-multiple-empty-lines";

const overrideConfig: ESLint.Options["overrideConfig"] = {
  rules: {
    "no-unused-vars": "off",
    "@typescript-eslint/no-unused-vars": "off",
  },
};

const check = new ESLint({ overrideConfig });

const fix = new ESLint({ overrideConfig, fix: true });

for (const [description, source] of [
  ["function declarations", "function a() {}\nfunction b() {}\n"],
  [
    "exported declarations",
    "export function a() {}\nexport async function b() {}\n",
  ],
  ["arrow functions", "const a = () => 1;\nconst b = () => 2;\n"],
  [
    "exported arrow functions",
    "export const a = () => 1;\nexport const b = () => 2;\n",
  ],
  ["mixed declarations", "function a() {}\nconst b = function () {};\n"],
  [
    "nested functions",
    "function outer() {\nfunction a() {}\nfunction b() {}\n}\n",
  ],
]) {
  test(`lint requires a blank line between ${description}`, async () => {
    const [result] = await check.lintText(source, {
      filePath: "src/spacing-probe.ts",
    });
    assert.ok(
      result.messages.some((message) => message.ruleId === paddingRule),
    );
    const [fixed] = await fix.lintText(source, {
      filePath: "src/spacing-probe.ts",
    });
    assert.equal(fixed.messages.length, 0);
    assert.ok(fixed.output);
    assert.match(fixed.output, /\n\s*\n/);
  });
}

test("lint rejects multiple blank lines and fixes them to one", async () => {
  const source = "function a() {}\n\n\nfunction b() {}\n";
  const [result] = await check.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.ok(
    result.messages.some((message) => message.ruleId === extraLinesRule),
  );
  const [fixed] = await fix.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.equal(fixed.output, "function a() {}\n\nfunction b() {}\n");
  assert.equal(fixed.messages.length, 0);
});

test("fix keeps a doc comment attached to its function", async () => {
  const source = "function a() {}\n/** docs */\nfunction b() {}\n";
  const [fixed] = await fix.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.equal(
    fixed.output,
    "function a() {}\n\n/** docs */\nfunction b() {}\n",
  );
});

test("functions and module constants are separated from neighbouring statements", async () => {
  const source = [
    "function CompactTask() {}",
    "const nodeTypes = {};",
    "function Link() {}",
    "const edgeTypes = {};",
    "const nodeOrigin = [0.5, 0.5];",
    "const fitViewOptions = {};",
    "",
  ].join("\n");
  const [result] = await check.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.equal(
    result.messages.filter((message) => message.ruleId === paddingRule).length,
    5,
  );
  const [fixed] = await fix.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.equal(fixed.messages.length, 0);
  assert.equal(fixed.output, source.replaceAll("\n", "\n\n").trimEnd() + "\n");
});

test("local non-function constants can remain grouped", async () => {
  const source =
    "function f() {\n  const first = 1;\n  const second = 2;\n  return first + second;\n}\n";
  const [result] = await check.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.equal(
    result.messages.filter((message) => message.ruleId === paddingRule).length,
    0,
  );
});

test("separates exported module constants from one another", async () => {
  const source = "export const a = 1;\nexport const b = 2;\n";
  const [fixed] = await fix.lintText(source, {
    filePath: "src/spacing-probe.ts",
  });
  assert.equal(fixed.output, "export const a = 1;\n\nexport const b = 2;\n");
  assert.equal(fixed.messages.length, 0);
});
