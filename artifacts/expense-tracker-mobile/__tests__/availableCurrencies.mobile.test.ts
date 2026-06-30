/**
 * Mobile currency availability tests — mirror of the web's availableCurrencies.test.ts.
 *
 * ARCHITECTURE DIFFERENCE
 * ───────────────────────
 * The web expense-tracker calls availableCurrencies() (from
 * artifacts/expense-tracker/src/lib/exchangeRates.ts) to dynamically build the
 * currency picker from the trip's configured exchange rates and exchange logs.
 * Currencies without a derivable LAK rate are filtered OUT before the picker
 * renders — a currency with a zero or underivable rate simply never appears.
 *
 * The mobile app (AddExpenseSheet.tsx) takes a two-part approach:
 *   1. A static CURRENCIES constant lists the supported currencies.  All of
 *      them appear in the picker regardless of the trip's exchange-rate config.
 *   2. isCurrencyAllowed() is called at submit time to block saving when the
 *      selected currency is not the base currency and its live rate is null or
 *      ≤ 0 (ensuring a bad rate can never corrupt trip totals).
 *
 * isCurrencyAllowed() is the mobile's equivalent of the web's picker-level
 * filter: a currency without a resolvable rate cannot corrupt trip totals
 * because the mutation call never fires.
 *
 * These tests import CURRENCIES and isCurrencyAllowed directly from the
 * production component so that regressions in AddExpenseSheet.tsx are caught
 * immediately — the tests cannot pass if the real guard is removed or broken.
 *
 * WHAT THESE TESTS COVER (mapped to web equivalents)
 * ────────────────────────────────────────────────────
 * 1. CURRENCIES always includes LAK
 *    → web: "always includes LAK even with no exchange rates or logs"
 * 2. Zero live rate blocks submission
 *    → web: "excludes a currency whose configured rate is 0"
 * 3. Null live rate blocks submission (log-only / underivable currency)
 *    → web: "excludes a currency that appears only in exchange logs with
 *            no derivable counterpart rate"
 * 4. Base currency always passes even when liveRate is null
 *    → web: "always includes LAK even when exchange rates list is empty"
 * 5. Positive live rate allows submission
 *    → web: "includes configured currencies with a positive rate"
 * 6. A log-only currency with a derived positive rate is allowed
 *    → web: "includes a log-only currency when its counterpart rate IS known"
 */

import {
  CURRENCIES,
  isCurrencyAllowed,
} from "../components/AddExpenseSheet";

// ── CURRENCIES constant ──────────────────────────────────────────────────────

describe("Mobile currency availability — CURRENCIES constant", () => {
  it("always includes LAK even when no other currencies are available", () => {
    expect(CURRENCIES).toContain("LAK");
  });

  it("LAK is the first entry (default selection for domestic trips)", () => {
    expect(CURRENCIES[0]).toBe("LAK");
  });

  it("is non-empty so the picker always has at least one option", () => {
    expect(CURRENCIES.length).toBeGreaterThan(0);
  });
});

// ── isCurrencyAllowed — the submit-time rate guard ───────────────────────────

describe("Mobile currency availability — isCurrencyAllowed (submit-time guard)", () => {
  const BASE = "LAK";

  // ── zero-rate excluded ──────────────────────────────────────────────────────
  // Web equivalent: "excludes a currency whose configured rate is 0"

  it("blocks a foreign currency when its live rate is exactly 0", () => {
    expect(isCurrencyAllowed("THB", BASE, 0)).toBe(false);
  });

  it("blocks a foreign currency when its live rate is negative", () => {
    expect(isCurrencyAllowed("USD", BASE, -1)).toBe(false);
  });

  // ── underivable / log-only currency excluded ────────────────────────────────
  // Web equivalent: "excludes a currency that appears only in exchange logs
  //   with no derivable counterpart rate"
  //
  // On mobile the live-rate fetch returns null when the server cannot derive a
  // rate (e.g. a log-only currency like VND where neither side has a known LAK
  // rate, or simply no exchange log exists for the selected currency).

  it("blocks a foreign currency when its live rate is null (underivable)", () => {
    expect(isCurrencyAllowed("VND", BASE, null)).toBe(false);
  });

  it("blocks every non-base CURRENCIES entry when liveRate is null", () => {
    const blocked = CURRENCIES.filter(
      (c) => c !== BASE && !isCurrencyAllowed(c, BASE, null),
    );
    expect(blocked).toEqual(CURRENCIES.filter((c) => c !== BASE));
  });

  // ── LAK (baseCurrency) always passes ────────────────────────────────────────
  // Web equivalent: "always includes LAK even with no exchange rates or logs"
  //
  // The guard condition short-circuits for baseCurrency so LAK is allowed
  // without any live-rate lookup.

  it("does NOT block LAK even when liveRate is null", () => {
    expect(isCurrencyAllowed("LAK", BASE, null)).toBe(true);
  });

  it("does NOT block LAK even when liveRate is 0", () => {
    expect(isCurrencyAllowed("LAK", BASE, 0)).toBe(true);
  });

  it("does NOT block baseCurrency regardless of liveRate value", () => {
    const bases = ["LAK", "USD", "THB"];
    for (const base of bases) {
      expect(isCurrencyAllowed(base, base, null)).toBe(true);
      expect(isCurrencyAllowed(base, base, 0)).toBe(true);
      expect(isCurrencyAllowed(base, base, -99)).toBe(true);
    }
  });

  // ── currencies with a positive rate are accepted ────────────────────────────
  // Web equivalent: "includes configured currencies with a positive rate"

  it("allows a foreign currency when liveRate is a positive number", () => {
    expect(isCurrencyAllowed("USD", BASE, 21000)).toBe(true);
    expect(isCurrencyAllowed("THB", BASE, 600)).toBe(true);
    expect(isCurrencyAllowed("VND", BASE, 1.2)).toBe(true);
  });

  it("allows every CURRENCIES entry when each has a positive live rate", () => {
    const fakeRate = 100;
    const allowed = CURRENCIES.filter((c) => isCurrencyAllowed(c, BASE, fakeRate));
    expect(allowed).toEqual(CURRENCIES);
  });

  // ── log-only currency that IS derivable is allowed ──────────────────────────
  // Web equivalent: "includes a log-only currency when its counterpart rate IS known"
  //
  // On mobile the live-rate endpoint derives the rate server-side and returns a
  // positive number when a counterpart rate is known.  The guard accepts any
  // positive rate, regardless of whether it came from a configured rate or a
  // log derivation.

  it("allows a log-only currency when the server derives a positive rate", () => {
    const derivedVndLakRate = 21000 * (2_300_000 / 100);
    expect(isCurrencyAllowed("VND", BASE, derivedVndLakRate)).toBe(true);
  });

  // ── zero-amounts log entry (underiviable) → null rate → blocked ─────────────
  // Web equivalent: "excludes a log currency when both sides have zero amounts"

  it("blocks a currency whose log entry had zero amounts (server returns null rate)", () => {
    expect(isCurrencyAllowed("CNY", BASE, null)).toBe(false);
  });
});
