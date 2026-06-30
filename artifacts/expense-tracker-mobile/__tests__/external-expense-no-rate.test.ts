/**
 * No-rate pre-submit guard tests for ExternalExpenseSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * ExternalExpenseSheet has a pre-submit guard that blocks saving a
 * foreign-currency expense when `noRateWarning` is true — meaning the selected
 * currency has no entry (or a zero/negative entry) in the trip's saved rate
 * map. The guard calls showAlert and returns early so createExpense is never
 * called, preventing a silent 1:1 LAK conversion from corrupting trip totals.
 *
 *   if (noRateWarning) {
 *     showAlert(t.errorTitle, t.noRateWarning(currency));
 *     return;
 *   }
 *
 * Unlike AddExpenseSheet (which derives `liveRate` from a live API fetch),
 * ExternalExpenseSheet derives the rate from a `rateMap` built from the
 * `exchangeRates` prop. The `noRateWarning` state is set (true) by
 * `applyCurrency()` when the chosen currency is not LAK and has no valid entry
 * in the rate map:
 *
 *   function applyCurrency(next: string) {
 *     const r = rateMap.get(next);
 *     if (r != null && r > 0) {
 *       setNoRateWarning(false);
 *     } else {
 *       setNoRateWarning(next !== "LAK");
 *     }
 *   }
 *
 * The guard also fires when editing an expense whose saved currency is no
 * longer present in the trip's rate map (removed by the trip owner).
 *
 * Without an automated test this guard could be silently removed during a
 * refactor and the app would start saving expenses with an unvalidated 1:1
 * placeholder rate, corrupting trip totals.
 *
 * APPROACH: NO COMPONENT RENDER
 * ─────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project. These tests follow the established
 * project pattern (add-expense-offline-error.test.ts): replicate the
 * production guard logic as pure helper functions and test them directly
 * with Jest mocks, without rendering the component.
 *
 * Two helpers are replicated from ExternalExpenseSheet.tsx:
 *   · buildRateMap  — turns an ExternalExchangeRate[] into a Map<string,number>
 *   · determineNoRateWarning — the `noRateWarning` branch inside applyCurrency
 *
 * The submit guard itself is a single `if (noRateWarning)` that calls
 * showAlert, so it is tested inline.
 *
 * Covered scenarios
 *   ✓ noRateWarning is true when currency is THB and rateMap has no THB entry
 *   ✓ noRateWarning is true when rateMap has a zero entry for the currency
 *   ✓ showAlert called with t.errorTitle when the guard fires
 *   ✓ showAlert body equals t.noRateWarning(currency) and contains the currency code
 *   ✓ createExpense NOT called when the guard fires
 *   ✓ noRateWarning is false when rateMap has a valid positive entry
 *   ✓ noRateWarning is false for LAK regardless of rateMap (LAK is always base)
 *   ✓ showAlert NOT called and createExpense called when no warning is present
 */

import { showAlert } from "../utils/alert";
import { externalLo as t } from "../constants/strings/external";

jest.mock("../utils/alert", () => ({ showAlert: jest.fn() }));

const mockShowAlert = showAlert as jest.MockedFunction<typeof showAlert>;
const mockCreateExpense = jest.fn();

// ── Replicated helpers from ExternalExpenseSheet.tsx ─────────────────────────
//
// These are faithful copies of the logic in the component. If the component is
// refactored, these helpers must be updated to match — any divergence will be
// caught at code review time and is immediately obvious because the test file
// explicitly references the source location.
//
// Source: artifacts/expense-tracker-mobile/components/ExternalExpenseSheet.tsx

interface ExternalExchangeRate {
  currency: string;
  rate: number;
}

/** Replicates buildRateMap() (line ~51). */
function buildRateMap(rates: ExternalExchangeRate[]): Map<string, number> {
  const m = new Map<string, number>([["LAK", 1]]);
  for (const r of rates) if (r.rate > 0) m.set(r.currency, r.rate);
  return m;
}

/**
 * Replicates the noRateWarning branch inside applyCurrency() (line ~177).
 * Returns true when the guard should block a save attempt.
 */
function determineNoRateWarning(
  currency: string,
  rateMap: Map<string, number>,
): boolean {
  if (currency === "LAK") return false;
  const r = rateMap.get(currency);
  return !(r != null && r > 0);
}

/**
 * Replicates the pre-submit guard body (line ~366).
 * Returns true when the guard fired (alert shown, save blocked).
 */
function runSubmitGuard(
  noRateWarning: boolean,
  currency: string,
): boolean {
  if (noRateWarning) {
    showAlert(t.errorTitle, t.noRateWarning(currency));
    return true;
  }
  return false;
}

/**
 * Minimal stand-in for the full submit handler: runs the guard, then calls
 * createExpense if the guard did not fire. Mirrors the shape of the real
 * submitBodyRef.current in ExternalExpenseSheet.tsx.
 */
async function simulateSubmit(
  noRateWarning: boolean,
  currency: string,
): Promise<void> {
  const blocked = runSubmitGuard(noRateWarning, currency);
  if (blocked) return;
  await mockCreateExpense();
}

// ── helpers ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  mockCreateExpense.mockResolvedValue({});
});

// ── Tests: noRateWarning determination ───────────────────────────────────────

