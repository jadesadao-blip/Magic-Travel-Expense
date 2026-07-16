/**
 * Unit tests for buildCurrencySummary — the shared per-currency summary-block
 * builder in reportModel consumed by BOTH reportPdf (Section 1) and
 * reportExcel (plan-sheet summary). Because both exports render exclusively
 * from this helper's output, testing it directly locks the two exports
 * together: any rule change (which currencies to show, kip equivalents,
 * kip-only layout) happens in one place and applies to both.
 */

import { describe, it, expect } from "vitest";
import { buildCurrencySummary, type TripReportModel, type PlanTable } from "../lib/reportModel";

const USD_RATE = 16_500;
const THB_RATE = 480;

function makeModel(totals: { budgetLak: number; actualLak: number }, fcy = "THB"): TripReportModel {
  const rateOf = (c: string): number => (c === "USD" ? USD_RATE : c === "THB" ? THB_RATE : 1);
  return {
    fcy,
    totals: { ...totals, remainingLak: totals.budgetLak - totals.actualLak },
    convert: {
      rateOf,
      toLak: (amount: number, c: string) => amount * rateOf(c),
      fromLak: (amountLak: number, c: string) => amountLak / rateOf(c),
    },
  } as unknown as TripReportModel;
}

function planTable(totals: number[]): PlanTable {
  return { sections: [], totals };
}

describe("buildCurrencySummary", () => {
  it("kip-only trip: single LAK block from model totals, no kip equivalents", () => {
    const s = buildCurrencySummary(
      makeModel({ budgetLak: 5_000_000, actualLak: 3_000_000 }),
      planTable([5_000_000, 0, 0, 3_000_000, 0, 0, 2_000_000, 0, 0]),
    );
    expect(s.kipOnly).toBe(true);
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0]).toEqual({
      cur: "LAK",
      isLak: true,
      budget: 5_000_000,
      spent: 3_000_000,
      remaining: 2_000_000,
      kipEquivalent: null,
    });
  });

  it("multi-currency trip: LAK, FCY and USD blocks with kip equivalents on non-LAK", () => {
    const s = buildCurrencySummary(
      makeModel({ budgetLak: 0, actualLak: 0 }),
      planTable([1_000_000, 2_000, 300, 400_000, 1_500, 100, 600_000, 500, 200]),
    );
    expect(s.kipOnly).toBe(false);
    expect(s.blocks.map((b) => b.cur)).toEqual(["LAK", "THB", "USD"]);

    const [lak, thb, usd] = s.blocks;
    expect(lak.kipEquivalent).toBeNull();
    expect(lak).toMatchObject({ budget: 1_000_000, spent: 400_000, remaining: 600_000 });

    expect(thb).toMatchObject({ isLak: false, budget: 2_000, spent: 1_500, remaining: 500 });
    expect(thb.kipEquivalent).toEqual({
      budget: 2_000 * THB_RATE,
      spent: 1_500 * THB_RATE,
      remaining: 500 * THB_RATE,
    });

    expect(usd.kipEquivalent).toEqual({
      budget: 300 * USD_RATE,
      spent: 100 * USD_RATE,
      remaining: 200 * USD_RATE,
    });
  });

  it("skips all-zero currency slots and the FCY block when fcy is LAK/USD", () => {
    // fcy = "USD": FCY column can never appear as its own label
    const s = buildCurrencySummary(
      makeModel({ budgetLak: 0, actualLak: 0 }, "USD"),
      planTable([0, 999, 0, 0, 999, 0, 0, 999, 0]),
    );
    // FCY slots carry values but fcy label is suppressed → kip-only fallback
    expect(s.kipOnly).toBe(true);
    expect(s.blocks.map((b) => b.cur)).toEqual(["LAK"]);

    const s2 = buildCurrencySummary(
      makeModel({ budgetLak: 0, actualLak: 0 }),
      planTable([0, 0, 0, 0, 0, 50, 0, 0, -50]),
    );
    expect(s2.kipOnly).toBe(false);
    expect(s2.blocks.map((b) => b.cur)).toEqual(["USD"]);
  });
});
