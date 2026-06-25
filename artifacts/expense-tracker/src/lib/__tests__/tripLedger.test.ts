import { describe, it, expect } from "vitest";
import { buildTripLedger, type ExchangeLogLike } from "../tripLedger";
import type { TimelineDay } from "@workspace/api-client-react";

function makeTimeline(
  expenses: { date: string; currency: string; amountPaid: number; description?: string }[],
): TimelineDay[] {
  return [
    {
      dayNumber: 1,
      date: expenses[0]?.date ?? "2026-06-24",
      totalLak: 0,
      dailyBudget: 0,
      expenses: expenses.map((e, i) => ({
        id: i + 1,
        tripId: 1,
        expenseDate: e.date,
        dayNumber: 1,
        description: e.description ?? "",
        amountPaid: e.amountPaid,
        currency: e.currency,
        exchangeRate: 1,
        amountLak: 0,
        isNoBill: false,
        attachments: [],
        createdAt: `${e.date}T00:00:00.000Z`,
      })),
    },
  ];
}

describe("buildTripLedger", () => {
  it("tracks reserve exchanged out, original remaining and exchanged remaining", () => {
    const exchangeLogs: ExchangeLogLike[] = [
      {
        exchangeDate: "2026-06-24",
        fromCurrency: "USD",
        fromAmount: 5000,
        toCurrency: "VND",
        toAmount: 120_000_000,
        notes: null,
      },
    ];

    const ledger = buildTripLedger({
      advanceByCurrency: [{ currency: "USD", amount: 10000 }],
      exchangeLogs,
      // spend 60,000,000 VND of the exchanged currency
      timeline: makeTimeline([{ date: "2026-06-25", currency: "VND", amountPaid: 60_000_000 }]),
      tripStartDate: "2026-06-24",
    });

    // One exchange pair, aggregated
    expect(ledger.exchanges).toEqual([
      { fromCurrency: "USD", toCurrency: "VND", fromAmount: 5000, toAmount: 120_000_000 },
    ]);

    // USD: 10000 advance - 5000 exchanged out = 5000 remaining
    expect(ledger.balances.USD).toBe(5000);
    // VND: 120,000,000 received - 60,000,000 spent = 60,000,000 remaining
    expect(ledger.balances.VND).toBe(60_000_000);
  });

  it("aggregates multiple exchanges of the same currency pair", () => {
    const ledger = buildTripLedger({
      advanceByCurrency: [{ currency: "USD", amount: 8000 }],
      exchangeLogs: [
        { exchangeDate: "2026-06-24", fromCurrency: "USD", fromAmount: 2000, toCurrency: "THB", toAmount: 70_000, notes: null },
        { exchangeDate: "2026-06-25", fromCurrency: "USD", fromAmount: 1000, toCurrency: "THB", toAmount: 35_000, notes: null },
      ],
      timeline: undefined,
      tripStartDate: "2026-06-24",
    });

    expect(ledger.exchanges).toHaveLength(1);
    expect(ledger.exchanges[0]).toEqual({
      fromCurrency: "USD",
      toCurrency: "THB",
      fromAmount: 3000,
      toAmount: 105_000,
    });
    expect(ledger.balances.USD).toBe(5000);
    expect(ledger.balances.THB).toBe(105_000);
  });

  it("nets a reverse (IN-direction) exchange back into the reserve", () => {
    const ledger = buildTripLedger({
      advanceByCurrency: [{ currency: "USD", amount: 10000 }],
      exchangeLogs: [
        // Exchange 5000 USD reserve into 120M VND
        { exchangeDate: "2026-06-24", direction: "OUT", fromCurrency: "USD", fromAmount: 5000, toCurrency: "VND", toAmount: 120_000_000, notes: null },
        // Later convert 30M leftover VND back into 1200 USD
        { exchangeDate: "2026-06-28", direction: "IN", fromCurrency: "VND", fromAmount: 30_000_000, toCurrency: "USD", toAmount: 1200, notes: null },
      ],
      timeline: undefined,
      tripStartDate: "2026-06-24",
    });

    // Canonical reserve→foreign pair, with the reverse exchange netted out.
    expect(ledger.exchanges).toEqual([
      {
        fromCurrency: "USD",
        toCurrency: "VND",
        // 5000 out − 1200 back = 3800 net reserve exchanged
        fromAmount: 3800,
        // 120M received − 30M returned = 90M net foreign held
        toAmount: 90_000_000,
      },
    ]);

    // Balances reflect every leg: USD 10000 − 5000 + 1200 = 6200; VND 90M left.
    expect(ledger.balances.USD).toBe(6200);
    expect(ledger.balances.VND).toBe(90_000_000);
  });

  it("drops a pair fully exchanged back (nets to zero)", () => {
    const ledger = buildTripLedger({
      advanceByCurrency: [{ currency: "USD", amount: 10000 }],
      exchangeLogs: [
        { exchangeDate: "2026-06-24", direction: "OUT", fromCurrency: "USD", fromAmount: 2000, toCurrency: "THB", toAmount: 70_000, notes: null },
        { exchangeDate: "2026-06-26", direction: "IN", fromCurrency: "THB", fromAmount: 70_000, toCurrency: "USD", toAmount: 2000, notes: null },
      ],
      timeline: undefined,
      tripStartDate: "2026-06-24",
    });
    expect(ledger.exchanges).toEqual([]);
    expect(ledger.balances.USD).toBe(10000);
    expect(ledger.balances.THB ?? 0).toBe(0);
  });

  it("returns no exchange pairs when there are no exchange logs", () => {
    const ledger = buildTripLedger({
      advanceByCurrency: [{ currency: "LAK", amount: 1_000_000 }],
      exchangeLogs: [],
      timeline: undefined,
      tripStartDate: "2026-06-24",
    });
    expect(ledger.exchanges).toEqual([]);
  });
});
