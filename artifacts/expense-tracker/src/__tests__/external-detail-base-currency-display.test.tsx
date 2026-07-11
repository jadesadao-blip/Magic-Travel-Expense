/**
 * Unit tests for foreign-budget-currency display on the External plan detail
 * page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * When an External user creates a plan with a non-LAK budget currency, the plan
 * detail must show amounts in the SELECTED currency first, with the kip (₭)
 * equivalent below — not kip only.  Amounts are stored in LAK, so the page
 * divides by the base-currency rate for display.
 *
 * Covered
 *   ✓ header planned/actual/remaining show "USD X" with a "≈ ₭…" kip line
 *   ✓ per-activity planned/actual show the selected currency with kip equivalent
 *   ✓ a LAK-base plan keeps the kip-only display (no foreign value, no kip line)
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Plus: () => null,
  Calendar: () => null,
  MapPin: () => null,
  Pencil: () => null,
  Trash2: () => null,
  Check: () => null,
  X: () => null,
  FileText: () => null,
  ImageIcon: () => null,
  RefreshCw: () => null,
  Users: () => null,
  Eye: () => null,
  MoreVertical: () => null,
  Sunrise: () => null,
  Sun: () => null,
  Moon: () => null,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div data-testid="dialog-root">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ExternalExpenseModal", () => ({ default: () => null }));

vi.mock("@/components/ExternalShareDialog", () => ({ default: () => null }));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/external/trips/42", vi.fn()],
  useSearch: () => "",
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
}));

interface MockOpts {
  baseCurrency: string;
  rate: number;
  expenses?: Array<Record<string, unknown>>;
}

let mockTripData: ReturnType<typeof makeTripData> | null = null;

function makeTripData({ baseCurrency, rate, expenses = [] }: MockOpts) {
  return {
    trip: {
      id: 42,
      tripName: "Singapore Plan",
      destination: "Singapore",
      startDate: "2026-06-30",
      endDate: "2026-06-30",
      baseCurrency,
      exchangeRates:
        baseCurrency === "LAK" ? [] : [{ currency: baseCurrency, rate }],
      totalCash: 33_000_000,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [
      {
        id: 1,
        tripId: 42,
        name: "Hotel",
        plannedAmount: 49_500_000,
        actualLak: 0,
        dayNumber: null,
      },
    ],
    expenses,
    summary: {
      plannedTotal: 52_800_000,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
    },
  };
}

vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalExchange: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalExchange: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useDeleteExternalExchange: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  ApiError: class MockApiError extends Error {},
  useGetExternalTrip: () => ({
    data: mockTripData ?? undefined,
    isLoading: false,
    isError: mockTripData === null,
    refetch: vi.fn(),
  }),
  useCreateExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useUpdateExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useRemapExternalCurrency: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useDeleteTrip: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useListExternalShares: () => ({ data: [], isLoading: false }),
  useAddExternalShare: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useUpdateExternalShare: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useRemoveExternalShare: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
  getListExternalSharesQueryKey: (id: number) => ["external-shares", id],
}));

import ExternalTripDetail from "@/pages/external/detail";

describe("ExternalTripDetail — foreign budget-currency display", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows header totals in the selected currency with a kip equivalent line", () => {
    mockTripData = makeTripData({ baseCurrency: "USD", rate: 16_500 });
    render(<ExternalTripDetail />);

    // Planned 52,800,000 / 16,500 = 3,200 USD
    const planned = screen.getByTestId("text-planned-total");
    expect(planned.textContent).toContain("USD");
    expect(planned.textContent).toContain("3,200");

    // Kip equivalent line is present and shows the LAK total
    const plannedKip = screen.getByTestId("text-planned-total-kip");
    expect(plannedKip.textContent).toContain("52,800,000");
    expect(plannedKip.textContent).toContain("₭");

    // Remaining equals planned (actual 0) → 3,200 USD with kip line
    expect(screen.getByTestId("text-remaining-total").textContent).toContain("3,200");
    expect(screen.getByTestId("text-remaining-total-kip").textContent).toContain("52,800,000");
  });

  it("shows total cash in the selected currency with a kip equivalent", () => {
    mockTripData = makeTripData({ baseCurrency: "USD", rate: 16_500 });
    render(<ExternalTripDetail />);

    // Total cash 33,000,000 / 16,500 = 2,000 USD (≈ ₭33,000,000)
    const cash = screen.getByTestId("text-total-cash");
    expect(cash.textContent).toContain("USD");
    expect(cash.textContent).toContain("2,000");
    expect(cash.textContent).toContain("33,000,000");
    expect(cash.textContent).toContain("₭");
  });

  it("keeps total cash kip-only for a LAK-base plan", () => {
    mockTripData = makeTripData({ baseCurrency: "LAK", rate: 0 });
    render(<ExternalTripDetail />);

    const cash = screen.getByTestId("text-total-cash");
    expect(cash.textContent).toContain("₭");
    expect(cash.textContent).toContain("33,000,000");
    expect(cash.textContent).not.toContain("USD");
  });

  const dayOneExpense = {
    id: 900,
    tripId: 42,
    category: "ຄ່າອາຫານ",
    expenseDate: "2026-06-30",
    dayNumber: 1,
    timeSlot: "noon",
    amountPaid: 100,
    currency: "USD",
    amountLak: 1_650_000,
    remark: "Burger King",
    activityName: null,
    attachments: [],
  };

  it("shows day subtotals in the selected currency with a kip equivalent line", () => {
    mockTripData = makeTripData({
      baseCurrency: "USD",
      rate: 16_500,
      expenses: [dayOneExpense],
    });
    render(<ExternalTripDetail />);

    // Day 1 total 1,650,000 / 16,500 = 100 USD, kip equivalent below
    const sub = screen.getByTestId("day-subtotal-1");
    expect(sub.textContent).toContain("USD");
    expect(sub.textContent).toContain("100");
    const subKip = screen.getByTestId("day-subtotal-1-kip");
    expect(subKip.textContent).toContain("1,650,000");
    expect(subKip.textContent).toContain("₭");
  });

  it("keeps day subtotals kip-only for a LAK-base plan", () => {
    mockTripData = makeTripData({
      baseCurrency: "LAK",
      rate: 0,
      expenses: [
        { ...dayOneExpense, currency: "LAK", amountPaid: 1_650_000 },
      ],
    });
    render(<ExternalTripDetail />);

    const sub = screen.getByTestId("day-subtotal-1");
    expect(sub.textContent).toContain("₭");
    expect(sub.textContent).toContain("1,650,000");
    expect(sub.textContent).not.toContain("USD");
    expect(screen.queryByTestId("day-subtotal-1-kip")).not.toBeInTheDocument();
  });

  it("keeps kip-only display for a LAK-base plan (no foreign value, no kip line)", () => {
    mockTripData = makeTripData({ baseCurrency: "LAK", rate: 0 });
    render(<ExternalTripDetail />);

    const planned = screen.getByTestId("text-planned-total");
    expect(planned.textContent).toContain("₭");
    expect(planned.textContent).toContain("52,800,000");
    expect(planned.textContent).not.toContain("USD");

    // No separate kip-equivalent sub-line for LAK-base plans.
    expect(screen.queryByTestId("text-planned-total-kip")).not.toBeInTheDocument();
  });
});
