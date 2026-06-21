/**
 * Component tests for BalanceSummaryCard settlement direction label.
 *
 * What is covered:
 *
 *  Stored settlement path (CLEARED trip — useGetTripSummary):
 *   API settlementDirection="REIMBURSE"
 *     → data-direction="REIMBURSE" + label ບໍລິສັດຈ່າຍຄືນໃຫ້
 *   API settlementDirection="RETURN"
 *     → data-direction="RETURN" + label ສົ່ງເງິນຄືນບໍລິສັດ
 *   API settlementDirection="SETTLED"
 *     → no settlement-direction element in DOM
 *
 *  Parity — component follows settlementDirection, not settlementAmount sign:
 *   settlementDirection="REIMBURSE" with negative settlementAmount
 *     → renders REIMBURSE label (API field wins over amount sign)
 *   settlementDirection="RETURN" with positive settlementAmount
 *     → renders RETURN label (API field wins over amount sign)
 *
 *  Live preview path (non-CLEARED trip — useGetSettlementPreview):
 *   The preview response carries no settlementDirection, so no direction
 *   label is ever rendered regardless of advance/spent figures.
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type {
  TripSummary as TripSummaryData,
  TripSummarySettlement,
  TripSummarySettlementDirection,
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const {
  useGetTripSummary,
  useGetSettlementPreview,
  useListExchangeLogs,
  useRequestUploadUrl,
} = await import("@workspace/api-client-react");

const TRIP_ID = 99;

/** Build a stored TripSummarySettlement (nested inside TripSummary). */
function makeStoredSettlement(
  overrides: Partial<NonNullable<TripSummarySettlement>> = {},
): NonNullable<TripSummarySettlement> {
  return {
    id: 1,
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

/**
 * Build a TripSummary with both the root-level settlementDirection field
 * (returned by the API) and the nested settlement object (locked-in record).
 * The component uses settlementDirection as the rendering source of truth.
 */
function makeSummary(
  storedSettlement: NonNullable<TripSummarySettlement>,
  settlementDirection: TripSummarySettlementDirection,
): TripSummaryData {
  return {
    tripId: TRIP_ID,
    tripName: "Direction Test Trip",
    ownerName: "Bob",
    baseCurrency: "LAK",
    totalBudget: 20_000_000,
    totalSpent: 14_400_000,
    balance: 5_600_000,
    balanceType: "REFUND",
    settlementDirection,
    categories: [],
    days: [],
    settlement: storedSettlement,
  };
}

/** Wire up the mock hooks for a CLEARED trip with a stored settlement. */
function setupCleared(
  storedSettlement: NonNullable<TripSummarySettlement>,
  settlementDirection: TripSummarySettlementDirection,
) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: makeSummary(storedSettlement, settlementDirection),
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

/** Wire up the mock hooks for a live-preview (non-CLEARED) trip. */
function setupPreview(previewData: GetSettlementPreview200) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: undefined,
    isLoading: false,
  } as ReturnType<typeof useGetTripSummary>);

  vi.mocked(useGetSettlementPreview).mockReturnValue({
    data: previewData,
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

function renderCleared(
  storedSettlement: NonNullable<TripSummarySettlement>,
  settlementDirection: TripSummarySettlementDirection,
) {
  setupCleared(storedSettlement, settlementDirection);
  render(
    <ExchangeLogCard tripId={TRIP_ID} isLocked={true} tripStatus="CLEARED" />,
  );
}

function renderPreview(previewData: GetSettlementPreview200) {
  setupPreview(previewData);
  render(
    <ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />,
  );
}

// ---------------------------------------------------------------------------
// Tests — stored settlement path (CLEARED trips): normal cases
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — settlement direction label (stored/CLEARED)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("API settlementDirection=REIMBURSE: renders data-direction=REIMBURSE and label ບໍລິສັດຈ່າຍຄືນໃຫ້", () => {
    renderCleared(makeStoredSettlement({ settlementAmount: 50 }), "REIMBURSE");

    const el = screen.getByTestId("settlement-direction");
    expect(el).toHaveAttribute("data-direction", "REIMBURSE");
    expect(el).toHaveTextContent("ບໍລິສັດຈ່າຍຄືນໃຫ້");
    expect(el).not.toHaveTextContent("ສົ່ງເງິນຄືນບໍລິສັດ");
  });

  it("API settlementDirection=RETURN: renders data-direction=RETURN and label ສົ່ງເງິນຄືນບໍລິສັດ", () => {
    renderCleared(makeStoredSettlement({ settlementAmount: -50 }), "RETURN");

    const el = screen.getByTestId("settlement-direction");
    expect(el).toHaveAttribute("data-direction", "RETURN");
    expect(el).toHaveTextContent("ສົ່ງເງິນຄືນບໍລິສັດ");
    expect(el).not.toHaveTextContent("ບໍລິສັດຈ່າຍຄືນໃຫ້");
  });

  it("API settlementDirection=SETTLED: no settlement-direction element (SETTLED means exact balance)", () => {
    renderCleared(makeStoredSettlement({ settlementAmount: 0 }), "SETTLED");

    expect(screen.queryByTestId("settlement-direction")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests — parity: component must follow settlementDirection, not amount sign
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — settlementDirection is source of truth (not settlementAmount sign)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders REIMBURSE label even when settlementAmount is negative if API says REIMBURSE", () => {
    // Conflicting data: amount is negative but direction is REIMBURSE.
    // The component must follow the API's explicit settlementDirection field.
    renderCleared(makeStoredSettlement({ settlementAmount: -999 }), "REIMBURSE");

    const el = screen.getByTestId("settlement-direction");
    expect(el).toHaveAttribute("data-direction", "REIMBURSE");
    expect(el).toHaveTextContent("ບໍລິສັດຈ່າຍຄືນໃຫ້");
  });

  it("renders RETURN label even when settlementAmount is positive if API says RETURN", () => {
    // Conflicting data: amount is positive but direction is RETURN.
    // The component must follow the API's explicit settlementDirection field.
    renderCleared(makeStoredSettlement({ settlementAmount: 999 }), "RETURN");

    const el = screen.getByTestId("settlement-direction");
    expect(el).toHaveAttribute("data-direction", "RETURN");
    expect(el).toHaveTextContent("ສົ່ງເງິນຄືນບໍລິສັດ");
  });
});

// ---------------------------------------------------------------------------
// Tests — live preview path (non-CLEARED trips)
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — no direction label on live preview (non-CLEARED)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render a settlement-direction element when showing a live preview with advance balance", () => {
    // The preview API response has no settlementDirection, so no direction label
    // can be derived or displayed — even when the employee has a remaining balance.
    renderPreview({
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
        fcy_code: null,
        weightedExchangeRate: 1,
      },
      ledger: [],
    });

    expect(screen.queryByTestId("settlement-direction")).not.toBeInTheDocument();
  });
});
