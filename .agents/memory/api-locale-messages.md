---
name: API per-request locale for messages
description: How the API serves lo/en error messages by request locale, and why notifications stay Lao
---

# API per-request locale for catalog messages

`lib/locale.ts` resolves a per-request `Locale` (`X-Locale` header wins, else
`Accept-Language` with q-values, else default `lo`). `attachLocale` middleware
sets `req.locale` (registered in `app.ts` after `clerkMiddleware`). Routes return
errors via `msg(req, MSG_X)` instead of `MSG_X.lo`.

**Why notifications keep `.lo`:** `MSG_NOTIF_*` titles in `trips.ts` are persisted
to / displayed to *other* users (approver/owner), not the requester — so the
requester's locale would be wrong. They intentionally stay `MSG_NOTIF_*.lo`.

**How to apply:** any new user-facing error response must use `msg(req, MSG_X)`.
The `messages-catalog.test.ts` Part-2 scan only rejects *bare* Lao literals; it
does not force `msg()` usage, so reviewers must catch raw `.lo` in error payloads.
Default locale is Lao, so existing route tests (no Accept-Language header) keep
asserting Lao strings unchanged.
