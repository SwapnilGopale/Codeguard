import ts from "typescript";
import type { Violation } from "../../types/index.js";
import type { AnalysisContext, Rule } from "../types.js";
import { findAll, positionOf } from "../ast-utils.js";

/**
 * Deliberately conservative secret patterns: they look for assignment of a
 * long, high-entropy-looking literal to a suspiciously named variable/key,
 * not just any string. This keeps false positives low (section 52 / 70).
 */
const SECRET_KEY_PATTERN =
  /(api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key|credential)/i;
const PLACEHOLDER_VALUE_PATTERN = /^(<|\{\{|\$\{|xxx|your[_-]?|changeme|example|test|fake|dummy|placeholder)/i;

function looksLikeSecretValue(value: string): boolean {
  if (value.length < 12) return false;
  if (PLACEHOLDER_VALUE_PATTERN.test(value)) return false;
  // Reasonably high entropy heuristic: mixes letters+digits and has few repeated runs.
  const hasDigit = /\d/.test(value);
  const hasAlpha = /[a-zA-Z]/.test(value);
  return hasDigit && hasAlpha;
}

function redact(value: string): string {
  if (value.length <= 6) return "*".repeat(value.length);
  return `${value.slice(0, 3)}${"*".repeat(Math.min(value.length - 6, 20))}${value.slice(-3)}`;
}

export const hardcodedSecretRule: Rule = {
  id: "CG701",
  name: "Hardcoded secret",
  description: "Flags likely hardcoded API keys, tokens, passwords, or credentials.",
  category: "security",
  severity: "error",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];

    const checkAssignment = (nameNode: ts.Node, valueNode: ts.Node): void => {
      if (!ts.isStringLiteral(valueNode)) return;
      const name = nameNode.getText(context.sourceFile);
      if (!SECRET_KEY_PATTERN.test(name)) return;
      if (!looksLikeSecretValue(valueNode.text)) return;

      const pos = positionOf(context.sourceFile!, nameNode.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG701",
        severity: "error",
        message: `Potential hardcoded credential detected in "${name.replace(/["'`]/g, "")}".`,
        explanation:
          "Secrets committed to source control end up in Git history permanently, even if removed later. Use environment variables or a secrets manager instead.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
        suggestion: `Move this value to an environment variable (redacted preview: ${redact(valueNode.text)}).`,
      });
    };

    for (const decl of findAll(context.sourceFile, ts.isVariableDeclaration)) {
      if (decl.initializer) checkAssignment(decl.name, decl.initializer);
    }
    for (const prop of findAll(context.sourceFile, ts.isPropertyAssignment)) {
      checkAssignment(prop.name, prop.initializer);
    }

    return violations;
  },
};

const DANGEROUS_APIS = new Set(["innerHTML", "outerHTML"]);

