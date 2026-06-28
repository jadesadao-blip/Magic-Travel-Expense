/**
 * Component tests for the no-bill summary section on the TripSummary page.
 *
 * What is covered:
 *  Section visibility:
 *   - "ຄ່າໃຊ້ຈ່າຍບໍ່ມີໃບບິນ" section heading appears when noBillSummary.count > 0
 *   - Section is hidden when noBillSummary.count === 0
 *   - Section is hidden when noBillSummary is absent (undefined)
 *
 *  Over-limit badge:
 *   - "ເກີນວົງເງິນ" badge appears when isOverLimit is true
 *   - Badge is absent when isOverLimit is false
 *
 *  Individual expense rows:
 *   - Expense description rows are rendered when expenses are present
 *   - Rows are absent when the expenses array is empty
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TripSummary as TripSummaryData } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before the component is imported.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "10" }],
  useLocation: () => ["/trips/10/summary", vi.fn()],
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

const NO_BILL_EXPENSES = [
  {
    id: 1,
    description: "Taxi ride",
    amountLak: 150_000,
    amountPaid: 150_000,
    currency: "LAK",
    expenseDate: "2024-01-15T00:00:00Z",
    remark: null,
    recordedBy: "Alice",
  },
  {
    id: 2,
    description: "Snacks",
    amountLak: 50_000,
    amountPaid: 50_000,
    currency: "LAK",
    expenseDate: "2024-01-16T00:00:00Z",
    remark: "team snacks",
    recordedBy: null,
  },
];

function makeSummary(overrides: Partial<TripSummaryData> = {}): TripSummaryData {
  return {
    tripId: 10,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 5_000_000,
    totalSpent: 3_000_000,
    balance: 2_000_000,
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
// Tests — section visibility
// ---------------------------------------------------------------------------

describe("TripSummary — no-bill section visibility", () => {
  it("renders the section heading when noBillSummary.count > 0", () => {
    mockSummary({
      noBillSummary: {
        count: 2,
        totalAmountLak: 200_000,
        isOverLimit: false,
        expenses: NO_BILL_EXPENSES,
      },
    });

    render(<TripSummary />);

    expect(screen.getByText("ຄ່າໃຊ້ຈ່າຍບໍ່ມີໃບບິນ")).toBeInTheDocument();
  });

  it("does not render the section heading when noBillSummary.count === 0", () => {
    mockSummary({
      noBillSummary: {
        count: 0,
        totalAmountLak: 0,
        isOverLimit: false,
        expenses: [],
      },
    });

    render(<TripSummary />);

    expect(screen.queryByText("ຄ່າໃຊ້ຈ່າຍບໍ່ມີໃບບິນ")).not.toBeInTheDocument();
  });

  it("does not render the section heading when noBillSummary is absent", () => {
    mockSummary({ noBillSummary: undefined });

    render(<TripSummary />);

    expect(screen.queryByText("ຄ່າໃຊ້ຈ່າຍບໍ່ມີໃບບິນ")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests — over-limit badge
// ---------------------------------------------------------------------------

describe("TripSummary — no-bill over-limit badge", () => {
  it("renders the ເກີນວົງເງິນ badge when isOverLimit is true", () => {
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 600_000,
        limitLak: 500_000,
        isOverLimit: true,
        expenses: NO_BILL_EXPENSES,
      },
    });

    render(<TripSummary />);

    expect(screen.getByText("ເກີນວົງເງິນ")).toBeInTheDocument();
  });

  it("does not render the ເກີນວົງເງິນ badge when isOverLimit is false", () => {
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 200_000,
        limitLak: 500_000,
        isOverLimit: false,
        expenses: NO_BILL_EXPENSES,
      },
    });

    render(<TripSummary />);

    expect(screen.queryByText("ເກີນວົງເງິນ")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests — individual expense rows
// ---------------------------------------------------------------------------

describe("TripSummary — no-bill individual expense rows", () => {
  it("renders individual expense description rows when expenses are present", () => {
    mockSummary({
      noBillSummary: {
        count: 2,
        totalAmountLak: 200_000,
        isOverLimit: false,
        expenses: NO_BILL_EXPENSES,
      },
    });

    render(<TripSummary />);

    expect(screen.getByText("Taxi ride")).toBeInTheDocument();
    expect(screen.getByText("Snacks")).toBeInTheDocument();
  });

  it("does not render expense rows when the expenses array is empty", () => {
    mockSummary({
      noBillSummary: {
        count: 1,
        totalAmountLak: 100_000,
        isOverLimit: false,
        expenses: [],
      },
    });

    render(<TripSummary />);

    expect(screen.queryByText("Taxi ride")).not.toBeInTheDocument();
    expect(screen.queryByText("Snacks")).not.toBeInTheDocument();
  });
});
