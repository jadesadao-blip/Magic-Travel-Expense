/**
 * Tests that TripLedgerCard renders expense/advance date strings correctly
 * when the process timezone is behind UTC (America/New_York, UTC-5).
 *
 * Why this matters:
 *   `new Date("2026-01-15")` treats a date-only string as UTC midnight.
 *   In America/New_York (UTC-5) that resolves to 2026-01-14 19:00 local time,
 *   so `format(date, "dd/MM")` would render "14/01" — one day early.
 *   `parseLocalDate("2026-01-15")` appends "T00:00:00" before parsing, forcing
 *   local midnight, so the rendered date is correctly "15/01".
 *
 * The test suite is run with TZ=America/New_York (see package.json "test"
 * script), so the date-shift scenario is always active.
 *
 * The test WILL FAIL if parseLocalDate is replaced with plain `new Date()`.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { format } from "date-fns";

// ---------------------------------------------------------------------------
// Module mocks — registered before component import so vi.mock() hoisting
// places them at the top of the module graph.
// ---------------------------------------------------------------------------

vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return {
    ...actual,
    Wallet: () => <span data-testid="icon-wallet" />,
    ArrowDownLeft: () => <span />,
    ArrowUpRight: () => <span />,
  };
});

vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useListExchangeLogs: () => ({ data: { logs: [] }, isLoading: false }),
    getListExchangeLogsQueryKey: () => ["exchange-logs"],
  };
});

import TripLedgerCard from "../TripLedgerCard";
import type { TimelineDay } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTimeline(expenseDate: string): TimelineDay[] {
  return [
    {
      dayNumber: 1,
      date: expenseDate,
      totalLak: 100_000,
      dailyBudget: 500_000,
      expenses: [
        {
          id: 1,
          tripId: 10,
          expenseDate,
          dayNumber: 1,
          description: "Hotel",
          amountPaid: 100_000,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: 100_000,
          isNoBill: false,
          attachments: [],
          createdAt: "2026-01-15T00:00:00.000Z",
        },
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripLedgerCard — expense date rendering", () => {
  it("renders a YYYY-MM-DD expense date as the correct dd/MM date in a negative-offset timezone", () => {
    const expenseDate = "2026-01-15";

    render(
      <TripLedgerCard
        tripId={10}
        advanceByCurrency={[{ currency: "LAK", amount: 500_000 }]}
        timeline={makeTimeline(expenseDate)}
        tripStartDate={expenseDate}
      />,
    );

    // Under TZ=America/New_York (UTC-5):
    //   naive new Date("2026-01-15") = UTC midnight = Jan 14 19:00 local
    //   → format() would produce "14/01" — WRONG
    //   parseLocalDate("2026-01-15") = local midnight Jan 15
    //   → format() produces "15/01" — CORRECT
    expect(screen.getAllByText("15/01").length).toBeGreaterThan(0);
    expect(screen.queryByText("14/01")).not.toBeInTheDocument();
  });

  it("renders a date at a month boundary (Mar 1) without shifting to Feb 28", () => {
    const expenseDate = "2026-03-01";

    render(
      <TripLedgerCard
        tripId={11}
        advanceByCurrency={[{ currency: "LAK", amount: 200_000 }]}
        timeline={makeTimeline(expenseDate)}
        tripStartDate={expenseDate}
      />,
    );

    expect(screen.getAllByText("01/03").length).toBeGreaterThan(0);
    expect(screen.queryByText("28/02")).not.toBeInTheDocument();
  });

  it("would render the wrong date if parseLocalDate were replaced with new Date()", () => {
    const expenseDate = "2026-01-15";

    const wrongDate = new Date(expenseDate);
    const wrongRendered = format(wrongDate, "dd/MM");

    expect(wrongRendered).toBe("14/01");
  });
});
