import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type { Violation } from "../types/index.js";

export const CODEGUARD_VERSION = "0.1.0";

export interface CacheEntry {
  /** Hash of (file content + config fingerprint + CodeGuard version) that produced this entry. */
  key: string;
  violations: Violation[];
}

interface CacheFile {
  version: string;
  entries: Record<string, CacheEntry>;
}

function hash(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function fileHash(content: string): string {
  return hash(content);
}

/** Combines file content hash + config + CodeGuard version into one cache key. */
export function cacheKeyFor(
  fileContentHash: string,
  configFingerprint: string,
): string {
  return hash(`${CODEGUARD_VERSION}:${configFingerprint}:${fileContentHash}`);
}

export function configFingerprint(config: unknown): string {
  return hash(JSON.stringify(config));
}

export class AnalysisCache {
  private data: CacheFile;
  private readonly cachePath: string;
  private dirty = false;

  private constructor(cachePath: string, data: CacheFile) {
    this.cachePath = cachePath;
    this.data = data;
  }

  static async load(repoRoot: string): Promise<AnalysisCache> {
    const cachePath = path.join(repoRoot, ".codeguard", "cache.json");
    try {
      const raw = await fs.readFile(cachePath, "utf8");
      const parsed = JSON.parse(raw) as CacheFile;
      if (parsed.version !== CODEGUARD_VERSION) {
        return new AnalysisCache(cachePath, { version: CODEGUARD_VERSION, entries: {} });
      }
      return new AnalysisCache(cachePath, parsed);
    } catch {
      return new AnalysisCache(cachePath, { version: CODEGUARD_VERSION, entries: {} });
    }
  }

  get(filePath: string, key: string): Violation[] | undefined {
    const entry = this.data.entries[filePath];
    if (entry && entry.key === key) return entry.violations;
    return undefined;
  }

  set(filePath: string, key: string, violations: Violation[]): void {
    this.data.entries[filePath] = { key, violations };
    this.dirty = true;
  }

  async persist(): Promise<void> {
    if (!this.dirty) return;
    await fs.mkdir(path.dirname(this.cachePath), { recursive: true });
    await fs.writeFile(this.cachePath, JSON.stringify(this.data), "utf8");
  }
}
