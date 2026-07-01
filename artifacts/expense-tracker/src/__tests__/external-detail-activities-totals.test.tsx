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
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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

// The actualLak the create stub assigns to a newly-added activity. Lets a test
// simulate the post-refresh query data carrying actuals for the new activity.
let mockCreatedActualLak = 0;

// Stub for createActivity.mutateAsync: appends the new activity to mockTripData
// exactly as a successful create + refetch would, so the totals row re-derives.
const mockCreateActivityMutate = vi.fn(
  async (vars: {
    tripId: number;
    data: { name: string; plannedAmount: number | null; dayNumber?: number };
  }) => {
    if (mockTripData) {
      const nextId =
        mockTripData.activities.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      mockTripData.activities.push({
        id: nextId,
        tripId: 42,
        name: vars.data.name,
        plannedAmount: vars.data.plannedAmount,
        actualLak: mockCreatedActualLak,
        dayNumber: vars.data.dayNumber ?? null,
      });
    }
    return {};
  },
);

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
      dayNumber: null as number | null,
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
    mutateAsync: mockCreateActivityMutate,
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
    mockCreatedActualLak = 0;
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

  it("re-derives the planned and actual totals after a new activity is added inline", async () => {
    mockTripData = makeTripData([
      { id: 1, name: "Transport", plannedAmount: 300_000, actualLak: 250_000 },
    ]);
    // Simulate the post-refresh query data carrying actuals for the new activity.
    mockCreatedActualLak = 150_000;

    renderDetail();

    // Baseline totals before adding anything.
    expect(screen.getByTestId("activities-total-planned").textContent).toContain(
      fmtLak(300_000),
    );
    expect(screen.getByTestId("activities-total-actual").textContent).toContain(
      fmtLak(250_000),
    );

    // Fill the inline form (name + planned amount) and submit.
    fireEvent.change(screen.getByTestId("input-new-activity-name"), {
      target: { value: "Hotel" },
    });
    fireEvent.change(screen.getByTestId("input-new-activity-amount"), {
      target: { value: "200000" },
    });
    fireEvent.click(screen.getByTestId("button-add-activity"));

    // After the create resolves and the component re-renders, both totals must
    // reflect the new activity's contribution (planned +200k, actual +150k).
    await waitFor(
      () => {
        expect(
          screen.getByTestId("activities-total-planned").textContent,
        ).toContain(fmtLak(500_000));
      },
      { timeout: 10000 },
    );
    expect(screen.getByTestId("activities-total-actual").textContent).toContain(
      fmtLak(400_000),
    );

    expect(mockCreateActivityMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 42,
        data: expect.objectContaining({ name: "Hotel", plannedAmount: 200_000 }),
      }),
    );
  });

  it("keeps the totals-over flag correct when the new activity has no plannedAmount", async () => {
    // One under-budget activity to start (actual < planned, so not over).
    mockTripData = makeTripData([
      { id: 1, name: "Transport", plannedAmount: 200_000, actualLak: 150_000 },
    ]);
    // The new activity has actuals but no plannedAmount, pushing actual > planned.
    mockCreatedActualLak = 100_000;

    renderDetail();

    // Initially under budget: the actual total is not destructive.
    const actualBefore = screen.getByTestId("activities-total-actual");
    expect((actualBefore.parentElement as HTMLElement).className).not.toContain(
      "text-destructive",
    );

    // Add an activity with a name but no planned amount.
    fireEvent.change(screen.getByTestId("input-new-activity-name"), {
      target: { value: "Tips" },
    });
    fireEvent.click(screen.getByTestId("button-add-activity"));

    // Planned total is unchanged (new activity contributes nothing planned),
    // actual total grows, and the over flag flips on once actual > planned.
    await waitFor(
      () => {
        expect(
          screen.getByTestId("activities-total-actual").textContent,
        ).toContain(fmtLak(250_000));
      },
      { timeout: 10000 },
    );

    expect(screen.getByTestId("activities-total-planned").textContent).toContain(
      fmtLak(200_000),
    );

    const actualAfter = screen.getByTestId("activities-total-actual");
    expect((actualAfter.parentElement as HTMLElement).className).toContain(
      "text-destructive",
    );

    expect(mockCreateActivityMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 42,
        data: expect.objectContaining({ name: "Tips", plannedAmount: null }),
      }),
    );
  });
});

