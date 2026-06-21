---
name: expense-tracker web test isolation
description: ExpenseEntryModal.test.tsx fails in isolation but passes in the full suite; don't trust single-file runs.
---

# ExpenseEntryModal.test.tsx is order/setup dependent

Running `vitest run src/components/ExpenseEntryModal.test.tsx` ALONE fails ~11 of 24
tests (e.g. "description is optional", "no bill without remark", retry-pending,
timezone round-trip), even with `TZ=America/New_York`. The SAME 11 fail against an
unmodified HEAD checkout — so isolated failures are NOT a regression signal.

The canonical full suite `pnpm --filter @workspace/expense-tracker test`
(= `TZ=America/New_York vitest run`) passes all files via shared global setup/state.

**Why:** these tests rely on warm modules / leaked state / ordering provided by the
full run; in isolation the async `waitFor` assertions and the empty-description path
behave differently.

**How to apply:** never use a single-file `vitest run` of this file to judge
pass/fail. Validate with the full `pnpm test`. To check whether a change is a
regression, compare the same invocation against HEAD (read-only `git show HEAD:path`
into the working file with backup/restore — no destructive git).

Related contract gap: the web tests assert "description is optional" while the server
`CreateExpenseBody`/`UpdateExpenseBody` still require `zod.string().min(1)`. The
accommodation save bug was fixed client-side only (auto-derive a non-empty
description for the `ຄ່າທີ່ພັກ` category); making description optional everywhere
remains an open product decision requiring server-schema changes.
