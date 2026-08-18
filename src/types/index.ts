/**
 * Central type definitions shared across CodeGuard.
 * Keeping these in one place avoids circular imports between
 * packages (parser <-> rules <-> reporter <-> core).
 */

export type Severity = "error" | "warning" | "info";

export type Language = "typescript" | "javascript" | "java";

export type RuleCategory =
  | "complexity"
  | "maintainability"
  | "duplication"
  | "security"
  | "architecture"
  | "react"
  | "typescript"
  | "javascript"
  | "java"
  | "style"
  | "performance"
  | "testing"
  | "documentation"
  | "general";

/** A single reported problem, tied to an exact location in a file. */
export interface Violation {
  ruleId: string;
  severity: Severity;
  message: string;
  explanation?: string;

  file: string;

  startLine: number;
  startColumn?: number;

  endLine?: number;
  endColumn?: number;

  suggestion?: string;

  fixable?: boolean;

  /** Stable hash used for baseline comparisons and suppression matching. */
  fingerprint?: string;
}

/** Describes a single file CodeGuard has decided to analyze. */
export interface ChangedFile {
  path: string;
  status: "added" | "modified" | "renamed" | "deleted" | "unchanged";
  previousPath?: string;
  /** Line ranges that actually changed, when known (for diff-aware reporting). */
  changedLines?: Array<[number, number]>;
}

export interface RuleThresholds {
  maxFunctionLines: number;
  maxClassLines: number;
  maxComplexity: number;
  maxNestingDepth: number;
  maxParameters: number;
  maxComponentLines: number;
  maxMethods: number;
  maxUseEffects: number;
  maxProps: number;
  maxDependencies: number;
  minDuplicateLines: number;
  minDuplicateTokens: number;
}

export interface ArchitectureRule {
  id: string;
  description: string;
  from: string;
  forbiddenImports: string[];
}

export interface TestingConfig {
  requireTestsFor: string[];
}

export interface QualityGateConfig {
  maxErrors: number;
  maxNewWarnings: number;
  minimumScore?: number;
}

export interface CodeGuardConfig {
  version: number;
  language: Partial<Record<Language, boolean>>;
  thresholds: RuleThresholds;
  rules: Record<string, Severity | "off">;
  ignore: string[];
  architecture?: { rules: ArchitectureRule[] };
  testing?: TestingConfig;
  qualityGate?: QualityGateConfig;
  failOnAnalyzerError: boolean;
  suppression?: { requireReason: boolean };
}
