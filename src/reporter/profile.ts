import pc from "picocolors";
import type { RunResult } from "../core/pipeline.js";

export function renderProfile(result: RunResult): string {
  const out: string[] = [];
  out.push("");
  out.push(pc.bold("Performance"));
  out.push("");
  const labelWidth = Math.max(...result.profile.map((p) => p.label.length), 5);
  for (const entry of result.profile) {
    out.push(`  ${entry.label.padEnd(labelWidth)}   ${entry.ms.toFixed(0)}ms`);
  }
  out.push("");
  out.push(`  ${"Total".padEnd(labelWidth)}   ${result.durationMs.toFixed(0)}ms`);
  out.push("");
  out.push(pc.dim(`Cache: ${result.cacheHits} hit(s), ${result.cacheMisses} miss(es)`));
  return out.join("\n");
}
