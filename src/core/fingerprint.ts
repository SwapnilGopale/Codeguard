import crypto from "node:crypto";
import type { Violation } from "../types/index.js";

/**
 * A fingerprint that stays stable when unrelated lines elsewhere in the file
 * shift (so a baseline captured today still matches the same violation next
 * week even if code was added above it), but changes if the violation's
 * own content changes. Includes the flagged line's own source text so that
 * two violations with the same rule+message in the same file (e.g. two
 * separate `console.log` calls) don't collide onto a single fingerprint.
 */
export function fingerprintOf(
  violation: Violation,
  relativePath: string,
  lineText?: string,
): string {
  const basis = `${violation.ruleId}:${relativePath}:${violation.message}:${(lineText ?? "").trim()}`;
  return crypto.createHash("sha1").update(basis).digest("hex").slice(0, 16);
}
