/**
 * Unit tests for the read-only expense DETAIL VIEW on the External plan detail
 * page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * External users could record an expense but only had Edit/Delete actions — no
 * way to OPEN a recorded expense and see its details or attached receipt.  Each
 * expense row is now clickable to open a read-only detail dialog.
 *
 * The crux of the feature is that opening the detail must NOT trigger the row's
 * Edit or Delete actions (guarded by stopPropagation on those buttons).
 *
 * Covered
 *   ✓ clicking an expense row opens the read-only detail dialog with its fields
 *   ✓ opening the detail does NOT invoke delete (or open the edit modal)
 *   ✓ clicking Delete does NOT open the detail dialog (stopPropagation holds)
 *   ✓ an image attachment opens the receipt lightbox from the detail dialog
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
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

const mockDeleteExpense = vi.fn().mockResolvedValue({});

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
        id: 501,
        tripId: 42,
        category: "Taxi fare",
        timeSlot: "morning",
        expenseDate: "2026-06-30",
        activityName: "Airport transfer",
        currency: "LAK",
        amountPaid: 250_000,
        amountLak: 250_000,
        remark: "From airport to hotel",
        attachments: [
          { fileUrl: "/uploads/receipt-501.jpg", fileType: "image/jpeg" },
        ],
      },
    ],
    summary: {
      plannedTotal: 0,
      actualTotal: 250_000,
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
  useDeleteExternalExpense: () => ({ mutateAsync: mockDeleteExpense }),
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

describe("ExternalTripDetail — read-only expense detail view", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTripData = makeTripData();
  });

  it("opens the read-only detail dialog with expense fields when the row is clicked", () => {
    render(<ExternalTripDetail />);

    expect(screen.queryByTestId("dialog-expense-detail")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("row-expense-501"));

    expect(screen.getByTestId("dialog-expense-detail")).toBeInTheDocument();
    expect(screen.getByTestId("detail-category").textContent).toBe("Taxi fare");
    expect(screen.getByTestId("detail-activity").textContent).toBe("Airport transfer");
    expect(screen.getByTestId("detail-amount").textContent).toContain("250,000");
    expect(screen.getByTestId("detail-remark").textContent).toBe("From airport to hotel");
  });

  it("does not delete the expense when opening the detail view", () => {
    render(<ExternalTripDetail />);

    fireEvent.click(screen.getByTestId("row-expense-501"));

    expect(screen.getByTestId("dialog-expense-detail")).toBeInTheDocument();
    expect(mockDeleteExpense).not.toHaveBeenCalled();
  });

  it("does not open the detail dialog when the Delete button is clicked", () => {
    render(<ExternalTripDetail />);

    fireEvent.click(screen.getByTestId("button-delete-expense-501"));

    expect(screen.queryByTestId("dialog-expense-detail")).not.toBeInTheDocument();
  });

  it("opens the receipt lightbox from an image attachment in the detail view", () => {
    render(<ExternalTripDetail />);

    fireEvent.click(screen.getByTestId("row-expense-501"));
    expect(screen.queryByTestId("dialog-receipt-lightbox")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("detail-attachment-0"));

    expect(screen.getByTestId("dialog-receipt-lightbox")).toBeInTheDocument();
  });

  it("shows only kip for a LAK expense in the detail dialog (no currency code)", () => {
    render(<ExternalTripDetail />);

    fireEvent.click(screen.getByTestId("row-expense-501"));

    const amount = screen.getByTestId("detail-amount").textContent ?? "";
    expect(amount).toContain("₭250,000");
    expect(amount).not.toContain("LAK");
    expect(amount).not.toContain("≈");
  });

  it("shows the paid foreign currency and kip equivalent for a non-LAK expense", () => {
    mockTripData!.expenses[0].currency = "USD";
    mockTripData!.expenses[0].amountPaid = 50;
    mockTripData!.expenses[0].amountLak = 1_000_000;

    render(<ExternalTripDetail />);

    fireEvent.click(screen.getByTestId("row-expense-501"));

    const dialog = screen.getByTestId("dialog-expense-detail");
    const amount = within(dialog).getByTestId("detail-amount").textContent ?? "";
    expect(amount).toContain("USD 50");
    expect(within(dialog).getByText("≈ ₭1,000,000")).toBeTruthy();
  });
});
