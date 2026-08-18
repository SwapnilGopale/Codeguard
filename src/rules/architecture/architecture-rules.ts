import ts from "typescript";
import path from "node:path";
import { matchesGlob } from "../glob.js";
import type { ArchitectureRule, Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { positionOf } from "../ast-utils.js";

/** Builds one CodeGuard Rule per user-defined architecture boundary in .codeguard.json. */
export function buildArchitectureRules(rules: ArchitectureRule[], repoRoot: string): Rule[] {
  return rules.map((archRule) => buildRule(archRule, repoRoot));
}

function relativeTo(repoRoot: string, absolutePath: string): string {
  return path.relative(repoRoot, absolutePath).replace(/\\/g, "/");
}

function buildRule(archRule: ArchitectureRule, repoRoot: string): Rule {
  return {
    id: archRule.id,
    name: `Architecture boundary: ${archRule.id}`,
    description: archRule.description,
    category: "architecture",
    severity: "error",
    languages: ["typescript", "javascript"],
    defaultEnabled: true,
    supports: (file, language) =>
      (language === "typescript" || language === "javascript") &&
      matchesGlob(relativeTo(repoRoot, file.path), archRule.from),
    analyze(context: AnalysisContext): Violation[] {
      if (!context.sourceFile) return [];
      const violations: Violation[] = [];
      const importDecls = context.sourceFile.statements.filter(ts.isImportDeclaration);

      for (const decl of importDecls) {
        if (!ts.isStringLiteral(decl.moduleSpecifier)) continue;
        const specifier = decl.moduleSpecifier.text;
        if (!specifier.startsWith(".")) continue; // only resolve relative/local imports

        const resolvedAbsolute = path.normalize(
          path.join(path.dirname(context.file.path), specifier),
        );
        const resolvedRelative = relativeTo(repoRoot, resolvedAbsolute);

        const forbidden = archRule.forbiddenImports.some((pattern) =>
          matchesGlob(resolvedRelative, pattern),
        );
        if (!forbidden) continue;

        const pos = positionOf(context.sourceFile, decl.getStart(context.sourceFile));
        violations.push({
          ruleId: archRule.id,
          severity: "error",
          message: `Forbidden dependency: "${specifier}".`,
          explanation: archRule.description,
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
      return violations;
    },
  };
}
