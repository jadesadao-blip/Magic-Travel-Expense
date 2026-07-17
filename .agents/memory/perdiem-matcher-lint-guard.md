---
name: Per-diem matcher lint guard
description: Guard that fails pnpm check when the " · 70%" per-diem name matcher is copied outside lib/perdiem-rules
---

The per-diem name-normalization rule (" · 70%" suffix / "(...)" stripping, unnamed-row
fallback) must live ONLY in `lib/perdiem-rules`. A shared guard,
`scripts/lint-perdiem-matcher.mjs`, is wired into the `check` script of api-server,
expense-tracker, expense-tracker-mobile, and scripts (which also scans `../lib`).

**Rule:** any line where `70%` appears together with a string/regex matcher operation
(`.replace/.match/.test/.split/.endsWith/.includes/new RegExp/…`) or inside a regex
literal fails the check, unless the file is under `lib/perdiem-rules`.

**Why:** the matcher was historically copy-pasted 3× and a 4th live copy
(`.replace(/ · 70%$/)` in a web component) was found and removed when the guard landed;
diverging copies caused false "over budget" flags.

**How to apply:**
- Building the label by concatenation (`name + " · 70%"`) is NOT flagged; comments are stripped.
- Legit test/e2e render assertions that must reference the raw marker get a trailing
  `// perdiem-matcher-allow` comment (same line or line above).
- The engine exports `findMatcherViolations` and is unit-tested in
  `scripts/src/__tests__/lint-perdiem-matcher.test.ts`.
