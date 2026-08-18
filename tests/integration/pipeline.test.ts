import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run } from "../../src/core/pipeline.js";

const execFileAsync = promisify(execFile);

async function git(args: string[], cwd: string): Promise<void> {
  await execFileAsync("git", args, { cwd });
}

describe("integration: pipeline against a real Git repository", () => {
  let repoDir: string;

  beforeEach(async () => {
    repoDir = await fs.mkdtemp(path.join(os.tmpdir(), "codeguard-it-"));
    await git(["init", "-q"], repoDir);
    await git(["config", "user.email", "t@t.com"], repoDir);
    await git(["config", "user.name", "T"], repoDir);
    await fs.writeFile(path.join(repoDir, "README.md"), "# test\n");
    await git(["add", "-A"], repoDir);
    await git(["commit", "-qm", "init"], repoDir);
  });

  afterEach(async () => {
    await fs.rm(repoDir, { recursive: true, force: true });
  });

  it("detects violations in a staged file", async () => {
    const filePath = path.join(repoDir, "bad.ts");
    await fs.writeFile(filePath, `function f() { debugger; }\n`);
    await git(["add", "bad.ts"], repoDir);

    const result = await run({ cwd: repoDir, staged: true });
    expect(result.violations.some((v) => v.ruleId === "CG502")).toBe(true);
    expect(result.errors).toBeGreaterThan(0);
  });

  it("reports no violations for clean code", async () => {
    const filePath = path.join(repoDir, "good.ts");
    await fs.writeFile(filePath, `export function add(a: number, b: number): number {\n  return a + b;\n}\n`);
    await git(["add", "good.ts"], repoDir);

    const result = await run({ cwd: repoDir, staged: true });
    expect(result.errors).toBe(0);
  });

  it("ignores files matched by .codeguard.json ignore patterns", async () => {
    await fs.mkdir(path.join(repoDir, "generated"), { recursive: true });
    await fs.writeFile(path.join(repoDir, "generated", "bad.ts"), `function f() { debugger; }\n`);
    await git(["add", "-A"], repoDir);

    const result = await run({ cwd: repoDir, staged: true });
    expect(result.violations).toHaveLength(0);
  });

  it("handles an empty repository (no changes) without crashing", async () => {
    const result = await run({ cwd: repoDir, staged: true });
    expect(result.violations).toHaveLength(0);
    expect(result.errors).toBe(0);
  });

  it("throws a ConfigError-wrapping error for malformed .codeguard.json", async () => {
    await fs.writeFile(path.join(repoDir, ".codeguard.json"), `{ not valid json `);
    await git(["add", "-A"], repoDir);
    await expect(run({ cwd: repoDir, staged: true })).rejects.toThrow();
  });

  it("produces identical results across repeated runs (determinism)", async () => {
    await fs.writeFile(
      path.join(repoDir, "multi.ts"),
      `function f(a,b,c,d,e,f) { console.log("x"); debugger; }\n`,
    );
    await git(["add", "-A"], repoDir);

    const first = await run({ cwd: repoDir, staged: true });
    const second = await run({ cwd: repoDir, staged: true });
    expect(first.violations.map((v) => v.ruleId + v.startLine)).toEqual(
      second.violations.map((v) => v.ruleId + v.startLine),
    );
  });
});
