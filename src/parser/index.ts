import ts from "typescript";
import path from "node:path";
import type { Language } from "../types/index.js";

const TS_EXTENSIONS = new Set([".ts", ".tsx"]);
const JS_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs"]);

export function detectLanguage(filePath: string): Language | undefined {
  const ext = path.extname(filePath);
  if (TS_EXTENSIONS.has(ext)) return "typescript";
  if (JS_EXTENSIONS.has(ext)) return "javascript";
  if (ext === ".java") return "java";
  return undefined;
}

function scriptKindFor(filePath: string): ts.ScriptKind {
  const ext = path.extname(filePath);
  switch (ext) {
    case ".tsx":
      return ts.ScriptKind.TSX;
    case ".ts":
      return ts.ScriptKind.TS;
    case ".jsx":
      return ts.ScriptKind.JSX;
    case ".js":
    case ".mjs":
    case ".cjs":
    default:
      return ts.ScriptKind.JS;
  }
}

export interface ParseResult {
  sourceFile?: ts.SourceFile;
  error?: string;
}

/**
 * Parses a single file into a TypeScript AST. Both .ts/.tsx and
 * .js/.jsx are handled by the same compiler API — the ScriptKind
 * tells it which grammar/JSX rules to apply.
 *
 * Parsing does not type-check: it is fast and does not require a
 * full program/project to be constructed, which keeps per-file
 * analysis cheap and independent of the rest of the repository.
 */
export function parseFile(filePath: string, source: string): ParseResult {
  try {
    const sourceFile = ts.createSourceFile(
      filePath,
      source,
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true,
      scriptKindFor(filePath),
    );
    return { sourceFile };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export { ts };
