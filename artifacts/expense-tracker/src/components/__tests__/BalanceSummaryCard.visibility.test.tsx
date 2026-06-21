/**
 * Unit tests for BalanceSummaryCard card-level visibility rules.
 *
 * The guard at the top of BalanceSummaryCard is:
 *
 *   if (!hasExchangeLogs && !hasSettlement) return null;
 *
 * where hasSettlement = view && (view.advanceUsd > 0 || view.advanceFcy > 0).
 *
 * Cases covered:
 *  1. hasExchangeLogs=true, no settlement  → card renders (exchange-log entries
 *     alone are sufficient to show the card).
 *  2. hasExchangeLogs=true, settlement present → card renders + settlement
 *     section (ຍອດຄົງເຫຼືອ) is visible.
 *  3. hasExchangeLogs=false, settlement present → card renders + settlement
 *     section visible.
 *  4. hasExchangeLogs=false, no settlement → card is hidden (returns null).
 *  5. Stored settlement (CLEARED trip) renders settlement section with the
 *     locked-in label (ສະຫຼຸບການສະສາງ) and correct amounts.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type {
  TripSummary as TripSummaryData,
  TripSummarySettlement,
  GetSettlementPreview200,
} from "@workspace/api-client-react";

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useGetTripSummary: vi.fn(),
    useGetSettlementPreview: vi.fn(),
    useListExchangeLogs: vi.fn(),
    useRequestUploadUrl: vi.fn(),
    useCreateExchangeLog: vi.fn().mockReturnValue({ mutateAsync: vi.fn(), isPending: false }),
    useUpdateExchangeLog: vi.fn().mockReturnValue({ mutateAsync: vi.fn(), isPending: false }),
    useDeleteExchangeLog: vi.fn().mockReturnValue({ mutateAsync: vi.fn(), isPending: false }),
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
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  };
});

import ExchangeLogCard from "../ExchangeLogCard";

const {
  useGetTripSummary,
  useGetSettlementPreview,
  useListExchangeLogs,
  useRequestUploadUrl,
} = await import("@workspace/api-client-react");

const TRIP_ID = 7;

const STUB_LOG = {
  id: 1,
  tripId: TRIP_ID,
  direction: "OUT" as const,
  exchangeDate: "2024-06-01",
  fromCurrency: "USD",
  fromAmount: 100,
  toCurrency: "LAK",
  toAmount: 1_800_000,
  notes: null,
  receiptUrl: null,
  createdAt: "2024-06-01T00:00:00Z",
  updatedAt: "2024-06-01T00:00:00Z",
};

function makeStoredSettlement(
  overrides: Partial<NonNullable<TripSummarySettlement>> = {},
): NonNullable<TripSummarySettlement> {
  return {
    id: 10,
    tripId: TRIP_ID,
    actualTotalLak: 10_000_000,
    advanceAmountLak: 18_000,
    settlementAmount: -18_000,
    paymentMethod: "CASH",
    bankReference: null,
    paymentNote: null,
    createdAt: "2024-06-01T00:00:00Z",
    advanceUsd: 1000,
    exchangedUsd: 800,
    remainingUsd: 200,
    advanceFcy: 0,
    spentFcy: 0,
    remainingFcy: 0,
    returnedUsd: 200,
    netExpenseUsd: 800,
    fcyCode: "THB",
    closingRate: 18000,
    ...overrides,
  };
}

function makeSummary(
  settlement: NonNullable<TripSummarySettlement> | null,
): TripSummaryData {
  return {
    tripId: TRIP_ID,
    tripName: "Visibility Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 20_000_000,
    totalSpent: 14_400_000,
    balance: 5_600_000,
    balanceType: "REFUND",
    settlementDirection: "SETTLED",
    categories: [],
    days: [],
    settlement,
  };
}

function makePreview(
  overrides: Partial<GetSettlementPreview200["settlement"]> = {},
): GetSettlementPreview200 {
  return {
    settlement: {
      advance_usd: 1000,
      exchanged_usd: 800,
      remaining_usd: 200,
      advance_fcy: 0,
      spent_fcy: 0,
      remaining_fcy: 0,
      returned_fcy_as_usd: 0,
      returned_fcy_amount: 0,
      total_returned_usd: 200,
      net_expense_usd: 800,
      fcy_code: "THB",
      weightedExchangeRate: 18000,
      ...overrides,
    },
    ledger: [],
  };
}

function setupHooks({
  logs = [] as typeof STUB_LOG[],
  summary = undefined as TripSummaryData | undefined,
  preview = undefined as GetSettlementPreview200 | undefined,
} = {}) {
  vi.mocked(useListExchangeLogs).mockReturnValue({
    data: { logs, summary: [] },
    isLoading: false,
  } as ReturnType<typeof useListExchangeLogs>);

  vi.mocked(useGetTripSummary).mockReturnValue({
    data: summary,
    isLoading: false,
  } as ReturnType<typeof useGetTripSummary>);

  vi.mocked(useGetSettlementPreview).mockReturnValue({
    data: preview,
    isLoading: false,
    isFetching: false,
    dataUpdatedAt: 0,
  } as ReturnType<typeof useGetSettlementPreview>);

  vi.mocked(useRequestUploadUrl).mockReturnValue({
    mutateAsync: vi.fn(),
    isPending: false,
  } as unknown as ReturnType<typeof useRequestUploadUrl>);
}

describe("BalanceSummaryCard — visibility rules", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders the card when there are exchange log entries but no settlement", () => {
    setupHooks({ logs: [STUB_LOG] });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.getByTestId("settlement-card")).toBeInTheDocument();
  });

  it("renders the card when there are exchange logs AND a live-preview settlement", () => {
    setupHooks({
      logs: [STUB_LOG],
      preview: makePreview({ advance_usd: 1000 }),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.getByTestId("settlement-card")).toBeInTheDocument();
    expect(screen.getByTestId("settlement-title")).toBeInTheDocument();
  });

  it("renders the card when there are no exchange logs but a settlement exists", () => {
    setupHooks({
      logs: [],
      preview: makePreview({ advance_usd: 1000 }),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.getByTestId("settlement-card")).toBeInTheDocument();
  });

  it("hides the card when there are no exchange logs and no settlement", () => {
    setupHooks({ logs: [] });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.queryByTestId("settlement-card")).not.toBeInTheDocument();
  });

  it("hides the card when there are no exchange logs and settlement has zero advance amounts", () => {
    setupHooks({
      logs: [],
      preview: makePreview({ advance_usd: 0, advance_fcy: 0 }),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.queryByTestId("settlement-card")).not.toBeInTheDocument();
  });
});

describe("BalanceSummaryCard — settlement section content (live preview)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders ຍອດຄົງເຫຼືອ title for a live preview settlement", () => {
    setupHooks({
      logs: [STUB_LOG],
      preview: makePreview({ advance_usd: 500, remaining_usd: 100 }),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.getByTestId("settlement-title")).toHaveTextContent("ຍອດຄົງເຫຼືອ");
    expect(screen.getByTestId("settlement-title")).toHaveAttribute("data-stored", "false");
  });

  it("renders USD advance amount from the preview", () => {
    setupHooks({
      logs: [STUB_LOG],
      preview: makePreview({ advance_usd: 1000, exchanged_usd: 800, remaining_usd: 200 }),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.getByTestId("settlement-advance-usd")).toHaveTextContent("1,000");
    expect(screen.getByTestId("settlement-exchanged-usd")).toHaveTextContent("800");
    expect(screen.getByTestId("settlement-remaining-usd")).toHaveTextContent("200");
  });

  it("renders FCY row when advance_fcy is non-zero", () => {
    setupHooks({
      logs: [STUB_LOG],
      preview: makePreview({
        advance_usd: 0,
        advance_fcy: 36_000,
        spent_fcy: 20_000,
        remaining_fcy: 16_000,
        fcy_code: "THB",
      }),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />);

    expect(screen.getByTestId("settlement-fcy-code")).toHaveAttribute("data-fcy", "THB");
    expect(screen.getByTestId("settlement-advance-fcy")).toHaveTextContent("36,000");
    expect(screen.getByTestId("settlement-spent-fcy")).toHaveTextContent("20,000");
    expect(screen.getByTestId("settlement-remaining-fcy")).toHaveTextContent("16,000");
  });
});

describe("BalanceSummaryCard — settlement section content (stored/CLEARED)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders ສະຫຼຸບການສະສາງ title for a stored (CLEARED) settlement", () => {
    setupHooks({
      summary: makeSummary(makeStoredSettlement()),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={true} tripStatus="CLEARED" />);

    expect(screen.getByTestId("settlement-title")).toHaveTextContent("ສະຫຼຸບການສະສາງ");
    expect(screen.getByTestId("settlement-title")).toHaveAttribute("data-stored", "true");
  });

  it("renders correct USD amounts from the stored settlement", () => {
    setupHooks({
      summary: makeSummary(
        makeStoredSettlement({ advanceUsd: 2000, exchangedUsd: 1500, remainingUsd: 500 }),
      ),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={true} tripStatus="CLEARED" />);

    expect(screen.getByTestId("settlement-advance-usd")).toHaveTextContent("2,000");
    expect(screen.getByTestId("settlement-exchanged-usd")).toHaveTextContent("1,500");
    expect(screen.getByTestId("settlement-remaining-usd")).toHaveTextContent("500");
  });

  it("renders card even with no exchange logs when a stored settlement has advance amount", () => {
    setupHooks({
      logs: [],
      summary: makeSummary(makeStoredSettlement({ advanceUsd: 1000 })),
    });

    render(<ExchangeLogCard tripId={TRIP_ID} isLocked={true} tripStatus="CLEARED" />);

    expect(screen.getByTestId("settlement-card")).toBeInTheDocument();
    expect(screen.getByTestId("settlement-title")).toBeInTheDocument();
  });
});
