---
name: Mobile API error classification (network vs server)
description: How to tell an offline/connectivity failure from a server error when a mobile mutation rejects.
---
customFetch (lib/api-client-react/src/custom-fetch.ts) throws an `ApiError`
(exported from `@workspace/api-client-react`) only when it got an HTTP response
with a non-2xx status — i.e. the server was reachable. A connectivity/offline
failure rejects earlier inside `fetch` as a plain `TypeError`, which is NOT an
ApiError.

**Rule:** to surface distinct "check your internet" vs "server had a problem"
messages, branch on `err instanceof ApiError` (server) else network.

**Why:** mobile onboarding/settings save-failure UX needs offline-specific
copy; a new user on flaky wifi otherwise hits a dead-end generic alert.

**How to apply:** import { ApiError } from "@workspace/api-client-react" in the
mutation's catch block. Local form state (fullName/department) is untouched on
failure, so retry already preserves input — no extra state work needed.
