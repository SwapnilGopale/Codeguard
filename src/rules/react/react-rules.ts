import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import {
  findAll,
  functionName,
  isFunctionLike,
  isJsxReturning,
  isLikelyReactComponent,
  lineCount,
  positionOf,
  type FunctionLikeNode,
} from "../ast-utils.js";

function isTsxOrJsx(filePath: string): boolean {
  return /\.(tsx|jsx)$/.test(filePath);
}

function componentFunctions(sourceFile: ts.SourceFile, filePath: string): FunctionLikeNode[] {
  return findAll(sourceFile, isFunctionLike).filter(
    (fn) => fn.body !== undefined && isLikelyReactComponent(fn, filePath) && isJsxReturning(fn),
  );
}

export const largeComponentRule: Rule = {
  id: "CG401",
  name: "Large React component",
  description: "Flags React components longer than the configured maximum line count.",
  category: "react",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (file, language) =>
    (language === "typescript" || language === "javascript") && isTsxOrJsx(file.path),
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxComponentLines;
    for (const fn of componentFunctions(context.sourceFile, context.file.path)) {
      const lines = lineCount(fn, context.sourceFile);
      if (lines > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG401",
          severity: "warning",
          message: `Component "${functionName(fn)}" is ${lines} lines long (maximum ${threshold}).`,
          explanation:
            "Large components mix layout, state, and logic. Consider splitting into smaller subcomponents or extracting logic into hooks.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};

export const tooManyUseEffectsRule: Rule = {
  id: "CG402",
  name: "Too many useEffect hooks",
  description: "Flags components using more useEffect calls than the configured maximum.",
  category: "react",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (file, language) =>
    (language === "typescript" || language === "javascript") && isTsxOrJsx(file.path),
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxUseEffects;
    for (const fn of componentFunctions(context.sourceFile, context.file.path)) {
      const calls = findAll(fn, ts.isCallExpression).filter(
        (call) => ts.isIdentifier(call.expression) && call.expression.text === "useEffect",
      );
      if (calls.length > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG402",
          severity: "warning",
          message: `Component "${functionName(fn)}" declares ${calls.length} useEffect hooks (maximum ${threshold}).`,
          explanation:
            "Many effects in one component usually signal it's managing too many independent concerns. Consider custom hooks per concern.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};

const DIRECT_API_CALLEES = new Set(["fetch", "XMLHttpRequest"]);

function isDirectApiCall(call: ts.CallExpression | ts.NewExpression): boolean {
  const expr = call.expression;
  if (ts.isIdentifier(expr) && DIRECT_API_CALLEES.has(expr.text)) return true;
  if (ts.isIdentifier(expr) && expr.text === "axios") return true;
  if (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === "axios"
  ) {
    return true;
  }
  return false;
}

export const directApiCallRule: Rule = {
  id: "CG403",
  name: "Direct API call in component",
  description: "Flags fetch/axios/XMLHttpRequest calls made directly inside React components.",
  category: "react",
  severity: "error",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (file, language) =>
    (language === "typescript" || language === "javascript") && isTsxOrJsx(file.path),
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const allowlist = new Set(
      (context.config as unknown as { react?: { approvedApiPatterns?: string[] } }).react
        ?.approvedApiPatterns ?? [],
    );
    for (const fn of componentFunctions(context.sourceFile, context.file.path)) {
      const calls: (ts.CallExpression | ts.NewExpression)[] = [
        ...findAll(fn, ts.isCallExpression),
        ...findAll(fn, ts.isNewExpression),
      ];
      for (const call of calls) {
        if (!isDirectApiCall(call)) continue;
        const text = call.getText(context.sourceFile);
        if ([...allowlist].some((pattern) => text.includes(pattern))) continue;
        const pos = positionOf(context.sourceFile, call.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG403",
          severity: "error",
          message: "Direct API call detected inside React component.",
          explanation:
            "Keeping network logic outside presentation components improves testability and separation of concerns.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
          suggestion: "Expected flow: Component → Hook → Service → API.",
        });
      }
    }
    return violations;
  },
};

export const excessivePropsRule: Rule = {
  id: "CG405",
  name: "Excessive props",
  description: "Flags components whose destructured props exceed the configured maximum.",
  category: "react",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (file, language) =>
    (language === "typescript" || language === "javascript") && isTsxOrJsx(file.path),
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const threshold = context.config.thresholds.maxProps;
    for (const fn of componentFunctions(context.sourceFile, context.file.path)) {
      const firstParam = fn.parameters[0];
      if (!firstParam) continue;
      let propCount = 0;
      if (ts.isObjectBindingPattern(firstParam.name)) {
        propCount = firstParam.name.elements.length;
      } else if (
        firstParam.type &&
        ts.isTypeLiteralNode(firstParam.type)
      ) {
        propCount = firstParam.type.members.length;
      }
      if (propCount > threshold) {
        const pos = positionOf(context.sourceFile, fn.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG405",
          severity: "warning",
          message: `Component "${functionName(fn)}" accepts ${propCount} props (maximum ${threshold}).`,
          explanation:
            "A large prop surface makes a component hard to reuse and test. Consider grouping related props or splitting the component.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};
