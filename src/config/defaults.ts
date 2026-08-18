import type { CodeGuardConfig } from "../types/index.js";

export const DEFAULT_THRESHOLDS: CodeGuardConfig["thresholds"] = {
  maxFunctionLines: 50,
  maxClassLines: 500,
  maxComplexity: 10,
  maxNestingDepth: 4,
  maxParameters: 5,
  maxComponentLines: 300,
  maxMethods: 25,
  maxUseEffects: 5,
  maxProps: 10,
  maxDependencies: 10,
  minDuplicateLines: 6,
  minDuplicateTokens: 45,
};

export const DEFAULT_CONFIG: CodeGuardConfig = {
  version: 1,
  language: {
    typescript: true,
    javascript: true,
    java: false,
  },
  thresholds: DEFAULT_THRESHOLDS,
  rules: {},
  ignore: [
    "**/generated/**",
    "**/dist/**",
    "**/build/**",
    "**/node_modules/**",
    "**/coverage/**",
    "**/*.min.js",
  ],
  failOnAnalyzerError: true,
};

export const CONFIG_FILE_NAME = ".codeguard.json";
export const IGNORE_FILE_NAME = ".codeguardignore";
export const BASELINE_FILE_NAME = ".codeguard-baseline.json";
