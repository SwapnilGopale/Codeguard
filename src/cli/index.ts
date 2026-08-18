#!/usr/bin/env node
import { Command } from "commander";
import fs from "node:fs/promises";
import path from "node:path";
import pc from "picocolors";
import { run, PipelineConfigError, NotAGitRepositoryError, type RunResult } from "../core/pipeline.js";
import { renderHuman } from "../reporter/human.js";
import { renderJson, renderSarif, renderCompact } from "../reporter/machine.js";
import { renderProfile } from "../reporter/profile.js";
import { installHook } from "../core/hook-installer.js";
import { writeBaseline } from "../core/baseline.js";
import { applyFixes } from "../core/fixer.js";
import { ruleById, BUILT_IN_RULES } from "../rules/registry.js";
import { CONFIG_FILE_NAME, DEFAULT_CONFIG, IGNORE_FILE_NAME } from "../config/defaults.js";
import { findRepoRoot, isGitRepository } from "../git/index.js";

const EXIT = { SUCCESS: 0, VIOLATIONS: 1, CONFIG_ERROR: 2, INTERNAL_ERROR: 3 } as const;

const program = new Command();
program
  .name("codeguard")
  .description("Fast, deterministic, non-AI code review and quality-gate CLI")
  .version("0.1.0");

program
  .option("--staged", "Analyze staged (git add) changes")
  .option("--changed", "Analyze changed files (default behavior)")
  .option("--branch <branch>", "Compare current branch against another branch/ref")
  .option("--file <path...>", "Analyze one or more specific files")
  .option("--all", "Analyze the entire repository, not just changed files")
  .option("--quick", "Skip slower rules (duplication) for fast pre-commit checks")
  .option("--full", "Run every rule, including slower ones (default for pre-push)")
  .option("--fix", "Apply safe, deterministic auto-fixes")
  .option("--dry-run", "With --fix, show what would change without writing files")
  .option("--rule <id>", "Run only a single rule (e.g. CG403)")
  .option("--explain <id>", "Print documentation for a rule and exit")
  .option("--format <format>", "Output format: human | json | sarif | compact", "human")
  .option("--no-color", "Disable colored output")
  .option("--ci", "Non-interactive CI mode")
  .option("--verbose", "Show all violations, not just the top ones")
  .option("--debug", "Print internal debug information")
  .option("--profile", "Print a performance breakdown")
  .option("--install-hook", "Install the pre-push Git hook (shortcut for `codeguard install`)")
  .action(async (opts) => {
    if (opts.explain) {
      explainRule(opts.explain);
      return;
    }

    if (opts.installHook) {
      await runInstall({ hook: "pre-push" });
      return;
    }

    if (opts.fix) {
      await runFix(opts);
      return;
    }

    await runAnalysis(opts);
  });

program
  .command("init")
  .description("Create .codeguard.json and .codeguardignore in the current repository")
  .option("-y, --yes", "Skip prompts, use recommended defaults")
  .action(async () => {
    await runInit();
  });

program
  .command("install")
  .description("Install a Git hook that runs CodeGuard automatically")
  .option("--hook <type>", "pre-push or pre-commit", "pre-push")
  .action(async (opts) => {
    await runInstall({ hook: opts.hook === "pre-commit" ? "pre-commit" : "pre-push" });
  });

program
  .command("baseline")
  .description("Snapshot current violations so only new ones are reported going forward")
  .action(async () => {
    await runBaseline();
  });

async function runAnalysis(opts: Record<string, unknown>): Promise<void> {
  try {
    const result = await run({
      cwd: process.cwd(),
      staged: Boolean(opts.staged),
      branch: typeof opts.branch === "string" ? opts.branch : undefined,
      all: Boolean(opts.all),
      files: Array.isArray(opts.file) ? (opts.file as string[]) : undefined,
      quick: Boolean(opts.quick),
      ruleFilter: typeof opts.rule === "string" ? opts.rule : undefined,
      profile: Boolean(opts.profile),
      debug: Boolean(opts.debug),
    });

    const format = String(opts.format ?? "human");
    let output: string;
    if (format === "json") output = renderJson(result);
    else if (format === "sarif") output = renderSarif(result);
    else if (format === "compact") output = renderCompact(result);
    else output = renderHuman(result, { verbose: Boolean(opts.verbose) });

    console.log(output);

    if (opts.profile) {
      console.log(renderProfile(result));
    }

    process.exitCode = determineExitCode(result);
  } catch (err) {
    handleTopLevelError(err);
  }
}

function determineExitCode(result: RunResult): number {
  const hasAnalyzerFailures = result.analyzerErrors.length > 0 && result.config.failOnAnalyzerError;
  if (hasAnalyzerFailures) return EXIT.INTERNAL_ERROR;
  const gate = result.config.qualityGate;
  if (gate) {
    if (result.errors > gate.maxErrors) return EXIT.VIOLATIONS;
    if (gate.maxNewWarnings !== undefined && result.warnings > gate.maxNewWarnings) {
      return EXIT.VIOLATIONS;
    }
  }
  if (result.errors > 0) return EXIT.VIOLATIONS;
  return EXIT.SUCCESS;
}

function handleTopLevelError(err: unknown): void {
  if (err instanceof PipelineConfigError) {
    console.error(pc.red("Configuration error."));
    console.error("");
    console.error(err.configError.details ?? err.configError.message);
    process.exitCode = EXIT.CONFIG_ERROR;
    return;
  }
  if (err instanceof NotAGitRepositoryError) {
    console.error(pc.red(err.message));
    process.exitCode = EXIT.CONFIG_ERROR;
    return;
  }
  console.error(pc.red("CodeGuard internal error."));
  console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  console.error("");
  console.error("Run with --debug for more information.");
  process.exitCode = EXIT.INTERNAL_ERROR;
}

