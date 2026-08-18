import type ts from "typescript";
import type {
  ChangedFile,
  CodeGuardConfig,
  Language,
  RuleCategory,
  Severity,
  Violation,
} from "../types/index.js";

/**
 * Everything a rule needs to analyze one file. Rules must be pure:
 * given the same context, they must always return the same violations.
 */
export interface AnalysisContext {
  file: ChangedFile;
  /** Raw source text of the file. */
  source: string;
  /** Parsed TypeScript/JavaScript AST (undefined for languages without a TS-compatible parser, e.g. Java). */
  sourceFile?: ts.SourceFile;
  language: Language;
  config: CodeGuardConfig;
  /** Absolute repository root, used for resolving import paths for architecture rules. */
  repoRoot: string;
  /** All changed files in this run, useful for cross-file rules like duplication. */
  allFiles: ChangedFile[];
  /** Parsed sources for every file in this run (path -> source/AST), for cross-file rules. */
  allSources: Map<string, { source: string; sourceFile?: ts.SourceFile; language: Language }>;
  /** Mutable scratch space shared by all file contexts within a single run, so
   *  cross-file rules (e.g. duplication) can memoize expensive corpus-wide work
   *  instead of recomputing it once per file. */
  shared: Map<string, unknown>;
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  category: RuleCategory;
  severity: Severity;
  languages: Language[];
  defaultEnabled: boolean;

  /** Fast pre-check so the engine can skip rules that can't possibly apply. */
  supports(file: ChangedFile, language: Language): boolean;

  analyze(context: AnalysisContext): Violation[];
}

/** Convenience base for rules that only need per-file analysis (the common case). */
export function defineRule(rule: Rule): Rule {
  return rule;
}
