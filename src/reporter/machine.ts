import path from "node:path";
import type { RunResult } from "../core/pipeline.js";

export function renderJson(result: RunResult): string {
  return JSON.stringify(
    {
      summary: {
        filesAnalyzed: result.filesAnalyzed,
        rulesEvaluated: result.rulesEvaluated,
        errors: result.errors,
        warnings: result.warnings,
        infos: result.infos,
        durationMs: Math.round(result.durationMs),
      },
      violations: result.violations,
      analyzerErrors: result.analyzerErrors,
    },
    null,
    2,
  );
}

export function renderSarif(result: RunResult): string {
  const rules = new Map<string, { id: string }>();
  for (const v of result.violations) rules.set(v.ruleId, { id: v.ruleId });

  const sarif = {
    $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "CodeGuard",
            informationUri: "https://github.com/your-org/codeguard",
            rules: Array.from(rules.values()).map((r) => ({ id: r.id })),
          },
        },
        results: result.violations.map((v) => ({
          ruleId: v.ruleId,
          level: v.severity === "error" ? "error" : v.severity === "warning" ? "warning" : "note",
          message: { text: v.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: path.relative(result.repoRoot, v.file) },
                region: {
                  startLine: v.startLine,
                  startColumn: v.startColumn,
                  endLine: v.endLine,
                },
              },
            },
          ],
        })),
      },
    ],
  };
  return JSON.stringify(sarif, null, 2);
}

export function renderCompact(result: RunResult): string {
  const lines = result.violations.map((v) => {
    const rel = path.relative(result.repoRoot, v.file);
    return `${rel}:${v.startLine}${v.startColumn ? `:${v.startColumn}` : ""} ${v.severity} ${v.ruleId} ${v.message}`;
  });
  lines.push(
    `${result.errors} error(s), ${result.warnings} warning(s), ${result.infos} info(s) in ${(
      result.durationMs / 1000
    ).toFixed(2)}s`,
  );
  return lines.join("\n");
}
