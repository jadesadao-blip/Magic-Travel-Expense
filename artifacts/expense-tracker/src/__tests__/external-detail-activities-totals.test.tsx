/**
 * Unit tests for the activities totals row in the external trip detail page
 * (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The activities section renders a totals row that derives planned and actual
 * sums from the live activity list.  Nothing was verifying:
 *   (a) the totals row shows the correct planned/actual sums
 *   (b) the planned column is hidden when no activity has a plannedAmount
 *   (c) the actual total gets the destructive colour when actual > planned
 *   (d) the totals row is absent altogether when the trip has no activities
 *
 * Covered
 *   ✓ totals row shows correct planned sum when some activities have plannedAmount set
 *   ✓ planned column is absent when no activities have a plannedAmount
 *   ✓ actual total turns destructive when it exceeds the planned total
 *   ✓ totals row is absent when the trip has no activities
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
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

// ── ExternalExpenseModal: not needed for these tests ──────────────────────────

vi.mock("@/components/ExternalExpenseModal", () => ({ default: () => null }));

// ── Toast: stub ───────────────────────────────────────────────────────────────

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

// ── wouter: stub route + location ────────────────────────────────────────────

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/external/trips/42", vi.fn()],
}));

// ── react-query: stub queryClient ────────────────────────────────────────────

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
}));

// ── api-client-react: controlled trip data ───────────────────────────────────

type ActivityInput = {
  id: number;
  name: string;
  plannedAmount: number | null;
  actualLak: number;
};

let mockTripData: ReturnType<typeof makeTripData> | null = null;

type TripOverrides = {
  baseCurrency?: string;
  exchangeRates?: { currency: string; rate: number }[];
};

function makeTripData(activities: ActivityInput[], overrides: TripOverrides = {}) {
  const totalPlanned = activities.reduce((s, a) => s + (a.plannedAmount ?? 0), 0);
  const totalActual = activities.reduce((s, a) => s + a.actualLak, 0);
  return {
    trip: {
      id: 42,
      tripName: "Hanoi Workshop",
      destination: "Hanoi",
      startDate: "2026-06-01",
      endDate: "2026-06-05",
      baseCurrency: overrides.baseCurrency ?? "LAK",
      isOwner: false,
      permission: "EDIT",
      exchangeRates: overrides.exchangeRates ?? [],
    },
    activities: activities.map((a) => ({
      id: a.id,
      tripId: 42,
      name: a.name,
      plannedAmount: a.plannedAmount,
      actualLak: a.actualLak,
      dayNumber: null,
    })),
    expenses: [],
    summary: {
      plannedTotal: totalPlanned,
      actualTotal: totalActual,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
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

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en")}`;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — activities totals row", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the correct planned and actual sums when some activities have plannedAmount set", () => {
    mockTripData = makeTripData([
      { id: 1, name: "Transport", plannedAmount: 300_000, actualLak: 250_000 },
      { id: 2, name: "Hotel",     plannedAmount: 200_000, actualLak: 180_000 },
    ]);

    renderDetail();

    expect(screen.getByTestId("activities-totals-row")).toBeInTheDocument();

    const plannedEl = screen.getByTestId("activities-total-planned");
    expect(plannedEl.textContent).toContain(fmtLak(500_000));

    const actualEl = screen.getByTestId("activities-total-actual");
    expect(actualEl.textContent).toContain(fmtLak(430_000));
  });

  it("hides the planned column when no activities have a plannedAmount", () => {
    mockTripData = makeTripData([
      { id: 1, name: "Transport", plannedAmount: null, actualLak: 250_000 },
      { id: 2, name: "Meals",     plannedAmount: null, actualLak: 100_000 },
    ]);

    renderDetail();

    // Totals row must still appear (there are activities)
    expect(screen.getByTestId("activities-totals-row")).toBeInTheDocument();

    // But the planned column must be absent
    expect(screen.queryByTestId("activities-total-planned")).not.toBeInTheDocument();

    // Actual total is still shown
    const actualEl = screen.getByTestId("activities-total-actual");
    expect(actualEl.textContent).toContain(fmtLak(350_000));
  });

  it("applies a destructive colour to the actual total when it exceeds the planned total", () => {
    mockTripData = makeTripData([
      { id: 1, name: "Transport", plannedAmount: 200_000, actualLak: 350_000 },
    ]);

    renderDetail();

    const actualEl = screen.getByTestId("activities-total-actual");

    // The wrapping span gains "text-destructive" when actual > planned
    const wrapperSpan = actualEl.parentElement as HTMLElement;
    expect(wrapperSpan.className).toContain("text-destructive");
  });

  it("is absent when the trip has no activities", () => {
    mockTripData = makeTripData([]);

    renderDetail();

    expect(screen.queryByTestId("activities-totals-row")).not.toBeInTheDocument();
  });

  it("shows foreign-currency totals plus an approx-kip annotation when the base currency is non-LAK", () => {
    // baseCurrency USD with a 1 USD = 20,000 ₭ rate.
    //   planned 500,000 ₭ → USD 25
    //   actual  430,000 ₭ → USD 21.5
    mockTripData = makeTripData(
      [
        { id: 1, name: "Transport", plannedAmount: 300_000, actualLak: 250_000 },
        { id: 2, name: "Hotel",     plannedAmount: 200_000, actualLak: 180_000 },
      ],
      {
        baseCurrency: "USD",
        exchangeRates: [{ currency: "USD", rate: 20_000 }],
      },
    );

    renderDetail();

    const plannedEl = screen.getByTestId("activities-total-planned");
    expect(plannedEl.textContent).toContain("USD 25");
    expect(plannedEl.textContent).toContain("≈ ₭500,000");

    const actualEl = screen.getByTestId("activities-total-actual");
    expect(actualEl.textContent).toContain("USD 21.5");
    expect(actualEl.textContent).toContain("≈ ₭430,000");
  });
});
