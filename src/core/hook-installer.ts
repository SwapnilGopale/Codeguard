import fs from "node:fs/promises";
import path from "node:path";
import { findRepoRoot } from "../git/index.js";

const MARKER_START = "# >>> CodeGuard >>>";
const MARKER_END = "# <<< CodeGuard <<<";

function hookScript(hookType: "pre-push" | "pre-commit"): string {
  const flag = hookType === "pre-commit" ? "--staged --quick" : "";
  return [
    MARKER_START,
    "# Installed by `codeguard install`. Safe to edit outside the markers.",
    `npx codeguard ${flag} --ci`.trim(),
    "CODEGUARD_EXIT=$?",
    "if [ $CODEGUARD_EXIT -ne 0 ]; then",
    "  exit $CODEGUARD_EXIT",
    "fi",
    MARKER_END,
  ].join("\n");
}

export interface InstallResult {
  hookPath: string;
  created: boolean;
  appended: boolean;
  alreadyInstalled: boolean;
}

export async function installHook(
  cwd: string,
  hookType: "pre-push" | "pre-commit" = "pre-push",
): Promise<InstallResult> {
  const repoRoot = await findRepoRoot(cwd);
  const hooksDir = path.join(repoRoot, ".git", "hooks");
  const hookPath = path.join(hooksDir, hookType);

  await fs.mkdir(hooksDir, { recursive: true });

  let existing = "";
  let exists = true;
  try {
    existing = await fs.readFile(hookPath, "utf8");
  } catch {
    exists = false;
  }

  if (existing.includes(MARKER_START)) {
    return { hookPath, created: false, appended: false, alreadyInstalled: true };
  }

  const script = hookScript(hookType);
  const newContent = exists
    ? `${existing.trimEnd()}\n\n${script}\n`
    : `#!/bin/sh\n${script}\n`;

  await fs.writeFile(hookPath, newContent, { mode: 0o755 });
  await fs.chmod(hookPath, 0o755);

  return { hookPath, created: !exists, appended: exists, alreadyInstalled: false };
}
