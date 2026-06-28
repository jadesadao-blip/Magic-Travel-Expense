/**
 * Component tests for expense date rendering in the TripSummary page.
 *
 * What is covered:
 *  expenseDate rendering with date-only YYYY-MM-DD strings
 *  (via noBillSummary.expenses which calls parseLocalDate(exp.expenseDate)):
 *   - An expense with expenseDate "YYYY-MM-DD" renders the correct local
 *     calendar date formatted as "dd/MM/yyyy".
 *   - Under TZ=America/New_York (UTC-5/UTC-4 EDT), a naive new Date("YYYY-MM-DD")
 *     shifts the date one day backward; parseLocalDate() must prevent this.
 *   - The rendered date matches the digits in the YYYY-MM-DD string exactly.
 *   - A date at a year boundary (2025-12-31) does not shift to 2025-12-30.
 *   - Multiple expenses each render their own correct date.
 *   - A full ISO expenseDate string also renders correctly (baseline).
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 *
 * The test environment runs under TZ=America/New_York, which is set in the
 * "test" script in package.json. This is the timezone that triggers the
 * UTC-midnight off-by-one bug for date-only strings, making these tests a
 * live regression guard for the parseLocalDate() fix.
 *
 * Rendering path under test:
 *   summary.tsx → summary.noBillSummary.expenses.map(exp =>
 *     format(parseLocalDate(exp.expenseDate), "dd/MM/yyyy"))
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TripSummary as TripSummaryData } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before the component is imported.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "5" }],
  useLocation: () => ["/trips/5/summary", vi.fn()],
}));

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useGetTripSummary: vi.fn(),
    useGetTrip: () => ({ data: undefined, isLoading: false }),
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
    useTransitionTripStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
    getGetTripSummaryQueryKey: () => ["tripSummary"],
    getGetTripQueryKey: () => ["trip"],
    getGetCurrentUserQueryKey: () => ["currentUser"],
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/PrintableReport", () => ({
  default: () => null,
}));

vi.mock("@/components/PerDiemSection", () => ({
  default: () => null,
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (url: string) => `/api/storage${url}`,
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import TripSummary from "../summary";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const { useGetTripSummary } = await import("@workspace/api-client-react");

function makeNoBillExpense(id: number, expenseDate: string, description: string) {
  return {
    id,
    description,
    amountLak: 100_000,
    amountPaid: 100_000,
    currency: "LAK",
    expenseDate,
    remark: null,
    recordedBy: null,
  };
}

function makeSummary(overrides: Partial<TripSummaryData> = {}): TripSummaryData {
  return {
    tripId: 5,
    tripName: "Expense Date Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 5_000_000,
    totalSpent: 100_000,
    balance: 4_900_000,
    balanceType: "REFUND",
    totalAdvanceLak: 0,
    remainingAdvanceLak: 0,
    categories: [],
    days: [],
    ...overrides,
  };
}

function mockSummary(overrides: Partial<TripSummaryData> = {}) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: makeSummary(overrides),
    isLoading: false,
  } as ReturnType<typeof useGetTripSummary>);
}

// ---------------------------------------------------------------------------
// Tests — expenseDate date-only string rendering
//
// The rendering path is: noBillSummary.expenses renders each expense's
// expenseDate via format(parseLocalDate(exp.expenseDate), "dd/MM/yyyy").
// ---------------------------------------------------------------------------

describe("TripSummary — expenseDate rendered via parseLocalDate (date-only string)", () => {
  it("renders the correct local calendar date for a date-only expenseDate string", () => {
    // Under TZ=America/New_York (UTC-5 in January, UTC-4 in March):
    //   naive new Date("2026-03-15") = UTC midnight = Mar 14 local
    //   → format() would produce "14/03/2026" — WRONG
    //   parseLocalDate("2026-03-15") = local midnight Mar 15
    //   → format() produces "15/03/2026" — CORRECT
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 100_000,
        isOverLimit: false,
        expenses: [makeNoBillExpense(1, "2026-03-15", "Hotel stay")],
      },
    });

    render(<TripSummary />);

    expect(screen.getByText(/15\/03\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/14\/03\/2026/)).not.toBeInTheDocument();
  });

  it("renders the correct date for an expense at a year boundary (2025-12-31)", () => {
    // naive new Date("2025-12-31") under UTC-5 → Dec 30 → "30/12/2025"
    // parseLocalDate("2025-12-31") → Dec 31 → "31/12/2025" — CORRECT
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 50_000,
        isOverLimit: false,
        expenses: [makeNoBillExpense(2, "2025-12-31", "New Year's Eve dinner")],
      },
    });

    render(<TripSummary />);

    expect(screen.getByText(/31\/12\/2025/)).toBeInTheDocument();
    expect(screen.queryByText(/30\/12\/2025/)).not.toBeInTheDocument();
  });

  it("renders each expense's date correctly when multiple no-bill expenses have date-only strings", () => {
    mockSummary({
      noBillSummary: {
        count: 2,
        totalAmountLak: 200_000,
        isOverLimit: false,
        expenses: [
          makeNoBillExpense(3, "2026-06-01", "Breakfast"),
          makeNoBillExpense(4, "2026-07-20", "Taxi"),
        ],
      },
    });

    render(<TripSummary />);

    expect(screen.getByText(/01\/06\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/20\/07\/2026/)).toBeInTheDocument();
  });

  it("does not shift a September date backward under America/New_York EDT (UTC-4)", () => {
    // naive new Date("2026-09-22") under UTC-4 → Sep 21 → "21/09/2026"
    // parseLocalDate("2026-09-22") → Sep 22 → "22/09/2026" — CORRECT
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 75_000,
        isOverLimit: false,
        expenses: [makeNoBillExpense(5, "2026-09-22", "Conference registration")],
      },
    });

    render(<TripSummary />);

    expect(screen.getByText(/22\/09\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/21\/09\/2026/)).not.toBeInTheDocument();
  });

  it("renders a full ISO expenseDate correctly (baseline — ISO strings must not regress)", () => {
    // A full ISO string with T already works with naive new Date(); confirm
    // parseLocalDate leaves it unchanged and format() renders the correct date.
    // Use January so UTC midnight = Dec 31 previous year in UTC-5, but
    // the ISO string already carries the UTC offset, so it's unambiguous.
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 150_000,
        isOverLimit: false,
        expenses: [makeNoBillExpense(6, "2026-04-10T07:00:00.000Z", "Flight ticket")],
      },
    });

    render(<TripSummary />);

    // 2026-04-10T07:00:00Z = Apr 10 03:00 EDT (UTC-4) → renders as "10/04/2026"
    expect(screen.getByText(/10\/04\/2026/)).toBeInTheDocument();
  });
});
