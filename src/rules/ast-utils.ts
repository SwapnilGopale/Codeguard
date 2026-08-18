import ts from "typescript";

export interface Position {
  line: number;
  column: number;
}

export function positionOf(sourceFile: ts.SourceFile, pos: number): Position {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return { line: line + 1, column: character + 1 };
}

export function lineCount(node: ts.Node, sourceFile: ts.SourceFile): number {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
  const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line;
  return end - start + 1;
}

export type FunctionLikeNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration
  | ts.GetAccessorDeclaration
  | ts.SetAccessorDeclaration
  | ts.ConstructorDeclaration;

export function isFunctionLike(node: ts.Node): node is FunctionLikeNode {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessor(node) ||
    ts.isSetAccessor(node) ||
    ts.isConstructorDeclaration(node)
  );
}

/** Depth-first walk collecting every node satisfying `predicate`, without descending past class boundaries unless requested. */
export function findAll<T extends ts.Node>(
  root: ts.Node,
  predicate: (node: ts.Node) => node is T,
): T[] {
  const results: T[] = [];
  const visit = (node: ts.Node): void => {
    if (predicate(node)) results.push(node);
    node.forEachChild(visit);
  };
  root.forEachChild(visit);
  return results;
}

/**
 * Cyclomatic complexity: 1 (base path) + 1 for every branching construct.
 * Counts: if, ternary, each case clause, for/for-in/for-of, while, do-while,
 * catch, and logical && / || / ?? short-circuits (each is a decision point).
 * Nested function bodies are excluded from the parent's count — they get
 * their own complexity score.
 */
export function cyclomaticComplexity(fn: FunctionLikeNode): number {
  let complexity = 1;

  const visit = (node: ts.Node): void => {
    // Don't count decision points inside nested functions towards this one.
    if (node !== fn && isFunctionLike(node)) return;

    switch (node.kind) {
      case ts.SyntaxKind.IfStatement:
      case ts.SyntaxKind.ConditionalExpression:
      case ts.SyntaxKind.CaseClause:
      case ts.SyntaxKind.ForStatement:
      case ts.SyntaxKind.ForInStatement:
      case ts.SyntaxKind.ForOfStatement:
      case ts.SyntaxKind.WhileStatement:
      case ts.SyntaxKind.DoStatement:
      case ts.SyntaxKind.CatchClause:
        complexity++;
        break;
      case ts.SyntaxKind.BinaryExpression: {
        const op = (node as ts.BinaryExpression).operatorToken.kind;
        if (
          op === ts.SyntaxKind.AmpersandAmpersandToken ||
          op === ts.SyntaxKind.BarBarToken ||
          op === ts.SyntaxKind.QuestionQuestionToken
        ) {
          complexity++;
        }
        break;
      }
      default:
        break;
    }
    node.forEachChild(visit);
  };

  visit(fn);
  return complexity;
}

/** Maximum nesting depth of block-scoped control structures inside a function. */
export function maxNestingDepth(fn: FunctionLikeNode): number {
  let max = 0;

  const NESTING_KINDS = new Set([
    ts.SyntaxKind.IfStatement,
    ts.SyntaxKind.ForStatement,
    ts.SyntaxKind.ForInStatement,
    ts.SyntaxKind.ForOfStatement,
    ts.SyntaxKind.WhileStatement,
    ts.SyntaxKind.DoStatement,
    ts.SyntaxKind.SwitchStatement,
    ts.SyntaxKind.TryStatement,
  ]);

  const visit = (node: ts.Node, depth: number): void => {
    if (node !== fn && isFunctionLike(node)) return; // nested functions reset depth tracking
    const isNestingNode = NESTING_KINDS.has(node.kind);
    const nextDepth = isNestingNode ? depth + 1 : depth;
    if (nextDepth > max) max = nextDepth;
    node.forEachChild((child) => visit(child, nextDepth));
  };

  visit(fn, 0);
  return max;
}

export function functionName(fn: FunctionLikeNode): string {
  if (ts.isConstructorDeclaration(fn)) return "constructor";
  if ("name" in fn && fn.name && ts.isIdentifier(fn.name)) return fn.name.text;
  if (ts.isMethodDeclaration(fn) && ts.isIdentifier(fn.name)) return fn.name.text;

  // Arrow/function expressions assigned to a variable: use the variable name.
  const parent = fn.parent;
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  if (parent && ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) {
    return parent.name.text;
  }
  return "<anonymous>";
}

export function countParameters(fn: FunctionLikeNode): number {
  return fn.parameters.length;
}

/** A React component: PascalCase function whose file is .tsx/.jsx, or an arrow function assigned to a PascalCase variable. */
export function isLikelyReactComponent(fn: FunctionLikeNode, fileName: string): boolean {
  if (!/\.(tsx|jsx)$/.test(fileName)) return false;
  const name = functionName(fn);
  return /^[A-Z]/.test(name) && name !== "<anonymous>";
}

export function isJsxReturning(fn: FunctionLikeNode): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (node !== fn && isFunctionLike(node)) return;
    if (ts.isJsxElement(node) || ts.isJsxFragment(node) || ts.isJsxSelfClosingElement(node)) {
      found = true;
      return;
    }
    node.forEachChild(visit);
  };
  visit(fn);
  return found;
}

/** Extracts inline suppression directives: codeguard-disable[-next-line] CGxxx [-- reason]. */
export interface Suppression {
  ruleId: string;
  line: number;
  scope: "line" | "block-start" | "block-end";
  reason?: string;
}

const SUPPRESS_NEXT_LINE = /codeguard-disable-next-line\s+([\w,\s]+?)(?:\s*--\s*(.+))?$/;
const SUPPRESS_BLOCK_START = /codeguard-disable(?!-next-line)\s+([\w,\s]+?)(?:\s*--\s*(.+))?$/;
const SUPPRESS_BLOCK_END = /codeguard-enable\s+([\w,\s]+?)$/;

export function parseSuppressions(source: string): Suppression[] {
  const suppressions: Suppression[] = [];
  const lines = source.split("\n");
  lines.forEach((lineText, index) => {
    const lineNumber = index + 1;
    const nextLineMatch = lineText.match(SUPPRESS_NEXT_LINE);
    if (nextLineMatch?.[1]) {
      for (const ruleId of nextLineMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
        suppressions.push({
          ruleId,
          line: lineNumber + 1,
          scope: "line",
          reason: nextLineMatch[2]?.trim(),
        });
      }
      return;
    }
    const blockStartMatch = lineText.match(SUPPRESS_BLOCK_START);
    if (blockStartMatch?.[1]) {
      for (const ruleId of blockStartMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
        suppressions.push({
          ruleId,
          line: lineNumber,
          scope: "block-start",
          reason: blockStartMatch[2]?.trim(),
        });
      }
      return;
    }
    const blockEndMatch = lineText.match(SUPPRESS_BLOCK_END);
    if (blockEndMatch?.[1]) {
      for (const ruleId of blockEndMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
        suppressions.push({ ruleId, line: lineNumber, scope: "block-end" });
      }
    }
  });
  return suppressions;
}

/** Returns true if a violation at `line` for `ruleId` is suppressed by inline comments. */
export function isSuppressed(
  suppressions: Suppression[],
  ruleId: string,
  line: number,
): boolean {
  let blockDisabled = false;
  for (const s of suppressions) {
    if (s.ruleId !== ruleId) continue;
    if (s.scope === "line" && s.line === line) return true;
    if (s.scope === "block-start" && s.line <= line) blockDisabled = true;
    if (s.scope === "block-end" && s.line <= line) blockDisabled = false;
  }
  return blockDisabled;
}
