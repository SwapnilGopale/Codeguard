import fs from "node:fs/promises";
import path from "node:path";
import { BASELINE_FILE_NAME } from "../config/defaults.js";
import type { Violation } from "../types/index.js";
import { CODEGUARD_VERSION } from "../cache/index.js";

interface BaselineFile {
  version: string;
  createdAt: string;
  fingerprints: string[];
}

export async function loadBaseline(repoRoot: string): Promise<Set<string>> {
  try {
    const raw = await fs.readFile(path.join(repoRoot, BASELINE_FILE_NAME), "utf8");
    const parsed = JSON.parse(raw) as BaselineFile;
    return new Set(parsed.fingerprints ?? []);
  } catch {
    return new Set();
  }
}

export async function writeBaseline(
  repoRoot: string,
  fingerprints: string[],
): Promise<string> {
  const filePath = path.join(repoRoot, BASELINE_FILE_NAME);
  const content: BaselineFile = {
    version: CODEGUARD_VERSION,
    createdAt: new Date().toISOString(),
    fingerprints: Array.from(new Set(fingerprints)).sort(),
  };
  await fs.writeFile(filePath, JSON.stringify(content, null, 2) + "\n", "utf8");
  return filePath;
}

export function filterByBaseline(
  violations: Violation[],
  baseline: Set<string>,
  fingerprintOf: (v: Violation) => string,
): Violation[] {
  if (baseline.size === 0) return violations;
  return violations.filter((v) => !baseline.has(fingerprintOf(v)));
}
