import { describe, it, expect } from "vitest";
import {
  computeEffectiveRates,
  computeCashBalances,
  toFiniteAmount,
} from "../externalExchange";

/**
 * Pins the canonical external cash-exchange math shared by the API server
 * (artifacts/api-server/src/routes/external.ts) and both browser e2e suites'
 * stateful mocks. If a rule here changes, the server AND the e2e mocks change
 * with it — these tests document the contract so a change is always a
 * conscious, visible decision.
 */

const rate = (currency: string, rateValue: number) => ({
  currency,
  rate: rateValue,
});

let nextId = 1;
const exch = (
  fromCurrency: string,
  amountGiven: number,
  toCurrency: string,
  amountReceived: number,
  id?: number,
) => ({
  id: id ?? nextId++,
  fromCurrency,
  amountGiven,
  toCurrency,
  amountReceived,
});

describe("computeEffectiveRates", () => {
  it("returns configured rates unchanged when there are no exchanges", () => {
    expect(computeEffectiveRates([rate("USD", 20_000)], [])).toEqual([
      { currency: "USD", rate: 20_000 },
    ]);
  });

  it("drops configured rates that are zero, negative, or non-finite", () => {
    expect(
      computeEffectiveRates(
        [rate("USD", 20_000), rate("THB", 0), rate("VND", -1), rate("JPY", NaN)],
        [],
      ),
    ).toEqual([{ currency: "USD", rate: 20_000 }]);
  });

  it("derives a rate for the to-currency (givenLak / received) and it REPLACES the configured rate", () => {
    // 100 USD @ 20,000 = 2,000,000 LAK → 3,500 THB ⇒ 571.43 LAK/THB,
    // replacing the stale configured 600.
    const rates = computeEffectiveRates(
      [rate("USD", 20_000), rate("THB", 600)],
      [exch("USD", 100, "THB", 3_500)],
    );
    const thb = rates.find((r) => r.currency === "THB");
    expect(thb?.rate).toBeCloseTo(2_000_000 / 3_500, 6);
  });

  it("volume-weights multiple exchanges into the same currency", () => {
    // 100 USD→3,500 THB and 200 USD→7,400 THB:
    // (100+200)*20,000 / (3,500+7,400) LAK per THB.
    const rates = computeEffectiveRates(
      [rate("USD", 20_000)],
      [exch("USD", 100, "THB", 3_500), exch("USD", 200, "THB", 7_400)],
    );
    const thb = rates.find((r) => r.currency === "THB");
    expect(thb?.rate).toBeCloseTo((300 * 20_000) / 10_900, 6);
  });

  it("replays exchanges oldest-first (by id) so chained currencies work", () => {
    // USD→SGD then SGD→MYR: MYR's rate derives from SGD's derived rate,
    // regardless of array order.
    const chain = [
      exch("SGD", 100, "MYR", 350, 2),
      exch("USD", 100, "SGD", 130, 1),
    ];
    const rates = computeEffectiveRates([rate("USD", 20_000)], chain);
    const sgd = rates.find((r) => r.currency === "SGD");
    const myr = rates.find((r) => r.currency === "MYR");
    expect(sgd?.rate).toBeCloseTo(2_000_000 / 130, 6);
    expect(myr?.rate).toBeCloseTo((100 * (2_000_000 / 130)) / 350, 6);
  });

  it("treats LAK as rate 1 on the from side and never adds a LAK entry on the to side", () => {
    const rates = computeEffectiveRates(
      [rate("USD", 20_000)],
      [exch("LAK", 620_000, "THB", 1_000), exch("USD", 10, "LAK", 200_000)],
    );
    expect(rates.find((r) => r.currency === "THB")?.rate).toBeCloseTo(620, 6);
    expect(rates.find((r) => r.currency === "LAK")).toBeUndefined();
  });

  it("skips exchanges whose from-currency has no usable rate, and non-positive amounts", () => {
    const rates = computeEffectiveRates(
      [],
      [
        exch("USD", 100, "THB", 3_500), // no USD rate → skipped
        exch("LAK", 0, "VND", 1_000), // given ≤ 0 → skipped
        exch("LAK", 1_000, "VND", 0), // received ≤ 0 → skipped
      ],
    );
    expect(rates).toEqual([]);
  });
});

describe("computeCashBalances", () => {
  const trip = {
    cashAmounts: [{ currency: "USD", amount: 1_000 }],
    exchangeRates: [rate("USD", 20_000)],
  };

  it("returns [] when there is no cash configured and no exchanges", () => {
    expect(
      computeCashBalances({ cashAmounts: [] }, [], [
        { paymentMethod: "CASH", currency: "USD", amountPaid: 50 },
      ]),
    ).toEqual([]);
  });

  it("computes brought − given + received − cash spend, sorted by currency", () => {
    const balances = computeCashBalances(
      trip,
      [exch("USD", 100, "THB", 3_500)],
      [{ paymentMethod: "CASH", currency: "THB", amountPaid: 350 }],
    );
    expect(balances).toEqual([
      { currency: "THB", amount: 3_150 },
      { currency: "USD", amount: 900 },
    ]);
  });

  it("ignores credit-card spend and defaults missing paymentMethod/currency to CASH/LAK", () => {
    const balances = computeCashBalances(
      { cashAmounts: [{ currency: "LAK", amount: 500_000 }] },
      [],
      [
        { paymentMethod: "CREDIT_CARD", currency: "LAK", amountPaid: 999_999 },
        { paymentMethod: null, currency: null, amountPaid: 100_000 },
      ],
    );
    expect(balances).toEqual([{ currency: "LAK", amount: 400_000 }]);
  });

  it("shows legacy totalCash as one base-currency bucket via the configured base rate", () => {
    const balances = computeCashBalances(
      {
        cashAmounts: null,
        totalCash: 20_000_000,
        baseCurrency: "USD",
        exchangeRates: [rate("USD", 20_000)],
      },
      [],
      [],
    );
    expect(balances).toEqual([{ currency: "USD", amount: 1_000 }]);
  });

  it("falls back to a LAK bucket when the legacy base rate is unusable", () => {
    const balances = computeCashBalances(
      { cashAmounts: [], totalCash: 5_000_000, baseCurrency: "USD", exchangeRates: [] },
      [],
      [],
    );
    expect(balances).toEqual([{ currency: "LAK", amount: 5_000_000 }]);
  });
});

describe("toFiniteAmount", () => {
  it("coerces numeric strings and degrades null/NaN/Infinity to 0", () => {
    expect(toFiniteAmount("12.5")).toBe(12.5);
    expect(toFiniteAmount(null)).toBe(0);
    expect(toFiniteAmount("abc")).toBe(0);
    expect(toFiniteAmount(Infinity)).toBe(0);
  });
});
