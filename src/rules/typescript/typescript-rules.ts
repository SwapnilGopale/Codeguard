import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { findAll, positionOf } from "../ast-utils.js";

export const noExplicitAnyRule: Rule = {
  id: "CG451",
  name: "Avoid unnecessary any",
  description: "Flags explicit `any` type annotations.",
  category: "typescript",
  severity: "warning",
  languages: ["typescript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const anyKeywords = findAll(
      context.sourceFile,
      (n): n is ts.KeywordTypeNode => n.kind === ts.SyntaxKind.AnyKeyword,
    );
    for (const node of anyKeywords) {
      const pos = positionOf(context.sourceFile, node.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG451",
        severity: "warning",
        message: "Explicit `any` type used.",
        explanation:
          "`any` disables type checking for the value it's applied to, hiding potential bugs. Prefer a specific type, a generic, or `unknown` with narrowing.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
      });
    }
    return violations;
  },
};

export const nonNullAssertionRule: Rule = {
  id: "CG452",
  name: "Non-null assertion",
  description: "Flags non-null assertion operators (`!`) which bypass null/undefined checks.",
  category: "typescript",
  severity: "info",
  languages: ["typescript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const assertions = findAll(context.sourceFile, ts.isNonNullExpression);
    for (const node of assertions) {
      const pos = positionOf(context.sourceFile, node.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG452",
        severity: "info",
        message: `Non-null assertion used: "${node.getText(context.sourceFile)}".`,
        explanation:
          "Non-null assertions suppress the compiler's null/undefined checks. If the value can genuinely never be null here, prefer narrowing the type instead.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
      });
    }
    return violations;
  },
};

export const unsafeTypeAssertionRule: Rule = {
  id: "CG453",
  name: "Unsafe type assertion",
  description: "Flags `as` type assertions to non-primitive types, which can hide type errors.",
  category: "typescript",
  severity: "info",
  languages: ["typescript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const assertions = findAll(context.sourceFile, ts.isAsExpression);
    for (const node of assertions) {
      const typeText = node.type.getText(context.sourceFile);
      // "as const" and "as unknown" are safe, common patterns — don't flag them.
      if (typeText === "const" || typeText === "unknown") continue;
      const pos = positionOf(context.sourceFile, node.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG453",
        severity: "info",
        message: `Type assertion "as ${typeText}" bypasses structural type checking.`,
        explanation:
          "Type assertions tell the compiler to trust you instead of verifying the shape of the value. Prefer type guards or validation when the source of the value isn't already known to match.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
      });
    }
    return violations;
  },
};

export const unusedExportRule: Rule = {
  id: "CG454",
  name: "Unused export",
  description:
    "Flags exports that are not imported by any other changed/analyzed file (best-effort, single-run heuristic).",
  category: "typescript",
  severity: "info",
  languages: ["typescript"],
  defaultEnabled: false,
  supports: (_file, language) => language === "typescript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    // This is intentionally conservative: it only checks against files present
    // in the current analysis run, so it is disabled by default and best used
    // with `--all` to avoid false positives from files outside the diff.
    const exportedNames = new Set<string>();
    const exportNodes: Array<{ name: string; node: ts.Node }> = [];

    for (const stmt of context.sourceFile.statements) {
      const hasExportModifier = ts.canHaveModifiers(stmt)
        ? ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
        : false;
      if (!hasExportModifier) continue;
      if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        exportedNames.add(stmt.name.text);
        exportNodes.push({ name: stmt.name.text, node: stmt });
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            exportedNames.add(decl.name.text);
            exportNodes.push({ name: decl.name.text, node: decl });
          }
        }
      } else if (ts.isClassDeclaration(stmt) && stmt.name) {
        exportedNames.add(stmt.name.text);
        exportNodes.push({ name: stmt.name.text, node: stmt });
      }
    }

    if (exportedNames.size === 0) return [];

    let usedElsewhere = new Set<string>();
    for (const [path, entry] of context.allSources) {
      if (path === context.file.path || !entry.sourceFile) continue;
      const text = entry.source;
      for (const name of exportedNames) {
        if (usedElsewhere.has(name)) continue;
        if (new RegExp(`\\b${escapeRegExp(name)}\\b`).test(text)) {
          usedElsewhere.add(name);
        }
      }
    }

    const violations: Violation[] = [];
    for (const { name, node } of exportNodes) {
      if (usedElsewhere.has(name)) continue;
      const pos = positionOf(context.sourceFile, node.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG454",
        severity: "info",
        message: `Export "${name}" is not imported by any other analyzed file.`,
        explanation:
          "This is a best-effort check limited to the files in this run — it may be a false positive if the export is used outside the current diff.",
        file: context.file.path,
        startLine: pos.line,
      });
    }
    return violations;
  },
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
