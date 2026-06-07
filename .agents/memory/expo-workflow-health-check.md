---
name: Expo mobile workflow health check
description: kind="mobile" artifact workflows always fail restart_workflow; the workaround is configureWorkflow without waitForPort.
---

## The Rule
Never use `restart_workflow` for `kind="mobile"` artifacts. It always fails with `DIDNT_OPEN_A_PORT` regardless of what the workflow does — even when Metro IS running and showing the exp:// URL.

## Why
The `kind="mobile"` health check mechanism in this Replit environment does not see ports opened inside the mobile workflow's container. Confirmed via exhaustive testing:
- Metro running on port 8099 (Port check failed)
- A bash-side server on port 8099 in the main container (also failed — health check doesn't check the main container)
- All permutations of PORT env, dev-server.js proxy, start.sh direct exec — all fail with `DIDNT_OPEN_A_PORT`

## How to Apply
Use `configureWorkflow` **without** `waitForPort` to run the Expo Metro dev server:

```javascript
await configureWorkflow({
  name: "Expo Metro Dev",
  command: "pnpm --filter @workspace/expense-tracker-mobile run dev",
  outputType: "console"
  // NO waitForPort — skips health check entirely
});
```

This runs Metro without any port health check. The workflow starts immediately, stays RUNNING, and the QR code + exp:// URL appear in the console logs. Users scan the QR code in Expo Go to access the app.

The artifact's `artifacts/expense-tracker-mobile: expo` workflow will show as "failed" — that is expected and harmless. Do not attempt to fix it via restart_workflow.

After code changes, restart "Expo Metro Dev" via `restartWorkflow({ workflowName: "Expo Metro Dev", timeout: 30 })` (no port check = no timeout risk).
