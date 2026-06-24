/**
 * Component tests verifying that the budget progress bar was removed from
 * BalanceSummaryCard / ExchangeLogCard.
 *
 * The trip-wide budget bar (ງົບປະມານທັງໝົດ) used to render inside
 * ExchangeLogCard. It was removed because it duplicated a section already
 * shown elsewhere on the trip detail page. These tests confirm the elements
 * are absent regardless of budget/spend figures.
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TripSummary as TripSummaryData } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before the component is imported.
// ---------------------------------------------------------------------------

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useGetTripSummary: vi.fn(),
    useGetSettlementPreview: vi.fn(),
    useGetTrip: () => ({ data: undefined, isFetching: false, queryKey: [] }),
    useListExchangeLogs: vi.fn(),
    useRequestUploadUrl: vi.fn(),
    getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
    getGetSettlementPreviewQueryKey: (id: number) => ["settlementPreview", id],
    getListExchangeLogsQueryKey: (id: number) => ["exchangeLogs", id],
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (url: string) => `/api/storage${url}`,
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await import("@tanstack/react-query");
  return {
    ...actual,
    useQueryClient: () => ({
      invalidateQueries: vi.fn(),
    }),
  };
});

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import ExchangeLogCard from "../ExchangeLogCard";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const {
  useGetTripSummary,
  useGetSettlementPreview,
  useListExchangeLogs,
  useRequestUploadUrl,
} = await import("@workspace/api-client-react");

const TRIP_ID = 77;

/** Build a minimal TripSummary with controlled budget/spent figures. */
function makeSummary(totalBudget: number, totalSpent: number): TripSummaryData {
  return {
    tripId: TRIP_ID,
    tripName: "Budget Test Trip",
    ownerName: "Charlie",
    baseCurrency: "LAK",
    totalBudget,
    totalSpent,
    balance: totalBudget - totalSpent,
    balanceType: "REFUND",
    categories: [],
    days: [],
    settlement: null,
  };
}

/** Wire up all hooks for a non-cleared trip with no advance/preview settlement. */
function setupBudgetOnly(totalBudget: number, totalSpent: number) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: makeSummary(totalBudget, totalSpent),
    isLoading: false,
  } as ReturnType<typeof useGetTripSummary>);

  vi.mocked(useGetSettlementPreview).mockReturnValue({
    data: undefined,
    isLoading: false,
  } as ReturnType<typeof useGetSettlementPreview>);

  vi.mocked(useListExchangeLogs).mockReturnValue({
    data: { logs: [], summary: [] },
    isLoading: false,
  } as ReturnType<typeof useListExchangeLogs>);

  vi.mocked(useRequestUploadUrl).mockReturnValue({
    mutateAsync: vi.fn(),
    isPending: false,
  } as unknown as ReturnType<typeof useRequestUploadUrl>);
}

function renderBudget(totalBudget: number, totalSpent: number) {
  setupBudgetOnly(totalBudget, totalSpent);
  render(
    <ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="APPROVED" />,
  );
}

// ---------------------------------------------------------------------------
// Tests — budget bar elements must not appear (removed from ExchangeLogCard)
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — budget bar removed (under budget)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render trip-budget-remaining when under budget", () => {
    renderBudget(10_000_000, 6_000_000);

    expect(screen.queryByTestId("trip-budget-remaining")).not.toBeInTheDocument();
  });

  it("does not render trip-budget-summary block when under budget", () => {
    renderBudget(10_000_000, 6_000_000);

    expect(screen.queryByTestId("trip-budget-summary")).not.toBeInTheDocument();
  });

  it("does not render trip-budget-remaining for a different under-budget amount", () => {
    renderBudget(5_000_000, 3_000_000);

    expect(screen.queryByTestId("trip-budget-remaining")).not.toBeInTheDocument();
  });
});

describe("BalanceSummaryCard — budget bar removed (over budget)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render trip-budget-remaining when over budget", () => {
    renderBudget(5_000_000, 7_500_000);

    expect(screen.queryByTestId("trip-budget-remaining")).not.toBeInTheDocument();
  });

  it("does not render trip-budget-summary block when over budget", () => {
    renderBudget(5_000_000, 7_500_000);

    expect(screen.queryByTestId("trip-budget-summary")).not.toBeInTheDocument();
  });

  it("does not render trip-budget-remaining for a different over-budget amount", () => {
    renderBudget(4_000_000, 6_000_000);

    expect(screen.queryByTestId("trip-budget-remaining")).not.toBeInTheDocument();
  });
});

describe("BalanceSummaryCard — budget bar removed (no budget)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render trip-budget-remaining when totalBudget is 0", () => {
    renderBudget(0, 3_000_000);

    expect(screen.queryByTestId("trip-budget-remaining")).not.toBeInTheDocument();
    expect(screen.queryByTestId("trip-budget-summary")).not.toBeInTheDocument();
  });
});
