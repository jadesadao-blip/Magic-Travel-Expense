---
name: Expo start hangs on interactive port prompt
description: Why the Expo mobile app shows a white screen on port conflict and the correct non-interactive flag
---

# Expo `expo start` hangs on the interactive port-fallback prompt

If `PORT` is already taken (e.g. a stale Metro process from a prior workflow
run, or two workflows running the same `start.sh`), `expo start` drops to an
interactive prompt:

```
? Use port 8100 instead? › (Y/n)
```

In this sandbox there is no TTY to answer it, so the CLI hangs forever, Metro
never boots, and the mobile preview is a **blank white screen**.

**The fix is `CI=1`, NOT `--non-interactive`.** Newer Expo CLI (SDK 54+)
REMOVED the `--non-interactive` flag — it now prints
`--non-interactive is not supported, use $CI=1 instead` and then still drops to
the interactive prompt. `scripts/start.sh` must `export CI=1` (Expo's supported
way to skip all prompts) and run `expo start --port "$PORT"` without
`--non-interactive`.

**Why:** the flag rename silently re-broke the white screen after it had been
"fixed" with `--non-interactive`. `CI=1` is stable across versions.

**How to apply:** when the mobile app is a white screen, check the expo
workflow log for the `Use port N instead?` prompt. If present: kill stale
`expo/bin/cli start` processes (`pkill -f 'expo/bin/cli start'`) so `$PORT`
(8099 here) is free, ensure `start.sh` sets `CI=1`, then restart the workflow.
Verify health by curling `http://localhost:$PORT/` (HTML shell → 200) and the
web entry bundle URL referenced in that shell (`.../expo-router/entry.bundle?platform=web...`
→ 200, multi-MB). The `app_preview` screenshot proxy may still error
`PAGE_UNREACHABLE` during the first browser-driven compile even when Metro is
healthy — trust the curl 200s over the screenshot.