export const potentialXssRule: Rule = {
  id: "CG702",
  name: "Potential XSS",
  description: "Flags dangerous DOM/React APIs that can lead to XSS if given unsanitized input.",
  category: "security",
  severity: "warning",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const allowlist = new Set(
      (context.config as unknown as { security?: { xssAllowlist?: string[] } }).security
        ?.xssAllowlist ?? [],
    );

    // innerHTML / outerHTML assignments.
    for (const assign of findAll(context.sourceFile, ts.isBinaryExpression)) {
      if (assign.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue;
      if (!ts.isPropertyAccessExpression(assign.left)) continue;
      if (!DANGEROUS_APIS.has(assign.left.name.text)) continue;
      const text = assign.getText(context.sourceFile);
      if ([...allowlist].some((p) => text.includes(p))) continue;
      const pos = positionOf(context.sourceFile, assign.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG702",
        severity: "warning",
        message: `Assignment to "${assign.left.name.text}" can lead to XSS if the value isn't sanitized.`,
        explanation: "Prefer safe DOM APIs (textContent) or a sanitizer library before inserting HTML.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
      });
    }

    // dangerouslySetInnerHTML={{ __html: ... }} and document.write(...)
    for (const attr of findAll(context.sourceFile, ts.isJsxAttribute)) {
      if (attr.name.getText(context.sourceFile) !== "dangerouslySetInnerHTML") continue;
      const text = attr.getText(context.sourceFile);
      if ([...allowlist].some((p) => text.includes(p))) continue;
      const pos = positionOf(context.sourceFile, attr.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG702",
        severity: "warning",
        message: "dangerouslySetInnerHTML used — verify the HTML is sanitized.",
        explanation: "Unsanitized HTML inserted via dangerouslySetInnerHTML is a common XSS vector.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
      });
    }

    for (const call of findAll(context.sourceFile, ts.isCallExpression)) {
      if (!ts.isPropertyAccessExpression(call.expression)) continue;
      const obj = call.expression.expression;
      if (
        ts.isIdentifier(obj) &&
        obj.text === "document" &&
        call.expression.name.text === "write"
      ) {
        const pos = positionOf(context.sourceFile, call.getStart(context.sourceFile));
        violations.push({
          ruleId: "CG702",
          severity: "warning",
          message: "document.write() used — can lead to XSS and blocks page rendering.",
          explanation: "document.write is both a security risk and a performance anti-pattern.",
          file: context.file.path,
          startLine: pos.line,
          startColumn: pos.column,
        });
      }
    }

    return violations;
  },
};

export const sqlInjectionRule: Rule = {
  id: "CG703",
  name: "Potential SQL injection",
  description: "Flags SQL-looking strings built via concatenation with a variable.",
  category: "security",
  severity: "error",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    const sqlKeywordPattern = /\b(SELECT|INSERT|UPDATE|DELETE)\b.*\b(FROM|INTO|SET)\b/i;

    for (const bin of findAll(context.sourceFile, ts.isBinaryExpression)) {
      if (bin.operatorToken.kind !== ts.SyntaxKind.PlusToken) continue;
      // Only flag the outermost + in a concatenation chain to avoid duplicate reports.
      if (ts.isBinaryExpression(bin.parent) && bin.parent.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        continue;
      }
      const text = bin.getText(context.sourceFile);
      if (!sqlKeywordPattern.test(text)) continue;
      // Must actually concatenate with a non-literal to be an injection risk.
      const hasIdentifierOperand = findAll(bin, ts.isIdentifier).length > 0;
      if (!hasIdentifierOperand) continue;

      const pos = positionOf(context.sourceFile, bin.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG703",
        severity: "error",
        message: "SQL query built via string concatenation — potential SQL injection.",
        explanation: "String-concatenated SQL lets attacker-controlled input change query structure.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
        suggestion: "Use parameterized queries / prepared statements instead of string concatenation.",
      });
    }
    return violations;
  },
};

export const insecureHttpUrlRule: Rule = {
  id: "CG704",
  name: "Insecure HTTP URL",
  description: "Flags hardcoded http:// URLs (excluding localhost).",
  category: "security",
  severity: "info",
  languages: ["typescript", "javascript"],
  defaultEnabled: true,
  supports: (_file, language) => language === "typescript" || language === "javascript",
  analyze(context: AnalysisContext): Violation[] {
    if (!context.sourceFile) return [];
    const violations: Violation[] = [];
    for (const lit of findAll(context.sourceFile, ts.isStringLiteral)) {
      if (!/^http:\/\//i.test(lit.text)) continue;
      if (/^http:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(lit.text)) continue;
      const pos = positionOf(context.sourceFile, lit.getStart(context.sourceFile));
      violations.push({
        ruleId: "CG704",
        severity: "info",
        message: `Insecure HTTP URL: "${lit.text}".`,
        explanation: "Unencrypted HTTP traffic can be intercepted or tampered with. Use HTTPS.",
        file: context.file.path,
        startLine: pos.line,
        startColumn: pos.column,
      });
    }
    return violations;
  },
};
