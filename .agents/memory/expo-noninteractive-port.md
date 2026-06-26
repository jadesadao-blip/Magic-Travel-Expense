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

**Secondary white-screen cause (font loading):** even with Metro healthy and
the bundle compiled, `_layout.tsx` had `if (!fontsLoaded && !fontError) return null`.
On web (canvas iframe), `FontFace.load()` can silently hang, keeping both flags
falsy forever → permanent white browser background. Fix: add `&& Platform.OS !== "web"`
to the guard so web proceeds immediately. Task #1384 added the same guard to
skip `AnimatedSplash` on web but missed this font guard.

**How to apply:** when the mobile canvas is white after Metro is confirmed
running (curl `http://localhost:8099/` → 200, bundle URL → 200):
1. Check `_layout.tsx` for any `return null` guarded only on font/loading state —
   add `&& Platform.OS !== "web"` to each.
2. Check that the expo workflow is actually running (after background task-agent
   merges it can stop without being restarted). Restart it if needed.
3. Verify health: shell 200 + bundle URL 200 + multi-MB. `app_preview` screenshot
   proxy may error `PAGE_UNREACHABLE` during first compile — trust the curl 200s.
