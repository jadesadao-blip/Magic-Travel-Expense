import { describe, it, expect } from "vitest";
import { availableCurrencies } from "../exchangeRates";

describe("availableCurrencies", () => {
  it("always includes LAK even with no exchange rates or logs", () => {
    const result = availableCurrencies("LAK", [], []);
    expect(result).toContain("LAK");
  });

  it("always includes LAK even when exchange rates list is empty and base is foreign", () => {
    const result = availableCurrencies("USD", [], []);
    expect(result).toContain("LAK");
    expect(result).not.toContain("USD");
  });

  it("excludes a currency whose configured rate is 0", () => {
    const result = availableCurrencies(
      "USD",
      [
        { currency: "USD", rate: 21000 },
        { currency: "THB", rate: 0 },
      ],
      [],
    );
    expect(result).toContain("USD");
    expect(result).not.toContain("THB");
  });

  it("excludes a currency that appears only in exchange logs with no derivable counterpart rate", () => {
    // VND appears in logs but neither side of the log has a known LAK rate,
    // so VND cannot be derived and must be excluded.
    const result = availableCurrencies(
      "USD",
      [{ currency: "USD", rate: 21000 }],
      [
        {
          fromCurrency: "VND",
          toCurrency: "CNY",
          fromAmount: 500000,
          toAmount: 150,
        },
      ],
    );
    expect(result).not.toContain("VND");
    expect(result).not.toContain("CNY");
  });

  it("includes a log-only currency when its counterpart rate IS known", () => {
    // USD rate is configured; VND appears in a USD→VND log, so LAK rate is derivable.
    const result = availableCurrencies(
      "USD",
      [{ currency: "USD", rate: 21000 }],
      [
        {
          fromCurrency: "USD",
          toCurrency: "VND",
          fromAmount: 100,
          toAmount: 2300000,
        },
      ],
    );
    expect(result).toContain("VND");
    expect(result).toContain("USD");
    expect(result).toContain("LAK");
  });

  it("includes configured currencies with a positive rate", () => {
    const result = availableCurrencies(
      "USD",
      [
        { currency: "USD", rate: 21000 },
        { currency: "THB", rate: 600 },
      ],
      [],
    );
    expect(result).toContain("USD");
    expect(result).toContain("THB");
    expect(result).toContain("LAK");
  });

  it("excludes a log currency when both sides have zero amounts (underiviable)", () => {
    const result = availableCurrencies(
      "USD",
      [{ currency: "USD", rate: 21000 }],
      [
        {
          fromCurrency: "USD",
          toCurrency: "CNY",
          fromAmount: 0,
          toAmount: 0,
        },
      ],
    );
    expect(result).not.toContain("CNY");
  });
});