function explainRule(ruleId: string): void {
  const rule = ruleById(ruleId);
  if (!rule) {
    console.error(pc.red(`Unknown rule: ${ruleId}`));
    process.exitCode = EXIT.CONFIG_ERROR;
    return;
  }
  console.log(pc.bold(`${rule.id} — ${rule.name}`));
  console.log("");
  console.log(rule.description);
  console.log("");
  console.log(`Category:   ${rule.category}`);
  console.log(`Severity:   ${rule.severity} (default)`);
  console.log(`Languages:  ${rule.languages.join(", ")}`);
  console.log(`Enabled:    ${rule.defaultEnabled ? "yes" : "no"} (by default)`);
  console.log("");
  console.log(pc.dim(`See docs/rules/${rule.id}.md for examples, if present.`));
}

async function runInit(): Promise<void> {
  const cwd = process.cwd();
  if (!(await isGitRepository(cwd))) {
    console.error(pc.red("codeguard init must be run inside a Git repository."));
    process.exitCode = EXIT.CONFIG_ERROR;
    return;
  }
  const repoRoot = await findRepoRoot(cwd);

  console.log(pc.bold("CodeGuard initialization"));
  console.log("");

  const hasTsconfig = await exists(path.join(repoRoot, "tsconfig.json"));
  const pkgPath = path.join(repoRoot, "package.json");
  let hasReact = false;
  try {
    const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
    hasReact = Boolean(pkg.dependencies?.react || pkg.devDependencies?.react);
  } catch {
    // no package.json — not fatal
  }

  console.log(pc.green("✓ Detected Git repository"));
  if (hasTsconfig) console.log(pc.green("✓ Detected TypeScript"));
  if (hasReact) console.log(pc.green("✓ Detected React"));
  console.log("");

  const configPath = path.join(repoRoot, CONFIG_FILE_NAME);
  const ignorePath = path.join(repoRoot, IGNORE_FILE_NAME);

  if (!(await exists(configPath))) {
    await fs.writeFile(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n", "utf8");
    console.log(pc.green(`✓ Created ${CONFIG_FILE_NAME}`));
  } else {
    console.log(pc.dim(`${CONFIG_FILE_NAME} already exists, left untouched.`));
  }

  if (!(await exists(ignorePath))) {
    await fs.writeFile(
      ignorePath,
      ["node_modules/", "dist/", "build/", "coverage/", "generated/", "*.min.js", ""].join("\n"),
      "utf8",
    );
    console.log(pc.green(`✓ Created ${IGNORE_FILE_NAME}`));
  } else {
    console.log(pc.dim(`${IGNORE_FILE_NAME} already exists, left untouched.`));
  }

  console.log("");
  console.log("Run " + pc.bold("codeguard install") + " to add a pre-push Git hook.");
}

async function runInstall(opts: { hook: "pre-push" | "pre-commit" }): Promise<void> {
  try {
    const result = await installHook(process.cwd(), opts.hook);
    if (result.alreadyInstalled) {
      console.log(pc.dim(`CodeGuard is already installed in ${result.hookPath}.`));
      return;
    }
    console.log(pc.green(`✓ Installed CodeGuard as a ${opts.hook} hook.`));
    console.log(pc.dim(result.hookPath));
    if (result.appended) {
      console.log(pc.dim("An existing hook was found — CodeGuard was appended safely."));
    }
  } catch (err) {
    handleTopLevelError(err);
  }
}

async function runBaseline(): Promise<void> {
  try {
    const result = await run({ cwd: process.cwd(), all: true, skipBaseline: true });
    const filePath = await writeBaseline(
      result.repoRoot,
      result.violations.map((v) => v.fingerprint!).filter((f): f is string => Boolean(f)),
    );
    console.log(pc.green(`✓ Baseline created with ${result.violations.length} existing violation(s).`));
    console.log(pc.dim(filePath));
  } catch (err) {
    handleTopLevelError(err);
  }
}

async function runFix(opts: Record<string, unknown>): Promise<void> {
  try {
    const result = await run({
      cwd: process.cwd(),
      staged: Boolean(opts.staged),
      branch: typeof opts.branch === "string" ? opts.branch : undefined,
      all: Boolean(opts.all),
      files: Array.isArray(opts.file) ? (opts.file as string[]) : undefined,
    });

    const byFile = new Map<string, typeof result.violations>();
    for (const v of result.violations) {
      const list = byFile.get(v.file) ?? [];
      list.push(v);
      byFile.set(v.file, list);
    }

    const summaries = await applyFixes(byFile, { dryRun: Boolean(opts.dryRun) });
    const total = summaries.reduce((sum, s) => sum + s.fixesApplied, 0);

    if (total === 0) {
      console.log(pc.dim("No safe auto-fixes available."));
      return;
    }

    for (const s of summaries) {
      console.log(`${path.relative(result.repoRoot, s.file)}: ${s.fixesApplied} fix(es)`);
    }
    console.log("");
    console.log(pc.green(`${total} fix${total === 1 ? "" : "es"} applied${opts.dryRun ? " (dry run)" : ""}.`));
  } catch (err) {
    handleTopLevelError(err);
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

program.parseAsync(process.argv).catch((err) => {
  handleTopLevelError(err);
  process.exit(process.exitCode ?? EXIT.INTERNAL_ERROR);
});

void BUILT_IN_RULES; // keep import for future --list-rules command
