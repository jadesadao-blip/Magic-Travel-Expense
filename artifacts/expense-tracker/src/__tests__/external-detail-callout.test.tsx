/**
 * Unit tests for the rate-change callout in the exchange-rate edit dialog
 * (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * When the user opens the exchange-rate editor on an external trip, a callout
 * shows how many existing expenses per non-LAK currency are "frozen" at the
 * old rate.  Nothing was verifying:
 *   (a) the callout appears when foreign-currency expenses exist
 *   (b) per-currency counts are accurate
 *   (c) the callout is absent when all expenses are in LAK
 *
 * Covered
 *   ✓ callout shows the correct count for each non-LAK currency (USD + THB)
 *   ✓ callout is hidden when all expenses are denominated in LAK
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
  DialogContent: ({
    children,
  }: {
    children: React.ReactNode;
    className?: string;
    "data-testid"?: string;
  }) => <div>{children}</div>,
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

// ── Input: simple <input> pass-through ────────────────────────────────────────

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

// ── ExternalExpenseModal: not needed for this test ────────────────────────────

vi.mock("@/components/ExternalExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExternalShareDialog", () => ({ default: () => null }));

// ── Toast: stub ───────────────────────────────────────────────────────────────

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

// ── wouter: stub route + location ────────────────────────────────────────────

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/external/trips/42", vi.fn()],
  useSearch: () => "",
}));

// ── react-query: stub queryClient ────────────────────────────────────────────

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
      exchangeRates: [
        { currency: "USD", rate: 20_000 },
        { currency: "THB", rate: 580 },
      ],
      permission: "OWNER",
      isOwner: true,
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

// ── component under test ──────────────────────────────────────────────────────

import ExternalTripDetail from "@/pages/external/detail";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderDetail() {
  return render(<ExternalTripDetail />);
}

function openRatesDialog() {
  fireEvent.click(screen.getByTestId("button-edit-trip"));
  fireEvent.click(screen.getByTestId("button-edit-plan"));
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — rate-change callout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the callout with correct counts per currency when non-LAK expenses exist", () => {
    mockTripData = makeTripData([
      { id: 1, currency: "USD" },
      { id: 2, currency: "USD" },
      { id: 3, currency: "THB" },
    ]);

    renderDetail();
    openRatesDialog();

    // The callout container must be present
    expect(screen.getByTestId("callout-affected-expenses")).toBeInTheDocument();

    // 2 USD expenses → row says "2 ລາຍຈ່າຍ USD"
    const usdRow = screen.getByTestId("callout-row-USD");
    expect(usdRow).toBeInTheDocument();
    expect(usdRow.textContent).toContain("2");
    expect(usdRow.textContent).toContain("USD");

    // 1 THB expense → row says "1 ລາຍຈ່າຍ THB"
    const thbRow = screen.getByTestId("callout-row-THB");
    expect(thbRow).toBeInTheDocument();
    expect(thbRow.textContent).toContain("1");
    expect(thbRow.textContent).toContain("THB");
  });

  it("hides the callout when all expenses are denominated in LAK", () => {
    mockTripData = makeTripData([
      { id: 1, currency: "LAK" },
      { id: 2, currency: "LAK" },
    ]);

    renderDetail();
    openRatesDialog();

    expect(screen.queryByTestId("callout-affected-expenses")).not.toBeInTheDocument();
  });

  it("hides the callout when the trip has no expenses at all", () => {
    mockTripData = makeTripData([]);

    renderDetail();
    openRatesDialog();

    expect(screen.queryByTestId("callout-affected-expenses")).not.toBeInTheDocument();
  });

  it("counts only non-LAK expenses and ignores LAK ones in a mixed trip", () => {
    mockTripData = makeTripData([
      { id: 1, currency: "USD" },
      { id: 2, currency: "LAK" },
      { id: 3, currency: "LAK" },
      { id: 4, currency: "USD" },
      { id: 5, currency: "USD" },
    ]);

    renderDetail();
    openRatesDialog();

    expect(screen.getByTestId("callout-affected-expenses")).toBeInTheDocument();
    // 3 USD expenses, 2 LAK (ignored)
    const usdRow = screen.getByTestId("callout-row-USD");
    expect(usdRow.textContent).toContain("3");
    expect(usdRow.textContent).toContain("USD");
    // LAK must NOT appear as a callout row
    expect(screen.queryByTestId("callout-row-LAK")).not.toBeInTheDocument();
  });

  // ── mid-session change (no dialog reopen between data updates) ───────────────
  //
  // openRatesDialog reads data?.expenses at the moment it is invoked, so a new
  // non-LAK expense added after the first render — but before the dialog is
  // opened — must be reflected in the callout count.

  it("reflects a non-LAK expense added mid-session when the dialog is opened", () => {
    // Start with a single USD expense.
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);

    const { rerender } = renderDetail();

    // User adds another USD expense in the same session (query data refreshes).
    mockTripData = makeTripData([
      { id: 1, currency: "USD" },
      { id: 2, currency: "USD" },
    ]);
    rerender(<ExternalTripDetail />);

    // Only now is the rates dialog opened — count must include the new expense.
    openRatesDialog();

    const usdRow = screen.getByTestId("callout-row-USD");
    expect(usdRow.textContent).toContain("2");
    expect(usdRow.textContent).toContain("USD");
  });

  it("surfaces a brand-new currency added mid-session in the callout", () => {
    // Trip starts with only LAK expenses → no callout would show.
    mockTripData = makeTripData([{ id: 1, currency: "LAK" }]);

    const { rerender } = renderDetail();

    // A foreign-currency (THB) expense is added before the dialog is opened.
    mockTripData = makeTripData([
      { id: 1, currency: "LAK" },
      { id: 2, currency: "THB" },
    ]);
    rerender(<ExternalTripDetail />);

    openRatesDialog();

    expect(screen.getByTestId("callout-affected-expenses")).toBeInTheDocument();
    const thbRow = screen.getByTestId("callout-row-THB");
    expect(thbRow.textContent).toContain("1");
    expect(thbRow.textContent).toContain("THB");
  });
});
