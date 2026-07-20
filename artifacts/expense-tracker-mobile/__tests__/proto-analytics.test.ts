/**
 * Arithmetic guarantees for the prototype dashboard.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The brief for the dashboard was that the cards must be *correct*. A summary
 * that disagrees with the list beneath it — or a pie whose slices do not add up
 * to the headline — discredits every other number on the screen, and neither
 * failure is visible by looking: both render perfectly happily.
 *
 * So the invariants are asserted rather than eyeballed.
 */

import { buildDashboard, countryOf, isDomestic } from "@/components/proto/analytics";
import { TRIPS } from "@/components/proto/mockData";

const d = buildDashboard(TRIPS);

/** Money is summed as floats via category shares; allow a rounding cent. */
const CLOSE = 1;

describe("dashboard totals", () => {
  it("headline spend equals the sum of every trip", () => {
    const expected = TRIPS.reduce((sum, t) => sum + t.spentLak, 0);
    expect(d.spent.amountLak).toBe(expected);
    expect(d.spent.count).toBe(TRIPS.length);
  });

  it("status buckets partition every trip exactly once", () => {
    const counted =
      d.needsAction.count + d.awaitingApproval.count + d.awaitingPayment.count + d.settled.count;
    expect(counted).toBe(TRIPS.length);
  });

  it("status bucket amounts sum to the headline", () => {
    const total =
      d.needsAction.amountLak +
      d.awaitingApproval.amountLak +
      d.awaitingPayment.amountLak +
      d.settled.amountLak;
    expect(Math.abs(total - d.spent.amountLak)).toBeLessThanOrEqual(CLOSE);
  });
});

describe("chart series", () => {
  it("monthly series sums to the headline", () => {
    const total = d.monthly.reduce((a, b) => a + b, 0);
    expect(Math.abs(total - d.spent.amountLak)).toBeLessThanOrEqual(CLOSE);
    expect(d.monthly).toHaveLength(12);
  });

  it("category slices sum to the headline", () => {
    // The failure this catches: unitemised trips silently dropping out, which
    // would render a pie covering only part of the money.
    const total = d.byCategory.reduce((a, c) => a + c.amountLak, 0);
    expect(Math.abs(total - d.spent.amountLak)).toBeLessThanOrEqual(CLOSE);
  });

  it("no single category swamps the chart", () => {
    // Regression: every unitemised trip used to collapse into one "other"
    // bucket worth 95% of spend, which was arithmetically right and useless.
    expect(d.byCategory[0].share).toBeLessThan(0.7);
  });

  it("category shares sum to 1", () => {
    const total = d.byCategory.reduce((a, c) => a + c.share, 0);
    expect(total).toBeCloseTo(1, 5);
  });

  it("country totals sum to the headline", () => {
    const total = d.byCountry.reduce((a, c) => a + c.amountLak, 0);
    expect(Math.abs(total - d.spent.amountLak)).toBeLessThanOrEqual(CLOSE);
  });
});

describe("domestic vs overseas split", () => {
  it("covers every trip with no double counting", () => {
    expect(d.domestic.count + d.overseas.count).toBe(TRIPS.length);
    const total = d.domestic.amountLak + d.overseas.amountLak;
    expect(Math.abs(total - d.spent.amountLak)).toBeLessThanOrEqual(CLOSE);
  });

  it("classifies Lao destinations as domestic and others as overseas", () => {
    for (const trip of TRIPS) {
      expect(isDomestic(trip)).toBe(countryOf(trip) === "ລາວ");
    }
  });
});

describe("over-budget detection", () => {
  it("counts only trips whose spend exceeds their budget", () => {
    const expected = TRIPS.filter((t) => t.spentLak > t.budgetLak);
    expect(d.overBudget.count).toBe(expected.length);
    const overage = expected.reduce((sum, t) => sum + (t.spentLak - t.budgetLak), 0);
    expect(d.overBudget.amountLak).toBe(overage);
  });
});
