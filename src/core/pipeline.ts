import fs from "node:fs/promises";
import path from "node:path";
import { findRepoRoot, getChangedFiles, isGitRepository } from "../git/index.js";
import { loadConfig, loadIgnorePatterns, ConfigError } from "../config/index.js";
import { filterIgnoredFiles } from "./ignore-filter.js";
import { detectLanguage, parseFile } from "../parser/index.js";
import { BUILT_IN_RULES } from "../rules/registry.js";
import { buildArchitectureRules } from "../rules/architecture/architecture-rules.js";
import type { Rule } from "../rules/types.js";
import type { AnalysisContext } from "../rules/types.js";
import { AnalysisCache, cacheKeyFor, configFingerprint, fileHash } from "../cache/index.js";
import { runPool, defaultConcurrency } from "./worker-pool.js";
import { isSuppressed, parseSuppressions } from "../rules/ast-utils.js";
import { fingerprintOf } from "./fingerprint.js";
import { filterByBaseline, loadBaseline } from "./baseline.js";
import type { ChangedFile, CodeGuardConfig, Language, Severity, Violation } from "../types/index.js";

export interface RunOptions {
  cwd: string;
  staged?: boolean;
  branch?: string;
  all?: boolean;
  files?: string[];
  quick?: boolean;
  ruleFilter?: string;
  skipBaseline?: boolean;
  profile?: boolean;
  debug?: boolean;
}

export interface ProfileEntry {
  label: string;
  ms: number;
}

export interface RunResult {
  repoRoot: string;
  filesAnalyzed: number;
  filesSkipped: number;
  rulesEvaluated: number;
  cacheHits: number;
  cacheMisses: number;
  violations: Violation[];
  errors: number;
  warnings: number;
  infos: number;
  analyzerErrors: Array<{ file: string; reason: string }>;
  durationMs: number;
  profile: ProfileEntry[];
  config: CodeGuardConfig;
}

export class PipelineConfigError extends Error {
  constructor(public readonly configError: ConfigError) {
    super(configError.message);
  }
}

export class NotAGitRepositoryError extends Error {}

const SUPPORTED_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

function severityFor(config: CodeGuardConfig, rule: Rule): Severity | "off" {
  const override = config.rules[rule.id];
  if (override !== undefined) return override;
  return rule.defaultEnabled ? rule.severity : "off";
}

