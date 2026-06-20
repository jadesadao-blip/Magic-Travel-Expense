/**
 * Component tests for BalanceSummaryCard payment confirmation details.
 *
 * What is covered:
 *  Payment method label:
 *   - CASH renders "ເງິນສົດ"
 *   - BANK_TRANSFER renders "ໂອນທະນາຄານ"
 *   - SALARY_DEDUCTION renders "ຫັກຈາກເງິນເດືອນ"
 *
 *  Optional fields (present):
 *   - bankReference row appears when present
 *   - paymentNote row appears when present
 *
 *  Optional fields (absent):
 *   - No bank-reference row when bankReference is null
 *   - No payment-note row when paymentNote is null
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TripSummary as TripSummaryData, TripSummarySettlement } from "@workspace/api-client-react";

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

const TRIP_ID = 42;

function makeSettlement(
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

function makeSummary(settlement: NonNullable<TripSummarySettlement>): TripSummaryData {
  return {
    tripId: TRIP_ID,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 20_000_000,
    totalSpent: 14_400_000,
    balance: 5_600_000,
    balanceType: "REFUND",
    categories: [],
    days: [],
    settlement,
  };
}

function setupCleared(settlement: NonNullable<TripSummarySettlement>) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: makeSummary(settlement),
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

function renderCleared(settlement: NonNullable<TripSummarySettlement>) {
  setupCleared(settlement);
  render(
    <ExchangeLogCard
      tripId={TRIP_ID}
      isLocked={true}
      tripStatus="CLEARED"
    />,
  );
}

// ---------------------------------------------------------------------------
// Tests — payment method labels
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — payment method label", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders ເງິນສົດ for CASH payment method", () => {
    renderCleared(makeSettlement({ paymentMethod: "CASH" }));

    expect(screen.getByTestId("settlement-payment-method")).toHaveTextContent("ເງິນສົດ");
  });

  it("renders ໂອນທະນາຄານ for BANK_TRANSFER payment method", () => {
    renderCleared(makeSettlement({ paymentMethod: "BANK_TRANSFER" }));

    expect(screen.getByTestId("settlement-payment-method")).toHaveTextContent("ໂອນທະນາຄານ");
  });

  it("renders ຫັກຈາກເງິນເດືອນ for SALARY_DEDUCTION payment method", () => {
    renderCleared(makeSettlement({ paymentMethod: "SALARY_DEDUCTION" }));

    expect(screen.getByTestId("settlement-payment-method")).toHaveTextContent("ຫັກຈາກເງິນເດືອນ");
  });
});

// ---------------------------------------------------------------------------
// Tests — bankReference and paymentNote appear when present
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — optional fields when present", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the bankReference value when present", () => {
    renderCleared(
      makeSettlement({
        paymentMethod: "BANK_TRANSFER",
        bankReference: "TXN-20240601-001",
      }),
    );

    expect(screen.getByTestId("settlement-bank-reference")).toHaveTextContent(
      "TXN-20240601-001",
    );
  });

  it("renders the paymentNote value when present", () => {
    renderCleared(
      makeSettlement({
        paymentMethod: "CASH",
        paymentNote: "ຈ່າຍຜ່ານໃບປ້ານ",
      }),
    );

    expect(screen.getByTestId("settlement-payment-note")).toHaveTextContent(
      "ຈ່າຍຜ່ານໃບປ້ານ",
    );
  });

  it("renders both bankReference and paymentNote when both are present", () => {
    renderCleared(
      makeSettlement({
        paymentMethod: "BANK_TRANSFER",
        bankReference: "REF-999",
        paymentNote: "ໂອນເງິນສຳເລັດ",
      }),
    );

    expect(screen.getByTestId("settlement-bank-reference")).toHaveTextContent("REF-999");
    expect(screen.getByTestId("settlement-payment-note")).toHaveTextContent("ໂອນເງິນສຳເລັດ");
  });
});

// ---------------------------------------------------------------------------
// Tests — no blank rows when bankReference and paymentNote are absent
// ---------------------------------------------------------------------------

describe("BalanceSummaryCard — no blank rows when optional fields are absent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render a bank-reference row when bankReference is null", () => {
    renderCleared(makeSettlement({ paymentMethod: "CASH", bankReference: null }));

    expect(screen.queryByTestId("settlement-bank-reference")).not.toBeInTheDocument();
  });

  it("does not render a payment-note row when paymentNote is null", () => {
    renderCleared(makeSettlement({ paymentMethod: "CASH", paymentNote: null }));

    expect(screen.queryByTestId("settlement-payment-note")).not.toBeInTheDocument();
  });

  it("does not render either optional row when both are null", () => {
    renderCleared(
      makeSettlement({
        paymentMethod: "SALARY_DEDUCTION",
        bankReference: null,
        paymentNote: null,
      }),
    );

    expect(screen.queryByTestId("settlement-bank-reference")).not.toBeInTheDocument();
    expect(screen.queryByTestId("settlement-payment-note")).not.toBeInTheDocument();
    expect(screen.getByTestId("settlement-payment-method")).toBeInTheDocument();
  });
});
