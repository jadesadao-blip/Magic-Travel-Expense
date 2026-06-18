---
name: customFetch returns parsed body, not Response
description: api-client-react customFetch resolves to the parsed JSON payload; treating it as a Response (r.ok/r.json()) silently fails every call
---

`customFetch<T>(url)` (lib/api-client-react/src/custom-fetch.ts) returns the **parsed body** of type `T`, and throws `ApiError` itself on non-2xx. It does NOT return a `Response`.

**Wrong (fails on every call):**
```ts
customFetch<Response>(url).then((r) => { if (!r.ok) throw ...; return r.json(); })
```
`r` is the parsed object, so `r.ok` is `undefined` → throws → React Query goes to error/undefined → UI shows perpetual skeleton ("empty boxes") or notification queries silently break.

**Right:**
```ts
customFetch<MyType>(url)   // already parsed, already throws on !ok
```

**Why:** This exact misuse caused the production dashboard analytics + NotificationBell to render empty. The generated orval hooks use customFetch correctly; only hand-written `useQuery` queryFns drifted into the Response pattern.

**How to apply:** When writing a manual `useQuery`/`useMutation` queryFn against this client, never call `.ok`/`.json()` on the result. Grep `customFetch<Response>` to catch regressions.
