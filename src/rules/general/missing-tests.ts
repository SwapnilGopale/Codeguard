import fs from "node:fs";
import path from "node:path";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";

const CATEGORY_PATTERNS: Record<string, RegExp> = {
  service: /service/i,
  hook: /^use[A-Z]/,
  controller: /controller/i,
  reducer: /reducer/i,
};

function fileCategory(filePath: string): string | undefined {
  const base = path.basename(filePath).replace(/\.(tsx?|jsx?)$/, "");
  for (const [category, pattern] of Object.entries(CATEGORY_PATTERNS)) {
    if (pattern.test(base)) return category;
  }
  return undefined;
}

function candidateTestPaths(filePath: string): string[] {
  const ext = path.extname(filePath);
  const withoutExt = filePath.slice(0, -ext.length);
  return [`${withoutExt}.test${ext}`, `${withoutExt}.spec${ext}`];
}

export const missingTestsRule: Rule = {
  id: "CG901",
  name: "Missing test coverage",
  description:
    "Warns when a changed file matching a configured category (service, hook, ...) has no associated test file.",
  category: "testing",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: false,
  supports: (file, language) =>
    (language === "typescript" || language === "javascript") &&
    !/\.(test|spec)\.[jt]sx?$/.test(file.path),
  analyze(context: AnalysisContext): Violation[] {
    const requireTestsFor = context.config.testing?.requireTestsFor ?? [];
    if (requireTestsFor.length === 0) return [];

    const category = fileCategory(context.file.path);
    if (!category || !requireTestsFor.includes(category)) return [];

    const hasTest = candidateTestPaths(context.file.path).some((p) => fs.existsSync(p));
    if (hasTest) return [];

    const violations: Violation[] = [
      {
        ruleId: "CG901",
        severity: "info",
        message: `No test file found for "${path.basename(context.file.path)}" (category: ${category}).`,
        explanation: "This file matches a category your project requires tests for.",
        file: context.file.path,
        startLine: 1,
      },
    ];
    return violations;
  },
};
