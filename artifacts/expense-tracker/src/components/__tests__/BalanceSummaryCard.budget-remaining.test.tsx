/**
 * Component tests for BalanceSummaryCard trip-level budget remaining display.
 *
 * What is covered:
 *
 *  Under-budget case (totalSpent < totalBudget):
 *   - data-testid="trip-budget-remaining" is present
 *   - Text shows "₭X ຍັງເຫຼືອ" (remaining amount in LAK)
 *   - Element does NOT carry the rose-400 class
 *
 *  Over-budget case (totalSpent > totalBudget):
 *   - data-testid="trip-budget-remaining" is present
 *   - Text shows "₭X ເກີນງົບ" (overrun amount in LAK)
 *   - Element carries the text-rose-400 class for red styling
 *
 *  Zero-budget case (totalBudget = 0):
 *   - The entire budget summary block is absent (no trip-budget-remaining)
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
    useListExchangeLogs: vi.fn(),
    useRequestUploadUrl: vi.fn(),
    useGetTrip: vi.fn().mockReturnValue({ data: undefined }),
    getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
    getGetSettlementPreviewQueryKey: (id: number) => ["settlementPreview", id],
    getListExchangeLogsQueryKey: (id: number) => ["exchangeLogs", id],
    getGetTripQueryKey: (id: number) => ["trip", id],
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
// Tests — under-budget (remaining)
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — budget remaining display (under budget)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows ₭X ຍັງເຫຼືອ when totalSpent < totalBudget", () => {
    // Budget: 10,000,000 LAK; Spent: 6,000,000 LAK; Remaining: 4,000,000 LAK
    renderBudget(10_000_000, 6_000_000);

    const el = screen.getByTestId("trip-budget-remaining");
    expect(el).toBeInTheDocument();
    expect(el).toHaveTextContent("ຍັງເຫຼືອ");
    expect(el).not.toHaveTextContent("ເກີນງົບ");
  });

  it("does not apply rose-400 text class when under budget", () => {
    renderBudget(10_000_000, 6_000_000);

    const el = screen.getByTestId("trip-budget-remaining");
    expect(el.className).not.toContain("rose");
  });

  it("shows the correct remaining amount in the label", () => {
    // Budget: 5,000,000; Spent: 3,000,000; Remaining: 2,000,000
    renderBudget(5_000_000, 3_000_000);

    const el = screen.getByTestId("trip-budget-remaining");
    // The remaining value (2,000,000) should appear in the formatted text
    expect(el.textContent).toMatch(/2[,.]?000[,.]?000/);
    expect(el).toHaveTextContent("ຍັງເຫຼືອ");
  });
});

// ---------------------------------------------------------------------------
// Tests — over-budget
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — budget remaining display (over budget)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows ₭X ເກີນງົບ when totalSpent > totalBudget", () => {
    // Budget: 5,000,000 LAK; Spent: 7,500,000 LAK; Overrun: 2,500,000 LAK
    renderBudget(5_000_000, 7_500_000);

    const el = screen.getByTestId("trip-budget-remaining");
    expect(el).toBeInTheDocument();
    expect(el).toHaveTextContent("ເກີນງົບ");
    expect(el).not.toHaveTextContent("ຍັງເຫຼືອ");
  });

  it("applies text-rose-400 class when over budget", () => {
    renderBudget(5_000_000, 7_500_000);

    const el = screen.getByTestId("trip-budget-remaining");
    expect(el.className).toContain("rose-400");
  });

  it("shows the correct overrun amount in the label", () => {
    // Budget: 4,000,000; Spent: 6,000,000; Overrun: 2,000,000
    renderBudget(4_000_000, 6_000_000);

    const el = screen.getByTestId("trip-budget-remaining");
    // The overrun value (2,000,000) should appear in the formatted text
    expect(el.textContent).toMatch(/2[,.]?000[,.]?000/);
    expect(el).toHaveTextContent("ເກີນງົບ");
  });
});

// ---------------------------------------------------------------------------
// Tests — zero-budget (no budget set)
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — budget remaining display (no budget)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render trip-budget-remaining when totalBudget is 0", () => {
    // When no budget is configured, the entire budget block must be hidden.
    renderBudget(0, 3_000_000);

    expect(screen.queryByTestId("trip-budget-remaining")).not.toBeInTheDocument();
    expect(screen.queryByTestId("trip-budget-summary")).not.toBeInTheDocument();
  });
});
