import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import {
  countParameters,
  cyclomaticComplexity,
  findAll,
  functionName,
  isFunctionLike,
  lineCount,
  maxNestingDepth,
  positionOf,
} from "../ast-utils.js";

function allFunctions(sourceFile: ts.SourceFile) {
  return findAll(sourceFile, isFunctionLike).filter((fn) => fn.body !== undefined);
}

export const highComplexityRule: Rule = {
  id: "CG101",
  name: "Function complexity",
  description: "Flags functions whose cyclomatic complexity exceeds the configured threshold.",
  category: "complexity",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxComplexity;
    for (const fn of allFunctions(context.sourceFile)) {
      const complexity = cyclomaticComplexity(fn);
      if (complexity > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG101",
          severity: "warning",
          message: `Cyclomatic complexity ${complexity} exceeds maximum allowed ${threshold}.`,
          explanation:
            "High cyclomatic complexity makes functions harder to test, reason about, and safely modify. Consider extracting branches into smaller functions.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
          suggestion: `Extract logic from "${functionName(fn)}" into smaller, single-purpose functions.`,
        });
      }
    }
    return violations;
  },
};

export const largeFunctionRule: Rule = {
  id: "CG102",
  name: "Large function",
  description: "Flags functions longer than the configured maximum line count.",
  category: "complexity",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxFunctionLines;
    for (const fn of allFunctions(context.sourceFile)) {
      const lines = lineCount(fn, context.sourceFile);
      if (lines > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG102",
          severity: "warning",
          message: `Function "${functionName(fn)}" is ${lines} lines long (maximum ${threshold}).`,
          explanation:
            "Long functions typically do too many things. Splitting them improves readability and testability.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};

export const deepNestingRule: Rule = {
  id: "CG103",
  name: "Deep nesting",
  description: "Flags functions with control-flow nesting deeper than the configured limit.",
  category: "complexity",
  severity: "error",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxNestingDepth;
    for (const fn of allFunctions(context.sourceFile)) {
      const depth = maxNestingDepth(fn);
      if (depth > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG103",
          severity: "error",
          message: `Nesting depth ${depth} exceeds maximum allowed ${threshold} in "${functionName(fn)}".`,
          explanation:
            "Deeply nested control flow is hard to follow. Consider early returns, guard clauses, or extracting nested blocks into named functions.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};

export const tooManyParametersRule: Rule = {
  id: "CG104",
  name: "Too many parameters",
  description: "Flags functions declared with more parameters than the configured maximum.",
  category: "complexity",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxParameters;
    for (const fn of allFunctions(context.sourceFile)) {
      const count = countParameters(fn);
      if (count > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG104",
          severity: "warning",
          message: `Function "${functionName(fn)}" has ${count} parameters (maximum ${threshold}).`,
          explanation:
            "Functions with many parameters are error-prone to call correctly. Consider grouping related parameters into an options object.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
          suggestion: "Group related parameters into a single options/config object.",
        });
      }
    }
    return violations;
  },
};
