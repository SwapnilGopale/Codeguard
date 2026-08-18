# CodeGuard

**A fast, deterministic, non-AI code review and quality-gate CLI.**

CodeGuard runs before you push and tells you exactly what's wrong, why it matters, and where to fix it — using AST analysis, Git diffing, and configurable rules. No LLMs, no embeddings, no network calls, no external services. It works the same way every time, on code written by anyone (or anything).

```
$ git push

CodeGuard
─────────

Analyzing 8 changed files...

✓ 8 files analyzed
✓ 41 rules evaluated

Results:
✖ 1 ERROR
⚠ 2 WARNINGS

✖ CG403
src/components/UserList.tsx:82

Direct API call detected in React component.

Push blocked. Fix the error and try again.
Analysis completed in 0.84s.
```

## Why CodeGuard?

Linters catch syntax issues. Formatters catch style issues. CodeGuard catches the things in between: components that reach into `fetch()` directly, functions that quietly grow past 200 lines, catch blocks that swallow errors, secrets pasted into config files, architecture boundaries nobody wrote down but everybody assumes. It's deterministic — the same code always produces the same result, with no AI in the loop.

## Features

- **Incremental by default** — analyzes only the files that changed (staged, branch diff, or explicit file list), not the whole repo
- **Fast** — sub-second on typical changesets; content-hash caching skips unchanged files entirely
- **AST-first** — rules are built on the TypeScript compiler API, not regex-matching source text
- **30+ built-in rules** across complexity, duplication, React, TypeScript, JavaScript, security, and general hygiene
- **Custom architecture rules** — define import boundaries your organization enforces (e.g. "components can't import API clients") in JSON, no code required
- **Baseline support** — adopt CodeGuard on an existing codebase without fixing thousands of pre-existing issues first
- **Inline suppression** — `// codeguard-disable-next-line CG101 -- reason`
- **Git hook installer** — one command wires CodeGuard into `pre-push` (or `pre-commit`) without clobbering an existing hook
- **Multiple output formats** — human-readable, JSON, SARIF (for security tooling), and compact (for hooks/CI)
- **100% offline** — no API keys, no telemetry, no code ever leaves your machine

## Installation

```bash
yarn install
yarn build
```

Then either link it globally or run it from `bin/codeguard.js` / via `yarn dev` during development.

## Quick Start

```bash
codeguard init      # creates .codeguard.json and .codeguardignore
codeguard install    # installs a pre-push Git hook
codeguard             # analyzes current changes right now
```

## Git Hook

```bash
codeguard install                  # pre-push (default)
codeguard install --hook pre-commit
```

CodeGuard never overwrites an existing hook — it appends itself safely between marker comments, so any existing hook logic keeps running.

## Configuration

`.codeguard.json` in your repo root:

```jsonc
{
  "version": 1,
  "language": { "typescript": true, "javascript": true, "java": false },
  "thresholds": {
    "maxFunctionLines": 50,
    "maxComplexity": 10,
    "maxNestingDepth": 4,
    "maxParameters": 5
    // ...see src/config/defaults.ts for the full list
  },
  "rules": {
    "CG403": "error",
    "CG101": "warning",
    "CG803": "off"
  },
  "architecture": {
    "rules": [
      {
        "id": "ARCH001",
        "description": "Components cannot import API clients",
        "from": "src/components/**",
        "forbiddenImports": ["src/api/**"]
      }
    ]
  },
  "ignore": ["**/generated/**", "**/dist/**"],
  "failOnAnalyzerError": true
}
```

`.codeguardignore` uses the same glob syntax as `.gitignore`.

## Rules

Every rule has a stable ID (`CGxxx`) and can be looked up with:

```bash
codeguard --explain CG403
```

| Category | Rules |
|---|---|
| Complexity | CG101–CG106 (cyclomatic complexity, function/class size, nesting, parameter count, method count) |
| Duplication | CG201 (structural, cross-file, normalized for identifier/literal names) |
| React | CG401–CG405 (large components, effect count, direct API calls, JSX business logic, prop count) |
| TypeScript | CG451–CG454 (`any`, non-null assertions, unsafe `as`, unused exports) |
| JavaScript | CG501–CG504 (`console.log`, `debugger`, empty/ignored catch blocks) |
| Security | CG701–CG704 (hardcoded secrets, XSS-prone APIs, SQL injection, insecure HTTP) |
| General | CG801–CG804 (TODO/FIXME, commented-out code, magic numbers, hardcoded URLs) |
| Testing | CG901 (missing tests for configured file categories, opt-in) |
| Architecture | User-defined, via `.codeguard.json` |

