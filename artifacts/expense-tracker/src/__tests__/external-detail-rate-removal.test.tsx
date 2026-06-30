/**
 * Unit tests for the guarded exchange-rate REMOVAL flow in the rate editor
 * dialog (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Removing an exchange rate that existing expenses still reference can leave the
 * trip in a confusing state (those expenses can no longer be edited cleanly).
 * The editor must CONFIRM before removing a currency that one or more recorded
 * expenses use, while keeping removal of an unused currency frictionless.
 *
 * Covered
 *   ✓ removing a referenced rate prompts a confirm() (with count + currency)
 *   ✓ confirming removes the rate row
 *   ✓ cancelling keeps the rate row
 *   ✓ removing an unused rate skips the confirm() entirely
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
    },
  };
}

vi.mock("@workspace/api-client-react", () => ({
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
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

import ExternalTripDetail from "@/pages/external/detail";

function openRatesDialog() {
  fireEvent.click(screen.getByTestId("button-edit-exchange-rates"));
}

function rateInputExists(currency: string): boolean {
  return screen.queryByTestId(`input-rate-${currency}`) !== null;
}

describe("ExternalTripDetail — guarded rate removal", () => {
  let confirmSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    confirmSpy = vi.spyOn(globalThis, "confirm");
  });

  afterEach(() => {
    confirmSpy.mockRestore();
  });

  it("prompts for confirmation when removing a rate referenced by expenses", () => {
    mockTripData = makeTripData([
      { id: 1, currency: "USD" },
      { id: 2, currency: "USD" },
    ]);
    confirmSpy.mockReturnValue(false); // user cancels

    render(<ExternalTripDetail />);
    openRatesDialog();

    fireEvent.click(screen.getByTestId("button-remove-rate-USD"));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    const msg = String(confirmSpy.mock.calls[0][0]);
    expect(msg).toContain("USD");
    expect(msg).toContain("2");
  });

  it("removes the rate when the confirmation is accepted", () => {
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);
    confirmSpy.mockReturnValue(true); // user confirms

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(rateInputExists("USD")).toBe(true);

    fireEvent.click(screen.getByTestId("button-remove-rate-USD"));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(rateInputExists("USD")).toBe(false);
  });

  it("keeps the rate when the confirmation is cancelled", () => {
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);
    confirmSpy.mockReturnValue(false); // user cancels

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(rateInputExists("USD")).toBe(true);

    fireEvent.click(screen.getByTestId("button-remove-rate-USD"));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(rateInputExists("USD")).toBe(true);
  });

  it("removes an unused rate immediately without prompting", () => {
    // Only USD expenses exist; THB is unreferenced.
    mockTripData = makeTripData([{ id: 1, currency: "USD" }]);

    render(<ExternalTripDetail />);
    openRatesDialog();

    expect(rateInputExists("THB")).toBe(true);

    fireEvent.click(screen.getByTestId("button-remove-rate-THB"));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(rateInputExists("THB")).toBe(false);
  });
});
