import pc from "picocolors";
import path from "node:path";
import type { RunResult } from "../core/pipeline.js";
import type { Violation } from "../types/index.js";

const SEVERITY_ICON: Record<string, string> = {
  error: "✖",
  warning: "⚠",
  info: "ℹ",
};

function relativize(repoRoot: string, filePath: string): string {
  return path.relative(repoRoot, filePath);
}

function severityColor(severity: string, text: string): string {
  if (severity === "error") return pc.red(text);
  if (severity === "warning") return pc.yellow(text);
  return pc.blue(text);
}

function renderViolation(v: Violation, repoRoot: string): string {
  const lines: string[] = [];
  const icon = SEVERITY_ICON[v.severity] ?? "•";
  const label = severityColor(v.severity, `${icon} ${v.ruleId}  ${v.severity.toUpperCase()}`);
  lines.push(label);
  lines.push("");
  const location = `${relativize(repoRoot, v.file)}:${v.startLine}${v.startColumn ? `:${v.startColumn}` : ""}`;
  lines.push(pc.dim(location));
  lines.push("");
  lines.push(v.message);
  if (v.suggestion) {
    lines.push("");
    lines.push(pc.dim(`Suggestion: ${v.suggestion}`));
  }
  return lines.join("\n");
}

export function renderHuman(result: RunResult, opts: { verbose?: boolean } = {}): string {
  const out: string[] = [];
  const divider = "─".repeat(46);
  const header = "━".repeat(46);

  out.push(pc.bold(header));
  out.push(pc.bold(" CodeGuard"));
  out.push(" Deterministic Code Review");
  out.push(pc.bold(header));
  out.push("");
  out.push(`Analyzing ${result.filesAnalyzed} changed file${result.filesAnalyzed === 1 ? "" : "s"}...`);
  out.push("");
  out.push(pc.green(`✓ ${result.filesAnalyzed} files analyzed`));
  out.push(pc.green(`✓ ${result.rulesEvaluated} rules evaluated`));
  out.push(pc.green(`✓ ${result.cacheHits} files served from cache`));
  if (result.analyzerErrors.length > 0) {
    out.push(pc.yellow(`⚠ ${result.analyzerErrors.length} file(s) could not be analyzed`));
  }
  out.push("");
  out.push(divider);
  out.push("");
  out.push("Results");
  out.push("");
  out.push(`  Errors      ${result.errors}`);
  out.push(`  Warnings    ${result.warnings}`);
  out.push(`  Info        ${result.infos}`);
  out.push("");
  out.push(divider);

  const toShow = opts.verbose ? result.violations : result.violations.slice(0, 10);
  for (const v of toShow) {
    out.push("");
    out.push(renderViolation(v, result.repoRoot));
    out.push("");
    out.push(divider);
  }

  if (!opts.verbose && result.violations.length > toShow.length) {
    out.push("");
    out.push(pc.dim(`... and ${result.violations.length - toShow.length} more. Run with --verbose to see all.`));
    out.push("");
    out.push(divider);
  }

  out.push("");
  if (result.errors > 0) {
    out.push(pc.red(pc.bold("✖ CodeGuard failed")));
    out.push("");
    out.push(`${result.errors} error${result.errors === 1 ? "" : "s"} must be resolved before pushing.`);
  } else if (result.warnings > 0 || result.infos > 0) {
    out.push(pc.green(pc.bold("✓ CodeGuard passed")) + pc.dim(" (with non-blocking findings)"));
  } else {
    out.push(pc.green(pc.bold("✓ CodeGuard passed")));
  }

  if (result.analyzerErrors.length > 0) {
    out.push("");
    for (const e of result.analyzerErrors) {
      out.push(
        pc.yellow(
          `CodeGuard internal error. Unable to analyze ${relativize(result.repoRoot, e.file)}: ${e.reason}`,
        ),
      );
    }
    out.push(
      pc.dim(
        result.config.failOnAnalyzerError
          ? "Analyzer errors are configured to block the push (failOnAnalyzerError: true)."
          : "Push was NOT blocked because the analyzer itself failed on these files.",
      ),
    );
  }

  out.push("");
  out.push(pc.dim(`Execution time: ${(result.durationMs / 1000).toFixed(2)}s`));

  return out.join("\n");
}
