---
name: jest cannot run dynamic import() in mobile artifact
description: Why native branches using await import() fail under jest-expo and how to make them testable
---

# Dynamic `import()` is unrunnable under the mobile jest setup

In `artifacts/expense-tracker-mobile`, babel-preset-expo (SDK 54) in the jest/test
env does NOT down-level `await import("...")` to a lazy `require`. At runtime jest
throws: `A dynamic import callback was invoked without --experimental-vm-modules`.
So ANY code path that does a real `await import(...)` will throw under jest, get
caught by surrounding try/catch, and its mocks are never reached — the failure
looks like "mock called 0 times", not a clear import error.

**Why:** no `babel-plugin-dynamic-import-node` / `@babel/plugin-transform-dynamic-import`
is installed, and editing the shared `babel.config.js` (even env.test) has a large
blast radius across all suites (import.meta handling, double module transforms).

**How to apply:** to keep a lazy native-only dynamic import (web-safe) AND make it
unit-testable, move the `import()` calls into a tiny dedicated helper module
(e.g. `utils/lazyNativeModules.ts` exporting `importFileSystem()` / `importSharing()`),
then `jest.mock("@/utils/lazyNativeModules", ...)` in the test. The mock replaces the
whole helper so the real `import()` never executes, while the caller's logic (base64
decode, cache path, write, share, error handling) is genuinely exercised. Do NOT try
to `jest.mock("expo-file-system/legacy")` directly — the dynamic import still runs and
throws before the mock is consulted. Verify with a direct
`npx jest <file> --ci` run (warm cache) — the watch workflow is flaky at picking up
new/edited files and its log mtime can stay stale after restart.
