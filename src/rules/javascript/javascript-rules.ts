import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { findAll, positionOf } from "../ast-utils.js";

function isConsoleCall(call: ts.CallExpression, methods: string[]): boolean {
  if (!ts.isPropertyAccessExpression(call.expression)) return false;
  const obj = call.expression.expression;
  return (
    ts.isIdentifier(obj) &&
    obj.text === "console" &&
    methods.includes(call.expression.name.text)
  );
}

export const consoleLogRule: Rule = {
  id: "CG501",
  name: "console.log usage",
  description: "Flags console.log/debug/info calls; console.error/warn are allowed.",
  category: "javascript",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const allowedMethods = new Set(
      (context.config as unknown as { javascript?: { allowedConsoleMethods?: string[] } })
        .javascript?.allowedConsoleMethods ?? ["error", "warn"],
    );
    const violations: Violation[] = [];
    const calls = findAll(context.sourceFile, ts.isCallExpression);
    for (const call of calls) {
      if (!ts.isPropertyAccessExpression(call.expression)) continue;
      const obj = call.expression.expression;
      if (!ts.isIdentifier(obj) || obj.text !== "console") continue;
      const method = call.expression.name.text;
      if (allowedMethods.has(method)) continue;
      const pos = positionOf(context.sourceFile, call.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG501",
        severity: "warning",
        message: `console.${method}() detected.`,
        explanation:
          "Console statements left in application code are usually debugging leftovers and can leak information in production.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
        fixable: true,
      });
    }
    return violations;
  },
};

export const debuggerStatementRule: Rule = {
  id: "CG502",
  name: "debugger statement",
  description: "Flags `debugger;` statements.",
  category: "javascript",
  severity: "error",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const statements = findAll(context.sourceFile, ts.isDebuggerStatement);
    for (const node of statements) {
      const pos = positionOf(context.sourceFile, node.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG502",
        severity: "error",
        message: "`debugger;` statement left in code.",
        explanation: "Debugger statements halt execution in browsers with dev tools open and must never ship.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
        fixable: true,
      });
    }
    return violations;
  },
};

export const emptyCatchBlockRule: Rule = {
  id: "CG503",
  name: "Empty catch block",
  description: "Flags catch blocks with no statements.",
  category: "javascript",
  severity: "error",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const clauses = findAll(context.sourceFile, ts.isCatchClause);
    for (const clause of clauses) {
      const statements = clause.block.statements;
      const hasOnlyComments = statements.length === 0;
      if (hasOnlyComments) {
        const pos = positionOf(context.sourceFile, clause.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG503",
          severity: "error",
          message: "Empty catch block silently swallows errors.",
          explanation:
            "Errors caught and ignored make debugging production issues extremely difficult. At minimum, log the error or explain why it's safe to ignore.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};

export const swallowedErrorRule: Rule = {
  id: "CG504",
  name: "Swallowed error",
  description:
    "Flags catch blocks whose body never references the caught error (e.g. only logs a generic message).",
  category: "javascript",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const clauses = findAll(context.sourceFile, ts.isCatchClause);
    for (const clause of clauses) {
      if (!clause.variableDeclaration || clause.block.statements.length === 0) continue;
      const bindingName = clause.variableDeclaration.name;
      if (!ts.isIdentifier(bindingName)) continue;
      const errorName = bindingName.text;

      const identifiersUsed = findAll(
        clause.block,
        (n): n is ts.Identifier => ts.isIdentifier(n) && n.text === errorName,
      );
      if (identifiersUsed.length === 0) {
        const pos = positionOf(context.sourceFile, clause.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG504",
          severity: "warning",
          message: `Caught error "${errorName}" is never used in the catch block.`,
          explanation:
            "If the error's details aren't logged or handled, failures become invisible. Reference the error (log it, rethrow it, or include it in the response) or rename it to `_${errorName}` to signal it's intentionally unused.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }
    return violations;
  },
};