Severity, and whether a rule runs at all, is fully configurable per-project. Errors block the push; warnings and info do not.

## CLI Commands

```
codeguard                     analyze current changes (staged + working tree)
codeguard --staged            analyze staged changes only
codeguard --branch main       analyze changes since diverging from main
codeguard --file a.ts b.ts    analyze specific files
codeguard --all               analyze the entire repository
codeguard --quick             skip slower rules (used by the pre-commit hook)
codeguard --fix [--dry-run]   apply safe, deterministic auto-fixes
codeguard --rule CG403        run a single rule
codeguard --explain CG403     print a rule's documentation
codeguard --format json|sarif|compact
codeguard --profile           print a performance breakdown
codeguard --debug             print internal diagnostics
codeguard init                scaffold .codeguard.json / .codeguardignore
codeguard install [--hook pre-commit|pre-push]
codeguard baseline            snapshot existing violations, report only new ones going forward
```

## Exit Codes

| Code | Meaning |
|---|---|
| 0 | No blocking violations |
| 1 | One or more errors found |
| 2 | Configuration error |
| 3 | CodeGuard internal error |

## CI Integration

```bash
codeguard --all --format sarif --ci
```

Works the same in GitHub Actions, GitLab CI, Jenkins, or any shell — no interactive prompts, stable output, standard exit codes.

## Architecture

```
src/
  cli/        commander.js entry point
  core/       pipeline orchestration, baseline, caching glue, fixer, hook installer
  git/        Git CLI wrapper (diff detection, no libgit2/native deps)
  parser/     TypeScript compiler API wrapper (parses .ts/.tsx/.js/.jsx)
  rules/      every rule, grouped by category, plus shared AST utilities
  config/     .codeguard.json loading, defaults, validation
  cache/      content-hash based result cache
  reporter/   human / JSON / SARIF / compact / profile output
  types/      shared types (Violation, Severity, CodeGuardConfig, ...)
```

The pipeline (`src/core/pipeline.ts`) is intentionally linear and readable: load config → detect changed files → filter ignored → parse → run applicable rules (cache-aware, bounded concurrency) → apply suppressions → apply baseline → sort → report → exit code. See section 61 of the original spec for the full breakdown.

## Performance

Targets (changed-files mode, not `--all`):

| Changeset | Target | Observed |
|---|---|---|
| 1–5 files | < 500ms | ~50-100ms |
| 5–30 files | < 2s | ~100-300ms |
| 30–100 files | < 5s | scales linearly; content-hash cache makes repeat runs near-instant |

Run `codeguard --profile` to see a per-phase breakdown for your own repository.

## Testing

```bash
yarn test        # unit + integration tests (vitest)
yarn typecheck    # strict TypeScript, no emit
```

Tests cover: per-rule positive/negative/boundary/config cases, and integration tests that spin up real temporary Git repositories (staged changes, empty repos, ignore patterns, malformed config, determinism).

## Roadmap

Implemented in this version: full CLI, Git integration, pre-push/pre-commit hooks, AST-based rule engine (TS/JS), 30+ rules, custom architecture rules, caching, baseline, inline suppression, JSON/SARIF/compact output, safe auto-fix, `init`/`install`/`baseline` commands, unit + integration tests.

Not yet implemented (see the original spec for full scope):
- **Java rule set** (CG601–CG606) — the parser/rule-engine architecture already supports adding a second language; Java would need its own parser adapter (e.g. via a lightweight Java grammar) plugged into the same `Rule` interface.
- **React dashboard** — the CLI and JSON output are the source of truth the dashboard would visualize; not required for the CLI to be useful on its own.
- **PR/CI comment posting** — deliberately deferred per the original spec (section 58).
- **True worker-thread parallelism** — the current bounded pool is single-process/async; profiling on very large (10k+ file) `--all` runs would tell us if `worker_threads` is actually needed.

## License

MIT
