import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import type { ChangedFile } from "../types/index.js";

const execFileAsync = promisify(execFile);

export class GitError extends Error {}

async function git(args: string[], cwd: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd,
      maxBuffer: 1024 * 1024 * 64,
    });
    return stdout;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new GitError(`git ${args.join(" ")} failed: ${message}`);
  }
}

export async function findRepoRoot(cwd: string): Promise<string> {
  const out = await git(["rev-parse", "--show-toplevel"], cwd);
  return out.trim();
}

export async function isGitRepository(cwd: string): Promise<boolean> {
  try {
    await git(["rev-parse", "--is-inside-work-tree"], cwd);
    return true;
  } catch {
    return false;
  }
}

/** Parses `git diff --name-status` / `--diff-filter` style output into ChangedFile entries. */
function parseNameStatus(output: string, repoRoot: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  for (const line of output.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    const statusCode = parts[0]?.[0];
    if (!statusCode) continue;

    if (statusCode === "R" && parts.length >= 3) {
      files.push({
        status: "renamed",
        previousPath: toAbsolute(parts[1]!, repoRoot),
        path: toAbsolute(parts[2]!, repoRoot),
      });
      continue;
    }

    const filePath = parts[1];
    if (!filePath) continue;

    const status =
      statusCode === "A"
        ? "added"
        : statusCode === "D"
          ? "deleted"
          : statusCode === "M" || statusCode === "T"
            ? "modified"
            : undefined;

    if (!status) continue; // ignore unmerged/unknown statuses defensively
    files.push({ status, path: toAbsolute(filePath, repoRoot) });
  }
  return files;
}

function toAbsolute(relativePath: string, repoRoot: string): string {
  return path.join(repoRoot, relativePath);
}

export interface GetChangedFilesOptions {
  /** Only staged changes (git add), used for pre-commit hooks. */
  staged?: boolean;
  /** Compare current branch against another ref/branch (used for pre-push). */
  branch?: string;
  /** Force analysis of the full repository instead of a diff. */
  all?: boolean;
  cwd: string;
}

export async function getChangedFiles(
  options: GetChangedFilesOptions,
): Promise<ChangedFile[]> {
  const repoRoot = await findRepoRoot(options.cwd);

  if (options.all) {
    const out = await git(["ls-files"], repoRoot);
    return out
      .split("\n")
      .filter(Boolean)
      .map((f) => ({ status: "unchanged" as const, path: toAbsolute(f, repoRoot) }));
  }

  if (options.staged) {
    const out = await git(["diff", "--cached", "--name-status"], repoRoot);
    return parseNameStatus(out, repoRoot);
  }

  if (options.branch) {
    // Three-dot diff: changes on HEAD since it diverged from the target branch.
    const out = await git(
      ["diff", `${options.branch}...HEAD`, "--name-status"],
      repoRoot,
    );
    return parseNameStatus(out, repoRoot);
  }

  // Default: combine staged + unstaged working tree changes against HEAD.
  const out = await git(["diff", "HEAD", "--name-status"], repoRoot);
  const changes = parseNameStatus(out, repoRoot);
  if (changes.length > 0) return changes;

  // Nothing staged/modified relative to HEAD (e.g. right after a commit) —
  // fall back to the last commit's changes so `codeguard` right after
  // `git commit` still has something useful to show.
  try {
    const lastCommit = await git(
      ["diff", "HEAD~1..HEAD", "--name-status"],
      repoRoot,
    );
    return parseNameStatus(lastCommit, repoRoot);
  } catch {
    return [];
  }
}

export async function readFileAtRef(
  repoRoot: string,
  ref: string,
  relativePath: string,
): Promise<string | undefined> {
  try {
    return await git(["show", `${ref}:${relativePath}`], repoRoot);
  } catch {
    return undefined;
  }
}
