import fs from "node:fs/promises";
import path from "node:path";
import type { CodeGuardConfig, Severity } from "../types/index.js";
import { CONFIG_FILE_NAME, DEFAULT_CONFIG, IGNORE_FILE_NAME } from "./defaults.js";

export class ConfigError extends Error {
  constructor(
    message: string,
    public readonly details?: string,
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

const VALID_SEVERITIES = new Set(["error", "warning", "info", "off"]);
const NUMERIC_THRESHOLD_KEYS = [
  "maxFunctionLines",
  "maxClassLines",
  "maxComplexity",
  "maxNestingDepth",
  "maxParameters",
  "maxComponentLines",
  "maxMethods",
  "maxUseEffects",
  "maxProps",
  "maxDependencies",
  "minDuplicateLines",
  "minDuplicateTokens",
] as const;

/** Deep-merges user config on top of defaults, then validates types/shape. */
function mergeAndValidate(raw: unknown, sourcePath: string): CodeGuardConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ConfigError(
      `Configuration error.`,
      `${sourcePath}: expected a JSON object at the top level.`,
    );
  }
  const input = raw as Record<string, unknown>;

  const merged: CodeGuardConfig = {
    ...DEFAULT_CONFIG,
    ...input,
    thresholds: { ...DEFAULT_CONFIG.thresholds },
    rules: { ...DEFAULT_CONFIG.rules },
    ignore: [...DEFAULT_CONFIG.ignore],
    language: { ...DEFAULT_CONFIG.language },
  } as CodeGuardConfig;

  if (input.thresholds !== undefined) {
    if (typeof input.thresholds !== "object" || input.thresholds === null) {
      throw new ConfigError(
        "Configuration error.",
        `${sourcePath}: "thresholds" must be an object.`,
      );
    }
    const thresholds = input.thresholds as Record<string, unknown>;
    for (const key of NUMERIC_THRESHOLD_KEYS) {
      if (key in thresholds) {
        const value = thresholds[key];
        if (typeof value !== "number" || Number.isNaN(value)) {
          throw new ConfigError(
            "Configuration error.",
            `${sourcePath}: property "thresholds.${key}" expected number, received ${typeof value}.`,
          );
        }
        (merged.thresholds as unknown as Record<string, number>)[key] = value;
      }
    }
  }

  if (input.rules !== undefined) {
    if (typeof input.rules !== "object" || input.rules === null) {
      throw new ConfigError(
        "Configuration error.",
        `${sourcePath}: "rules" must be an object.`,
      );
    }
    const rules = input.rules as Record<string, unknown>;
    for (const [ruleId, value] of Object.entries(rules)) {
      if (typeof value !== "string" || !VALID_SEVERITIES.has(value)) {
        throw new ConfigError(
          "Configuration error.",
          `${sourcePath}: property "rules.${ruleId}" expected one of "error" | "warning" | "info" | "off", received ${JSON.stringify(
            value,
          )}.`,
        );
      }
      merged.rules[ruleId] = value as Severity | "off";
    }
  }

  if (input.ignore !== undefined) {
    if (
      !Array.isArray(input.ignore) ||
      !input.ignore.every((v) => typeof v === "string")
    ) {
      throw new ConfigError(
        "Configuration error.",
        `${sourcePath}: "ignore" must be an array of strings.`,
      );
    }
    merged.ignore = input.ignore as string[];
  }

  if (input.failOnAnalyzerError !== undefined) {
    if (typeof input.failOnAnalyzerError !== "boolean") {
      throw new ConfigError(
        "Configuration error.",
        `${sourcePath}: "failOnAnalyzerError" must be a boolean.`,
      );
    }
    merged.failOnAnalyzerError = input.failOnAnalyzerError;
  }

  return merged;
}

export async function loadConfig(repoRoot: string): Promise<CodeGuardConfig> {
  const configPath = path.join(repoRoot, CONFIG_FILE_NAME);
  let raw: string;
  try {
    raw = await fs.readFile(configPath, "utf8");
  } catch {
    return { ...DEFAULT_CONFIG };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new ConfigError(
      "Configuration error.",
      `${CONFIG_FILE_NAME}: invalid JSON — ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return mergeAndValidate(parsed, CONFIG_FILE_NAME);
}

export async function loadIgnorePatterns(repoRoot: string): Promise<string[]> {
  const ignorePath = path.join(repoRoot, IGNORE_FILE_NAME);
  try {
    const raw = await fs.readFile(ignorePath, "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"));
  } catch {
    return [];
  }
}

export function severityFor(
  config: CodeGuardConfig,
  ruleId: string,
  defaultSeverity: Severity,
): Severity | "off" {
  return config.rules[ruleId] ?? defaultSeverity;
}
