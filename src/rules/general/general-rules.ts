import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { positionOf } from "../ast-utils.js";

export const todoFixmeRule: Rule = {
  id: "CG801",
  name: "TODO/FIXME comment",
  description: "Flags TODO/FIXME comments left in the diff.",
  category: "general",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const pattern = /\b(TODO|FIXME)\b:?(.*)$/;
    const lines = context.source.split("\n");
    lines.forEach((lineText, index) => {
      const match = lineText.match(pattern);
      if (!match) return;
      // Skip if not inside a comment-looking line (cheap heuristic, avoids parsing every comment trivia).
      if (!/\/\/|\/\*|\*/.test(lineText)) return;
      violations.push({
        ruleId: "CG801",
        severity: "info",
        message: `${match[1]} comment: "${match[2]?.trim() || lineText.trim()}"`,
        file: context.file.path,
        startLine: index + 1,
      });
    });
    return violations;
  },
};

export const commentedOutCodeRule: Rule = {
  id: "CG802",
  name: "Commented-out code",
  description: "Flags runs of comments that look like disabled code rather than prose.",
  category: "general",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const lines = context.source.split("\n");
    const codeLikePattern = /^\s*\/\/\s*[\w.]+\s*[=(].*[;)]\s*$|^\s*\/\/\s*(const|let|var|function|if|for|return|import|export|class)\b/;
    let runStart = -1;
    let runLength = 0;

    const flushRun = (endIndex: number): void => {
      if (runLength >= 3 && runStart >= 0) {
        violations.push({
          ruleId: "CG802",
          severity: "info",
          message: `${runLength} consecutive lines of commented-out code detected.`,
          explanation: "Commented-out code adds noise and rots quickly. Delete it — version control keeps the history.",
          file: context.file.path,
          startLine: runStart + 1,
          endLine: endIndex,
        });
      }
      runStart = -1;
      runLength = 0;
    };

    lines.forEach((lineText, index) => {
      if (codeLikePattern.test(lineText)) {
        if (runStart === -1) runStart = index;
        runLength++;
      } else {
        flushRun(index);
      }
    });
    flushRun(lines.length);

    return violations;
  },
};

const OBVIOUS_NUMBERS = new Set(["0", "1", "-1", "2", "100"]);

export const magicNumberRule: Rule = {
  id: "CG803",
  name: "Magic number",
  description: "Flags numeric literals used inline that aren't obviously self-explanatory.",
  category: "general",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: false,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isNumericLiteral(node) && !OBVIOUS_NUMBERS.has(node.text)) {
        const parent = node.parent;
        // Skip array indices, enum members, and variable declarations named like constants (UPPER_CASE).
        const isDeclarationInitializer =
          ts.isVariableDeclaration(parent) &&
          ts.isIdentifier(parent.name) &&
          /^[A-Z0-9_]+$/.test(parent.name.text);
        const isEnumMember = ts.isEnumMember(parent);
        if (!isDeclarationInitializer && !isEnumMember) {
          const pos = positionOf(context.sourceFile!, node.getStart(context.sourceFile));
          violations.push({
            ruleId: "CG803",
            severity: "info",
            message: `Magic number ${node.text} — consider a named constant.`,
            file: context.file.path,
            startLine: pos.line,
            startColumn: pos.column,
          });
        }
      }
      node.forEachChild(visit);
    };
    visit(context.sourceFile);
    return violations;
  },
};

export const hardcodedUrlRule: Rule = {
  id: "CG804",
  name: "Hardcoded URL",
  description: "Flags absolute URLs hardcoded as string literals instead of configuration.",
  category: "general",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: false,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteral(node) && /^https?:\/\/[^\s'"]+$/.test(node.text)) {
        const pos = positionOf(context.sourceFile!, node.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG804",
          severity: "info",
          message: `Hardcoded URL: "${node.text}".`,
          explanation: "Hardcoded URLs make it harder to change environments (dev/staging/prod). Consider configuration.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
      node.forEachChild(visit);
    };
    visit(context.sourceFile);
    return violations;
  },
};