describe("ExternalTripDetail — per-activity breakdown rendering (non-LAK base)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the converted foreign amount plus an approx-kip annotation on an individual activity row", () => {
    // baseCurrency USD with a 1 USD = 20,000 ₭ rate.
    //   planned 300,000 ₭ → USD 15
    //   actual  250,000 ₭ → USD 12.5
    mockTripData = makeTripData(
      [{ id: 1, name: "Transport", plannedAmount: 300_000, actualLak: 250_000 }],
      {
        baseCurrency: "USD",
        exchangeRates: [{ currency: "USD", rate: 20_000 }],
      },
    );

    renderDetail();

    const row = screen.getByTestId("row-activity-1");

    // Planned: USD 15 (≈ ₭300,000)
    expect(row.textContent).toContain("USD 15");
    expect(row.textContent).toContain("≈ ₭300,000");

    // Actual: USD 12.5 (≈ ₭250,000)
    expect(row.textContent).toContain("USD 12.5");
    expect(row.textContent).toContain("≈ ₭250,000");

    // It must NOT fall back to a bare kip-only amount for the foreign value.
    expect(row.textContent).not.toContain("₭300,000 ·");
  });

  it("falls back to kip on the activity row when no matching exchange rate exists", () => {
    // baseCurrency is USD but there is no USD rate, so amounts must stay in LAK
    // (showBase is false) and the page must not crash.
    mockTripData = makeTripData(
      [{ id: 1, name: "Transport", plannedAmount: 300_000, actualLak: 250_000 }],
      {
        baseCurrency: "USD",
        exchangeRates: [],
      },
    );

    renderDetail();

    const row = screen.getByTestId("row-activity-1");

    // Plain kip amounts, no foreign-currency conversion or approx-kip annotation.
    expect(row.textContent).toContain(fmtLak(300_000));
    expect(row.textContent).toContain(fmtLak(250_000));
    expect(row.textContent).not.toContain("USD");
    expect(row.textContent).not.toContain("≈");
  });
});

describe("ExternalTripDetail — individual expense row amount rendering", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeExpense(over: Record<string, unknown> = {}) {
    return {
      id: 7,
      tripId: 42,
      activityId: null,
      activityName: null,
      category: "Taxi",
      currency: "LAK",
      amountPaid: 0,
      amountLak: 200_000,
      // Within the trip range (2026-06-01 .. 2026-06-05) so it renders in a day group.
      expenseDate: "2026-06-02",
      attachments: [] as { fileType: string }[],
      ...over,
    };
  }

  it("shows the converted base-currency amount with an approx-kip annotation when the base currency is non-LAK", () => {
    // 1 USD = 20,000 ₭, expense 200,000 ₭ → USD 10.
    mockTripData = makeTripData([], {
      baseCurrency: "USD",
      exchangeRates: [{ currency: "USD", rate: 20_000 }],
    });
    mockTripData.expenses = [makeExpense({ amountLak: 200_000 })] as never;

    renderDetail();

    const amountEl = screen.getByTestId("expense-amount-7");
    expect(amountEl.textContent).toContain("USD 10");
    expect(amountEl.textContent).toContain("≈ ₭200,000");
  });

  it("falls back to a kip-only amount on the expense row when no matching exchange rate exists", () => {
    // baseCurrency is USD but there is no USD rate, so the amount stays in LAK
    // and the row must not crash.
    mockTripData = makeTripData([], {
      baseCurrency: "USD",
      exchangeRates: [],
    });
    mockTripData.expenses = [makeExpense({ amountLak: 200_000 })] as never;

    renderDetail();

    const amountEl = screen.getByTestId("expense-amount-7");
    expect(amountEl.textContent).toContain(fmtLak(200_000));
    expect(amountEl.textContent).not.toContain("USD");
    expect(amountEl.textContent).not.toContain("≈");
  });
});
