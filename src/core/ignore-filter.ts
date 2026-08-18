import path from "node:path";
import { matchesGlob } from "../rules/glob.js";
import type { ChangedFile } from "../types/index.js";

/** Normalizes a .gitignore-style pattern into a glob matchesGlob() understands. */
function normalizePattern(pattern: string): string[] {
  let p = pattern.trim();
  if (!p || p.startsWith("#")) return [];
  const isDirectory = p.endsWith("/");
  if (isDirectory) p = p.slice(0, -1);

  const variants: string[] = [];
  if (p.includes("/")) {
    // Path-rooted pattern, e.g. "src/generated" or "**/dist/**".
    variants.push(isDirectory ? `${p}/**` : p, isDirectory ? `${p}` : `${p}/**`);
  } else {
    // Bare name — matches at any depth, e.g. "node_modules" or "*.min.js".
    variants.push(`**/${p}`, `**/${p}/**`);
  }
  return variants;
}

export function buildIgnoreFilter(patterns: string[]): (relativePath: string) => boolean {
  const compiled = patterns.flatMap(normalizePattern);
  return (relativePath: string) => compiled.some((pattern) => matchesGlob(relativePath, pattern));
}

export function filterIgnoredFiles(
  files: ChangedFile[],
  repoRoot: string,
  ignorePatterns: string[],
): ChangedFile[] {
  const isIgnored = buildIgnoreFilter(ignorePatterns);
  return files.filter((f) => {
    const relative = path.relative(repoRoot, f.path).replace(/\\/g, "/");
    return !isIgnored(relative);
  });
}
