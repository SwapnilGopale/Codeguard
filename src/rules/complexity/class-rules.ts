import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { findAll, lineCount, positionOf } from "../ast-utils.js";

function className(node: ts.ClassDeclaration | ts.ClassExpression): string {
  return node.name?.text ?? "<anonymous class>";
}

export const largeClassRule: Rule = {
  id: "CG105",
  name: "Large class",
  description: "Flags classes longer than the configured maximum line count.",
  category: "complexity",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxClassLines;
    const classes = findAll(
      context.sourceFile,
      (n): n is ts.ClassDeclaration | ts.ClassExpression =>
        ts.isClassDeclaration(n) || ts.isClassExpression(n),
    );
    for (const cls of classes) {
      const lines = lineCount(cls, context.sourceFile);
      if (lines > threshold) {
        const pos = positionOf(context.sourceFile, cls.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG105",
          severity: "warning",
          message: `Class "${className(cls)}" is ${lines} lines long (maximum ${threshold}).`,
          explanation:
            "Large classes tend to accumulate multiple responsibilities. Consider splitting into smaller, focused classes.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};

export const tooManyMethodsRule: Rule = {
  id: "CG106",
  name: "Too many methods",
  description: "Flags classes with more methods than the configured maximum.",
  category: "complexity",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxMethods;
    const classes = findAll(
      context.sourceFile,
      (n): n is ts.ClassDeclaration | ts.ClassExpression =>
        ts.isClassDeclaration(n) || ts.isClassExpression(n),
    );
    for (const cls of classes) {
      const methodCount = cls.members.filter(
        (m) => ts.isMethodDeclaration(m) || ts.isGetAccessor(m) || ts.isSetAccessor(m),
      ).length;
      if (methodCount > threshold) {
        const pos = positionOf(context.sourceFile, cls.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG106",
          severity: "warning",
          message: `Class "${className(cls)}" has ${methodCount} methods (maximum ${threshold}).`,
          explanation:
            "A large number of methods often indicates a class doing too much. Consider splitting responsibilities across multiple classes.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};
