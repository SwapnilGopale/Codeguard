import { parseFile } from "../src/parser/index.js";
import { DEFAULT_CONFIG } from "../src/config/defaults.js";
import type { AnalysisContext } from "../src/rules/types.js";
import type { CodeGuardConfig } from "../src/types/index.js";

export function makeContext(
  source: string,
  configOverrides: Partial<CodeGuardConfig> = {},
  fileName = "test.tsx",
): AnalysisContext {
  const { sourceFile } = parseFile(fileName, source);
  const config: CodeGuardConfig = {
    ...DEFAULT_CONFIG,
    ...configOverrides,
    thresholds: { ...DEFAULT_CONFIG.thresholds, ...configOverrides.thresholds },
  };
  const allSources: AnalysisContext["allSources"] = new Map([
    [fileName, { source, sourceFile, language: "typescript" }],
  ]);
  return {
    file: { status: "modified", path: fileName },
    source,
    sourceFile,
    language: "typescript",
    config,
    repoRoot: "/repo",
    allFiles: [{ status: "modified", path: fileName }],
    allSources,
    shared: new Map(),
  };
}
