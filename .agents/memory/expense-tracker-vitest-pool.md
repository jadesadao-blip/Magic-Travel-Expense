---
name: expense-tracker web vitest pool & run observability
description: Which vitest pool keeps the expense-tracker web suite reliable in one command, and how to actually observe a full run in this environment.
---

# expense-tracker web vitest pool

The full web suite is ~79 files / ~760 tests of jsdom + heavy module graphs
(radix-ui, recharts, etc.). Pool choice for `artifacts/expense-tracker/vitest.config.ts`:

- **`forks` + `isolate: true` + `maxWorkers: 6`** = reliable. Lightweight child
  processes, no persistent VM heap, fresh module registry per file (no
  cross-file pollution). Full suite completes ~44s (vitest-reported), no OOM.
- **`vmForks`** (the old default) is fast (~69s) because VM contexts make
  isolation cheap, but long-lived contexts accumulate heap across files and get
  OOM-killed intermittently (exit -1, no output).
- **`vmThreads`** is WORSE: threads share one heap, so VM contexts accumulate in
  a single process and OOM faster.
- **`vmForks` + `vmMemoryLimit`** prevents OOM only if the limit is below peak,
  which forces worker recycling = re-import = slow (>2min). Not worth it.
- Vitest 4 **removed `poolOptions`** — worker counts are now top-level
  (`maxWorkers`/`minWorkers`); a `poolOptions.forks.maxForks` is silently
  ignored and you get one fork per CPU → OOM. Watch for the DEPRECATED warning.

**Why:** task was to make `pnpm --filter @workspace/expense-tracker test` run
reliably in one command without OOM/pollution.

## Observing a full run in the agent session
- The bash tool kills foreground commands at ~115s; `setsid`/background jobs get
  reaped by the environment mid-run; `/tmp` and untracked files inside artifact
  dirs get cleaned. So any run >~110s is NOT observable via plain bash here.
- To verify a long-running suite, run the **platform validation workflow**
  (`restart_workflow("test-expense-tracker", workflow_timeout=200)`) then read
  `refresh_all_logs` / `/tmp/logs/test-expense-tracker_*.log`. The platform
  runner is not subject to the session reaper and captures the full output.
- For suites with NO pre-registered workflow (e.g. api-server tests), use a
  **validation run** instead: `setValidationCommand` + `startValidationRun`
  (code_execution). It blocks to completion, captures full output, and is fast
  (api-server ~30s). Detached bash vitest under non-TTY buffers ALL output until
  exit, so it looks hung for many minutes and is useless for observation — don't
  retry it, switch to a validation run.
