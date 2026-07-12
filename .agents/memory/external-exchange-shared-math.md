---
name: External exchange math single source
description: Where the external cash-exchange effective-rate/cash-balance math lives and who consumes it
---

# External exchange math single source

The effective-rate and cash-balance rules for external trips (volume-weighted
derived rate REPLACES the configured rate; balance = brought − given +
received − cash spend; legacy totalCash bucket; credit-card spend excluded)
live ONLY in `@workspace/currency` (`lib/currency/src/externalExchange.ts`),
with unit tests pinning the contract in `lib/currency/src/__tests__/`.

Consumers of the SAME implementation:
- API server routes for external trips (effective rates, cash balances, stranded-currency checks)
- Web e2e `external-cash-exchange.spec.ts` stateful mock
- Mobile e2e `external-cash-exchange.spec.ts` stateful mock

**Why:** both browser suites used to hand-copy the server math into their
mocks; a server rule change left the mocks stale and the tests kept passing
against outdated math.

**How to apply:** change exchange rules in the lib, never re-inline them in
the server route or a test mock. The shared `computeCashBalances` returns
balances sorted by currency code and takes a structural trip-like object
(`cashAmounts`/`totalCash`/`baseCurrency`/`exchangeRates`), so drizzle trip
rows pass directly. Note the web artifact's tsconfig does NOT typecheck
`e2e/` (mobile's does); verify web spec edits with an ad-hoc tsconfig or a
run.