export async function run(options: RunOptions): Promise<RunResult> {
  const start = performance.now();
  const profile: ProfileEntry[] = [];
  const mark = async <T>(label: string, fn: () => Promise<T> | T): Promise<T> => {
    const t0 = performance.now();
    const result = await fn();
    profile.push({ label, ms: performance.now() - t0 });
    return result;
  };

  if (!(await isGitRepository(options.cwd))) {
    throw new NotAGitRepositoryError(
      "CodeGuard must be run inside a Git repository (no .git directory found).",
    );
  }
  const repoRoot = await findRepoRoot(options.cwd);

  let config: CodeGuardConfig;
  try {
    config = await mark("Configuration", () => loadConfig(repoRoot));
  } catch (err) {
    if (err instanceof ConfigError) throw new PipelineConfigError(err);
    throw err;
  }

  const ignoreFilePatterns = await loadIgnorePatterns(repoRoot);
  const allIgnorePatterns = [...config.ignore, ...ignoreFilePatterns];

  let changedFiles = await mark("Git detection", async () => {
    if (options.files && options.files.length > 0) {
      return options.files.map((f) => ({
        status: "modified" as const,
        path: path.resolve(options.cwd, f),
      }));
    }
    return getChangedFiles({
      cwd: options.cwd,
      staged: options.staged,
      branch: options.branch,
      all: options.all,
    });
  });

  changedFiles = changedFiles.filter((f) => f.status !== "deleted");
  changedFiles = filterIgnoredFiles(changedFiles, repoRoot, allIgnorePatterns);
  changedFiles = changedFiles.filter((f) => SUPPORTED_EXTENSIONS.has(path.extname(f.path)));

  // Dedupe (e.g. a file that's both staged and modified could appear twice).
  const seen = new Set<string>();
  changedFiles = changedFiles.filter((f) => {
    if (seen.has(f.path)) return false;
    seen.add(f.path);
    return true;
  });

  const cache = await AnalysisCache.load(repoRoot);
  const configFp = configFingerprint(config);

  let cacheHits = 0;
  let cacheMisses = 0;
  const analyzerErrors: Array<{ file: string; reason: string }> = [];
  const allSources: AnalysisContext["allSources"] = new Map();
  const perFileSource = new Map<string, string>();
  let filesSkipped = 0;

  await mark("Parsing", async () => {
    const results = await runPool(changedFiles, defaultConcurrency(), async (file: ChangedFile) => {
      let source: string;
      try {
        source = await fs.readFile(file.path, "utf8");
      } catch (err) {
        filesSkipped++;
        analyzerErrors.push({
          file: file.path,
          reason: `Unable to read file: ${err instanceof Error ? err.message : String(err)}`,
        });
        return;
      }

      const language = detectLanguage(file.path);
      if (!language || language === "java") {
        filesSkipped++;
        return; // Java support is planned for a future version; see roadmap.
      }
      if (config.language[language] === false) {
        filesSkipped++;
        return;
      }

      perFileSource.set(file.path, source);

      if (language === "typescript" || language === "javascript") {
        const parsed = parseFile(file.path, source);
        if (parsed.error) {
          analyzerErrors.push({ file: file.path, reason: parsed.error });
          allSources.set(file.path, { source, language });
          return;
        }
        allSources.set(file.path, { source, sourceFile: parsed.sourceFile, language });
      }
    });
    void results;
  });

  const architectureRules = config.architecture?.rules
    ? buildArchitectureRules(config.architecture.rules, repoRoot)
    : [];
  const allRules: Rule[] = [...BUILT_IN_RULES, ...architectureRules];
  let activeRules = options.ruleFilter
    ? allRules.filter((r) => r.id === options.ruleFilter)
    : allRules;
  if (options.quick) {
    // --quick is for pre-commit: skip the slowest, corpus-wide rule (duplication).
    activeRules = activeRules.filter((r) => r.category !== "duplication");
  }

  const violations: Violation[] = [];
  let rulesEvaluated = 0;
  const shared = new Map<string, unknown>();

  await mark("Rule analysis", async () => {
    await runPool(changedFiles, defaultConcurrency(), async (file: ChangedFile) => {
      const entry = allSources.get(file.path);
      if (!entry) return;

      const contentHash = fileHash(entry.source);
      const cacheKey = cacheKeyFor(contentHash, configFp);
      const applicableRules = activeRules.filter(
        (rule) =>
          rule.languages.includes(entry.language) &&
          rule.supports(file, entry.language) &&
          severityFor(config, rule) !== "off",
      );
      rulesEvaluated += applicableRules.length;

      const cached = cache.get(file.path, cacheKey);
      if (cached) {
        cacheHits++;
        violations.push(...cached);
        return;
      }
      cacheMisses++;

      const context: AnalysisContext = {
        file,
        source: entry.source,
        sourceFile: entry.sourceFile,
        language: entry.language,
        config,
        repoRoot,
        allFiles: changedFiles,
        allSources,
        shared,
      };

      const fileViolations: Violation[] = [];
      for (const rule of applicableRules) {
        try {
          const results = rule.analyze(context);
          const effectiveSeverity = severityFor(config, rule);
          for (const v of results) {
            fileViolations.push({
              ...v,
              severity: effectiveSeverity === "off" ? v.severity : (effectiveSeverity as Severity),
            });
          }
        } catch (err) {
          analyzerErrors.push({
            file: file.path,
            reason: `Rule ${rule.id} threw: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }

      // Suppression: inline codeguard-disable comments.
      const suppressions = parseSuppressions(entry.source);
      const notSuppressed = fileViolations.filter(
        (v) => !isSuppressed(suppressions, v.ruleId, v.startLine),
      );

      cache.set(file.path, cacheKey, notSuppressed);
      violations.push(...notSuppressed);
    });
  });

  await cache.persist();

  // Fingerprint every violation up front (baseline + de-dup rely on this).
  for (const v of violations) {
    const source = allSources.get(v.file)?.source;
    const lineText = source?.split("\n")[v.startLine - 1];
    v.fingerprint = fingerprintOf(v, path.relative(repoRoot, v.file), lineText);
  }

  let finalViolations = violations;
  if (!options.skipBaseline) {
    const baseline = await loadBaseline(repoRoot);
    finalViolations = filterByBaseline(finalViolations, baseline, (v) => v.fingerprint!);
  }

  finalViolations = sortViolations(finalViolations);

  const errors = finalViolations.filter((v) => v.severity === "error").length;
  const warnings = finalViolations.filter((v) => v.severity === "warning").length;
  const infos = finalViolations.filter((v) => v.severity === "info").length;

  return {
    repoRoot,
    filesAnalyzed: changedFiles.length - filesSkipped,
    filesSkipped,
    rulesEvaluated,
    cacheHits,
    cacheMisses,
    violations: finalViolations,
    errors,
    warnings,
    infos,
    analyzerErrors,
    durationMs: performance.now() - start,
    profile,
    config,
  };
}

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

function sortViolations(violations: Violation[]): Violation[] {
  return [...violations].sort((a, b) => {
    if (SEVERITY_ORDER[a.severity] !== SEVERITY_ORDER[b.severity]) {
      return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    }
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    if (a.startLine !== b.startLine) return a.startLine - b.startLine;
    return a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0;
  });
}

export { severityFor };
export type { Language };
