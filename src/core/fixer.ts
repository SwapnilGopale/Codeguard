import fs from "node:fs/promises";
import type { Violation } from "../types/index.js";

const FIXABLE_RULES = new Set(["CG501", "CG502"]);

export interface FixSummary {
  file: string;
  fixesApplied: number;
}

/**
 * Removes lines that are *entirely* a fixable statement (a bare
 * `debugger;` or `console.log(...)` call with nothing else on the line).
 * Anything more complex than that is left alone — CodeGuard never rewrites
 * business logic (section 36).
 */
export async function applyFixes(
  violationsByFile: Map<string, Violation[]>,
  options: { dryRun: boolean },
): Promise<FixSummary[]> {
  const summaries: FixSummary[] = [];

  for (const [filePath, violations] of violationsByFile) {
    const fixable = violations.filter((v) => FIXABLE_RULES.has(v.ruleId));
    if (fixable.length === 0) continue;

    const content = await fs.readFile(filePath, "utf8");
    const lines = content.split("\n");
    const linesToRemove = new Set(fixable.map((v) => v.startLine - 1));

    let applied = 0;
    const nextLines = lines.filter((lineText, index) => {
      if (!linesToRemove.has(index)) return true;
      const trimmed = lineText.trim();
      const isSafeToRemove =
        /^debugger\s*;?$/.test(trimmed) || /^console\.(log|debug|info)\([^]*\)\s*;?$/.test(trimmed);
      if (isSafeToRemove) {
        applied++;
        return false;
      }
      return true;
    });

    if (applied > 0) {
      summaries.push({ file: filePath, fixesApplied: applied });
      if (!options.dryRun) {
        await fs.writeFile(filePath, nextLines.join("\n"), "utf8");
      }
    }
  }

  return summaries;
}
