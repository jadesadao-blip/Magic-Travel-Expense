import { describe, it, expect } from "vitest";
import { buildCurrencyRates } from "../exchangeRates";

describe("buildCurrencyRates — weighted average rate", () => {
  it("uses the volume-weighted average across all logs for a derived currency", () => {
    // USD has a configured LAK rate; CNY is derived purely from exchange logs.
    // Day 1: $100 -> 710 CNY, Day 2: $80 -> 584 CNY
    // weightedRate (CNY per USD) = (710 + 584) / (100 + 80) = 7.18888...
    const rates = buildCurrencyRates(
      [{ currency: "USD", rate: 21000 }],
      [
        { fromCurrency: "USD", toCurrency: "CNY", fromAmount: 100, toAmount: 710 },
        { fromCurrency: "USD", toCurrency: "CNY", fromAmount: 80, toAmount: 584 },
      ],
    );

    const usdLak = rates.get("USD") as number;
    const cnyLak = rates.get("CNY") as number;
    // CNY-per-USD implied by the LAK rates must equal the weighted average.
    expect(usdLak / cnyLak).toBeCloseTo(1294 / 180, 6);
  });

  it("does not match the first-log-only rate when logs differ", () => {
    const rates = buildCurrencyRates(
      [{ currency: "USD", rate: 21000 }],
      [
        { fromCurrency: "USD", toCurrency: "CNY", fromAmount: 100, toAmount: 700 },
        { fromCurrency: "USD", toCurrency: "CNY", fromAmount: 100, toAmount: 720 },
      ],
    );
    const cnyPerUsd = (rates.get("USD") as number) / (rates.get("CNY") as number);
    // Weighted = 1420/200 = 7.1, not the first log's 7.0.
    expect(cnyPerUsd).toBeCloseTo(7.1, 6);
    expect(cnyPerUsd).not.toBeCloseTo(7.0, 3);
  });

  it("never overwrites an authoritative configured LAK rate", () => {
    // Both USD and CNY are configured. A log between them must not change either.
    const rates = buildCurrencyRates(
      [
        { currency: "USD", rate: 21000 },
        { currency: "CNY", rate: 3000 },
      ],
      [{ fromCurrency: "USD", toCurrency: "CNY", fromAmount: 100, toAmount: 710 }],
    );
    expect(rates.get("USD")).toBe(21000);
    expect(rates.get("CNY")).toBe(3000);
  });

  it("keeps LAK pinned at 1", () => {
    const rates = buildCurrencyRates(
      [{ currency: "USD", rate: 21000 }],
      [{ fromCurrency: "USD", toCurrency: "LAK", fromAmount: 100, toAmount: 2100000 }],
    );
    expect(rates.get("LAK")).toBe(1);
  });
});
