/**
 * Unit tests for the guarded exchange-rate REMOVAL flow in the rate editor
 * dialog (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Removing an exchange rate that existing expenses still reference can leave the
 * trip in a confusing state (those expenses can no longer be edited cleanly).
 * The editor must show an inline confirmation panel before removing a currency
 * that one or more recorded expenses use, while keeping removal of an unused
 * currency frictionless.
 *
 * Covered
 *   ✓ removing a referenced rate shows the inline confirm panel (with count + currency)
 *   ✓ clicking "Remove anyway" in the panel removes the rate row
 *   ✓ clicking "Keep rate" in the panel keeps the rate row
 *   ✓ removing an unused rate skips the confirm panel entirely
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

// ── Lucide icons: lightweight stubs ──────────────────────────────────────────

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
  ChevronDown: () => null,
  ChevronUp: () => null,
}));

// ── Select: lightweight stub (radix Select is unnecessary here) ───────────────

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>{children}</button>
  ),
  SelectValue: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
  SelectContent: () => null,
  SelectItem: () => null,
}));

// ── Dialog: simple pass-through so content renders inline (no portal) ─────────

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    onOpenChange?: (v: boolean) => void;
    children: React.ReactNode;
  }) => (open ? <div data-testid="dialog-root">{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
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

// ── api-client-react: controlled trip data ───────────────────────────────────

let mockTripData: ReturnType<typeof makeTripData> | null = null;

function makeTripData(expenses: Array<{ id: number; currency: string }>) {
  return {
    trip: {
      id: 42,
      tripName: "Bangkok Conference",
      destination: "Bangkok",
      startDate: "2026-05-01",
      endDate: "2026-05-05",
      baseCurrency: "LAK",
      permission: "OWNER",
      isOwner: true,
      exchangeRates: [
        { currency: "USD", rate: 20_000 },
        { currency: "THB", rate: 580 },
      ],
    },
    activities: [],
    expenses: expenses.map((e) => ({
      id: e.id,
      tripId: 42,
      activityId: null,
      activityName: null,
      category: "Other",
      expenseDate: "2026-05-02",
      amountPaid: 100,
      currency: e.currency,
      exchangeRate: 20_000,
      amountLak: 2_000_000,
      remark: null,
      attachments: [],
    })),
    summary: {
      plannedTotal: 5_000_000,
      actualTotal: 4_000_000,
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
  useCreateExternalActivity: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useRemapExternalCurrency: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useDeleteTrip: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

import ExternalTripDetail from "@/pages/external/detail";

function openRatesDialog() {
  fireEvent.click(screen.getByTestId("button-edit-trip"));
  fireEvent.click(screen.getByTestId("button-edit-plan"));
}

function rateInputExists(currency: string): boolean {
  return screen.queryByTestId(`input-rate-${currency}`) !== null;
}

function confirmPanelVisible(): boolean {
  return screen.queryByTestId("confirm-remove-rate") !== null;
}

describe("ExternalTripDetail — guarded rate removal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the inline confirm panel when removing a rate referenced by expenses", () => {
    mockTripData = makeTripData([
      { id: 1, currency: "USD" },
      { id: 2, currency: "USD" },
    ]);

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(confirmPanelVisible()).toBe(false);

    fireEvent.click(screen.getByTestId("button-remove-rate-USD"));

    expect(confirmPanelVisible()).toBe(true);
    // Panel title must mention the currency and count
    const panel = screen.getByTestId("confirm-remove-rate");
    expect(panel.textContent).toContain("USD");
    expect(panel.textContent).toContain("2");
  });

  it("removes the rate when the user clicks 'Remove anyway'", () => {
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(rateInputExists("USD")).toBe(true);

    fireEvent.click(screen.getByTestId("button-remove-rate-USD"));
    expect(confirmPanelVisible()).toBe(true);

    fireEvent.click(screen.getByTestId("button-confirm-remove-rate"));

    expect(confirmPanelVisible()).toBe(false);
    expect(rateInputExists("USD")).toBe(false);
  });

  it("keeps the rate when the user clicks 'Keep rate'", () => {
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(rateInputExists("USD")).toBe(true);

    fireEvent.click(screen.getByTestId("button-remove-rate-USD"));
    expect(confirmPanelVisible()).toBe(true);

    fireEvent.click(screen.getByTestId("button-keep-rate"));

    expect(confirmPanelVisible()).toBe(false);
    expect(rateInputExists("USD")).toBe(true);
  });

  it("removes an unused rate immediately without showing the confirm panel", () => {
    // Only USD expenses exist; THB is unreferenced.
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(rateInputExists("THB")).toBe(true);

    fireEvent.click(screen.getByTestId("button-remove-rate-THB"));

    expect(confirmPanelVisible()).toBe(false);
    expect(rateInputExists("THB")).toBe(false);
  });
});
