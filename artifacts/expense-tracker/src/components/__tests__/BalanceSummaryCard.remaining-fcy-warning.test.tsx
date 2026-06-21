/**
 * Component tests for the BalanceSummaryCard "remaining FCY" warning card.
 *
 * Behaviour under test (settlement preview path, non-CLEARED trips):
 *
 *  - When remaining_fcy > 0 AND trip status is SUBMITTED or APPROVED, the
 *    yellow warning card (data-testid="settlement-remaining-fcy-warning")
 *    renders, showing the remaining FCY amount, its USD equivalent computed via
 *    the weighted rate, and the "log the return exchange" instruction.
 *  - The card is HIDDEN when remaining_fcy = 0 (return exchange fully logged).
 *  - The card is HIDDEN for statuses other than SUBMITTED/APPROVED (e.g. ACTIVE).
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite runs
 * entirely offline.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type {
  TripSummary as TripSummaryData,
  GetSettlementPreview200,
} from "@workspace/api-client-react";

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

const {
  useGetTripSummary,
  useGetSettlementPreview,
  useListExchangeLogs,
  useRequestUploadUrl,
} = await import("@workspace/api-client-react");

const TRIP_ID = 88;

function makeSummary(): TripSummaryData {
  return {
    tripId: TRIP_ID,
    tripName: "FCY Warning Trip",
    ownerName: "Dana",
    baseCurrency: "LAK",
    totalBudget: 0,
    totalSpent: 0,
    balance: 0,
    balanceType: "BALANCED",
    categories: [],
    days: [],
    settlement: null,
  };
}

/**
 * Build a settlement preview where the employee still holds `remainingFcy`
 * of CNY. advance_fcy / exchanged_usd gives the weighted rate (CNY per USD).
 */
function makePreview(remainingFcy: number): GetSettlementPreview200 {
  const advanceFcy = 7188; // CNY obtained
  const exchangedUsd = 1000; // USD spent to obtain it -> 7.188 CNY/USD
  const spentFcy = advanceFcy - remainingFcy;
  return {
    settlement: {
      advance_usd: 1000,
      exchanged_usd: exchangedUsd,
      remaining_usd: 0,
      advance_fcy: advanceFcy,
      spent_fcy: spentFcy,
      remaining_fcy: remainingFcy,
      returned_fcy_as_usd: 0,
      returned_fcy_amount: 0,
      total_returned_usd: 0,
      net_expense_usd: 1000,
      fcy_code: "CNY",
      weightedExchangeRate: advanceFcy / exchangedUsd,
    },
    ledger: [],
  };
}

function setup(remainingFcy: number) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: makeSummary(),
    isLoading: false,
  } as ReturnType<typeof useGetTripSummary>);

  vi.mocked(useGetSettlementPreview).mockReturnValue({
    data: makePreview(remainingFcy),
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

function renderCard(remainingFcy: number, tripStatus: string) {
  setup(remainingFcy);
  render(
    <ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus={tripStatus} />,
  );
}

describe("BalanceSummaryCard — remaining FCY warning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the warning with FCY amount and USD equivalent for SUBMITTED trips", () => {
    // 2,600 CNY remaining at 7.188 CNY/USD ≈ $361.71
    renderCard(2600, "SUBMITTED");

    const card = screen.getByTestId("settlement-remaining-fcy-warning");
    expect(card).toBeInTheDocument();

    const amount = screen.getByTestId("settlement-remaining-fcy-amount");
    expect(amount).toHaveTextContent("2,600.00 CNY");

    expect(card).toHaveTextContent("ຍັງມີເງິນ CNY ຄ້າງຢູ່");
    expect(card.textContent).toContain("(≈ $361.71 USD ຕາມ weighted rate)");
    expect(card).toHaveTextContent("ລາຍການແລກປ່ຽນ");
  });

  it("renders the warning for APPROVED trips", () => {
    renderCard(500, "APPROVED");
    expect(
      screen.getByTestId("settlement-remaining-fcy-warning"),
    ).toBeInTheDocument();
  });

  it("hides the warning once remaining_fcy is 0", () => {
    renderCard(0, "APPROVED");
    expect(
      screen.queryByTestId("settlement-remaining-fcy-warning"),
    ).not.toBeInTheDocument();
  });

  it("hides the warning for statuses other than SUBMITTED/APPROVED", () => {
    renderCard(2600, "ACTIVE");
    expect(
      screen.queryByTestId("settlement-remaining-fcy-warning"),
    ).not.toBeInTheDocument();
  });
});
