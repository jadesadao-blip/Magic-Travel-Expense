---
name: Expo non-interactive port fallback
description: Metro hangs silently (white screen) when port is occupied and shell is non-interactive; --non-interactive flag fixes it.
---

## Rule
Always pass `--non-interactive` to `expo start` in `scripts/start.sh`.

**Why:** When two workflows run the same Expo start command simultaneously (e.g. legacy `Expo Metro Dev` + artifact `expo` workflow), the second process finds its port already taken. Metro prompts "Use port XXXX instead?" — but in a non-interactive shell this prompt never gets answered and Metro hangs, causing a blank/white screen in the preview.

**How to apply:** In `artifacts/expense-tracker-mobile/scripts/start.sh`, the exec line should always include `--non-interactive`:
```sh
exec pnpm exec expo start --port "${PORT:-8082}" --non-interactive
```
This makes Metro automatically fall back to the next available port without blocking.
