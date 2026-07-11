/**
 * Unit tests for the PER-ROW currency display on the External plan detail page
 * (artifacts/expense-tracker/src/pages/external/detail.tsx — ExpenseRow).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * A foreign (non-LAK) expense row must LEAD with the original paid currency +
 * amount (e.g. "USD 50") as the primary figure, with the kip equivalent
 * ("≈ ₭1,000,000") as a secondary line beneath it. A LAK-only row must keep the
 * kip amount as its single figure (via fmtMoneyInline). Before these tests there
 * was no lock on this row-level behavior, so a refactor could silently revert to
 * kip-first without anyone noticing.
 *
 * CONTRACT
 *   - Foreign row primary figure = fmtForeignAmount(currency, amountPaid), the
 *     amount the traveler actually paid — NOT derived from a display rate.
 *   - Foreign row secondary figure = "≈ ₭" + rounded amountLak.
 *   - LAK row = single kip figure, no secondary line.
 *
 * Covered
 *   ✓ a non-LAK row shows paid currency + amount as primary and kip as secondary
 *   ✓ a LAK row shows only the kip amount (no -kip secondary element)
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
    open ? <div>{children}</div> : null,
  DialogContent: ({
    children,
    ...rest
  }: React.HTMLAttributes<HTMLDivElement>) => <div {...rest}>{children}</div>,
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

let mockTripData: ReturnType<typeof makeTripData> | null = null;

function makeTripData() {
  return {
    trip: {
      id: 42,
      tripName: "Bangkok Plan",
      destination: "Bangkok",
      startDate: "2026-06-30",
      endDate: "2026-06-30",
      baseCurrency: "LAK",
      exchangeRates: [],
      totalCash: 10_000_000,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [],
    expenses: [
      {
        id: 601,
        tripId: 42,
        category: "Hotel",
        timeSlot: "night",
        expenseDate: "2026-06-30",
        activityName: null,
        currency: "USD",
        amountPaid: 50,
        amountLak: 1_000_000,
        remark: "One night",
        attachments: [],
      },
      {
        id: 602,
        tripId: 42,
        category: "Taxi fare",
        timeSlot: "morning",
        expenseDate: "2026-06-30",
        activityName: null,
        currency: "LAK",
        amountPaid: 250_000,
        amountLak: 250_000,
        remark: "Airport transfer",
        attachments: [],
      },
    ],
    summary: {
      plannedTotal: 0,
      actualTotal: 1_250_000,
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

describe("ExternalTripDetail — per-row paid-currency display", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTripData = makeTripData();
  });

  it("shows the paid foreign currency + amount as the primary figure with kip beneath", () => {
    render(<ExternalTripDetail />);

    const primary = screen.getByTestId("expense-amount-601");
    const kip = screen.getByTestId("expense-amount-601-kip");

    // Primary figure = original paid currency + amount, not the kip value.
    expect(primary.textContent).toBe("USD 50");
    // Secondary figure = kip equivalent of the stored amountLak.
    expect(kip.textContent).toBe("≈ ₭1,000,000");
    expect(kip.textContent).not.toBe(primary.textContent);
  });

  it("shows only the kip amount for a LAK-only row (no secondary kip line)", () => {
    render(<ExternalTripDetail />);

    const primary = screen.getByTestId("expense-amount-602");

    expect(primary.textContent).toBe("₭250,000");
    // A LAK row has no separate -kip element; the kip amount is the sole figure.
    expect(screen.queryByTestId("expense-amount-602-kip")).not.toBeInTheDocument();
  });
});
