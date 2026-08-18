import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { findAll, isLikelyReactComponent, isJsxReturning, positionOf, isFunctionLike, type FunctionLikeNode } from "../ast-utils.js";

const CHAINABLE_ARRAY_METHODS = new Set([
  "filter",
  "map",
  "sort",
  "reduce",
  "flatMap",
  "find",
  "some",
  "every",
]);

/** Counts how many chained array-method calls make up a call expression, e.g. `a.filter().map().sort()` -> 3. */
function chainLength(call: ts.CallExpression): number {
  let count = 0;
  let current: ts.Expression = call;
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    if (CHAINABLE_ARRAY_METHODS.has(current.expression.name.text)) count++;
    current = current.expression.expression;
  }
  return count;
}

function isInsideJsx(node: ts.Node): boolean {
  let parent = node.parent;
  while (parent) {
    if (ts.isJsxExpression(parent)) return true;
    if (isFunctionLike(parent)) return false;
    parent = parent.parent;
  }
  return false;
}

export const businessLogicInJsxRule: Rule = {
  id: "CG404",
  name: "Business logic inside JSX",
  description:
    "Flags long chains of array transformations (filter/map/sort/reduce...) written directly inline inside JSX.",
  category: "react",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (file, language) =>
    (language === "typescript" || language === "javascript") && /\.(tsx|jsx)$/.test(file.path),
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const components = findAll(context.sourceFile, isFunctionLike).filter(
      (fn): fn is FunctionLikeNode =>
        fn.body !== undefined &&
        isLikelyReactComponent(fn, context.file.path) &&
        isJsxReturning(fn),
    );

    for (const component of components) {
      const calls = findAll(component, ts.isCallExpression);
      const seenStarts = new Set<number>();
      for (const call of calls) {
        if (!isInsideJsx(call)) continue;
        const length = chainLength(call);
        // Only flag the outermost call in a chain, and only sufficiently long chains.
        if (length < 3) continue;
        if (seenStarts.has(call.getStart(context.sourceFile))) continue;
        seenStarts.add(call.getStart(context.sourceFile));

        const pos = positionOf(context.sourceFile, call.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG404",
          severity: "info",
          message: `Chain of ${length} array transformations written inline inside JSX.`,
          explanation:
            "Long inline transformations reduce JSX readability. Consider computing the derived list with useMemo or a helper function before the return statement.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};