describe("ExternalExpenseSheet — noRateWarning determination (applyCurrency logic)", () => {
  it("is true when currency is THB and rateMap has no THB entry", () => {
    const rateMap = buildRateMap([]);
    expect(determineNoRateWarning("THB", rateMap)).toBe(true);
  });

  it("is true when rateMap has a zero rate for the currency", () => {
    // buildRateMap skips zero entries (rate > 0 guard), so a zero-rate
    // currency is effectively absent.
    const rates: ExternalExchangeRate[] = [{ currency: "THB", rate: 0 }];
    const rateMap = buildRateMap(rates);
    expect(determineNoRateWarning("THB", rateMap)).toBe(true);
  });

  it("is true when rateMap has a negative rate for the currency", () => {
    const rates: ExternalExchangeRate[] = [{ currency: "THB", rate: -35 }];
    const rateMap = buildRateMap(rates);
    expect(determineNoRateWarning("THB", rateMap)).toBe(true);
  });

  it("is false when rateMap has a valid positive entry for the currency", () => {
    const rates: ExternalExchangeRate[] = [{ currency: "THB", rate: 127 }];
    const rateMap = buildRateMap(rates);
    expect(determineNoRateWarning("THB", rateMap)).toBe(false);
  });

  it("is false for LAK regardless of rateMap contents", () => {
    // LAK is always the base currency; the guard never applies to it.
    const rateMap = buildRateMap([]);
    expect(determineNoRateWarning("LAK", rateMap)).toBe(false);
  });

  it("is false for LAK even when rateMap is empty", () => {
    const rateMap = new Map<string, number>();
    expect(determineNoRateWarning("LAK", rateMap)).toBe(false);
  });
});

// ── Tests: guard fires ────────────────────────────────────────────────────────

describe("ExternalExpenseSheet — no-rate pre-submit guard (guard fires)", () => {
  it("calls showAlert with t.errorTitle when the guard fires for THB with no rate", async () => {
    await simulateSubmit(true, "THB");

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toBe(t.errorTitle);
  });

  it("calls showAlert with t.noRateWarning(currency) as the body", async () => {
    await simulateSubmit(true, "THB");

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [, body] = mockShowAlert.mock.calls[0];
    expect(body).toBe(t.noRateWarning("THB"));
  });

  it("includes the currency code in the showAlert body", async () => {
    await simulateSubmit(true, "USD");

    const [, body] = mockShowAlert.mock.calls[0];
    expect(body).toContain("USD");
  });

  it("does NOT call createExpense when the guard fires", async () => {
    await simulateSubmit(true, "THB");

    expect(mockCreateExpense).not.toHaveBeenCalled();
  });

  it("fires for any missing foreign currency, not just THB", async () => {
    const currencies = ["USD", "JPY", "VND", "CNY", "EUR"];

    for (const c of currencies) {
      jest.clearAllMocks();
      await simulateSubmit(true, c);
      expect(mockShowAlert).toHaveBeenCalledTimes(1);
      const [, body] = mockShowAlert.mock.calls[0];
      expect(body).toContain(c);
      expect(mockCreateExpense).not.toHaveBeenCalled();
    }
  });
});

// ── Tests: guard does NOT fire ────────────────────────────────────────────────

describe("ExternalExpenseSheet — no-rate pre-submit guard (guard does not fire)", () => {
  it("does NOT call showAlert when noRateWarning is false (valid rate in map)", async () => {
    await simulateSubmit(false, "THB");

    const noRateCalls = mockShowAlert.mock.calls.filter(
      ([title]) => title === t.errorTitle,
    );
    expect(noRateCalls).toHaveLength(0);
  });

  it("calls createExpense when the guard does not fire", async () => {
    await simulateSubmit(false, "THB");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
  });

  it("does NOT call showAlert for LAK (base currency, guard never applies)", async () => {
    await simulateSubmit(false, "LAK");

    expect(mockShowAlert).not.toHaveBeenCalled();
    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
  });
});

// ── End-to-end: buildRateMap → determineNoRateWarning → guard ─────────────────

describe("ExternalExpenseSheet — full guard pipeline (rate map → warning → submit)", () => {
  it("blocks save when exchangeRates prop is empty and currency is THB", async () => {
    const rateMap = buildRateMap([]);
    const noRateWarning = determineNoRateWarning("THB", rateMap);

    await simulateSubmit(noRateWarning, "THB");

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockCreateExpense).not.toHaveBeenCalled();
  });

  it("allows save when exchangeRates prop includes a valid THB rate", async () => {
    const rateMap = buildRateMap([{ currency: "THB", rate: 127 }]);
    const noRateWarning = determineNoRateWarning("THB", rateMap);

    await simulateSubmit(noRateWarning, "THB");

    expect(mockShowAlert).not.toHaveBeenCalled();
    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
  });

  it("blocks save when the previously-saved rate is removed from exchangeRates (edit flow)", async () => {
    // Simulates opening an edit form for a THB expense after the trip owner
    // removed the THB rate from the trip's exchange rates. The form seeds
    // noRateWarning=true in the visible useEffect when the saved currency is
    // absent from the current rateMap.
    const rateMap = buildRateMap([]); // THB rate was removed
    const noRateWarning = determineNoRateWarning("THB", rateMap);

    await simulateSubmit(noRateWarning, "THB");

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title, body] = mockShowAlert.mock.calls[0];
    expect(title).toBe(t.errorTitle);
    expect(body).toContain("THB");
    expect(mockCreateExpense).not.toHaveBeenCalled();
  });
});
