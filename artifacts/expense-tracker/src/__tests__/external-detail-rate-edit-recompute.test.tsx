/**
 * Regression test for the "derive foreign display from the stored rate" contract
 * on the External plan detail page (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * Every amount on an External plan is stored in LAK (kip). When the plan's base
 * currency is a foreign currency (e.g. USD), the page shows the foreign figure by
 * dividing the stored kip value by the base-currency rate:
 *
 *     foreignShown = storedLak / baseRate
 *
 * This means the base rate is a *display lens*, not a stored amount. If a traveler
 * edits that rate mid-trip (after budgets/cash were entered), the foreign figures
 * they see MUST shift, while the underlying kip totals — the source of truth —
 * stay exactly the same. That is the intended, correct behavior.
 *
 * Nothing asserted what a user actually sees after a base-rate edit, so a future
 * refactor could silently break this contract (e.g. by storing the foreign amount
 * instead of deriving it, or by leaving the kip line coupled to the rate). This
 * test pins the contract down.
 *
 * Strategy
 * --------
 * `useGetExternalTrip` is backed by a mutable store (same pattern as
 * external-detail-rate-propagation.test.tsx). Saving the edited rate writes it
 * into the store (mimicking the server persist) and the mocked invalidateQueries
 * bumps a render so the page re-reads fresh trip data. We then read the header
 * planned total and assert:
 *   - the FOREIGN figure recomputes to storedLak / newRate
 *   - the KIP equivalent line is unchanged (still the stored LAK total)
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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

// invalidateQueries triggers a re-render so the page re-reads the mutable store,
// mimicking the query refetch that runs after a successful save.
let bumpRender: (() => void) | null = null;
const mockInvalidateQueries = vi.fn(async () => {
  bumpRender?.();
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

// ── Mutable trip store: USD-base plan with a foreign base rate ────────────────
//
// plannedTotal is FIXED at 52,800,000 kip — the stored source of truth. The USD
// base rate is a display lens the traveler can edit.

const tripStore: { baseRate: number } = { baseRate: 16_500 };

const mockUpdateTrip = vi.fn(
  async ({ data }: { data: { exchangeRates: Array<{ currency: string; rate: number }> } }) => {
    const usd = data.exchangeRates.find((r) => r.currency === "USD");
    if (usd) tripStore.baseRate = usd.rate;
    return {};
  },
);

function currentTripData() {
  return {
    trip: {
      id: 42,
      tripName: "Bangkok Plan",
      destination: "Bangkok",
      startDate: "2026-04-01",
      endDate: "2026-04-05",
      baseCurrency: "USD",
      exchangeRates: [{ currency: "USD", rate: tripStore.baseRate }],
      totalCash: 33_000_000,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [],
    expenses: [],
    summary: {
      // 52,800,000 kip stays constant regardless of the display rate.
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
  useGetExternalTrip: () => {
    const [, force] = React.useState(0);
    bumpRender = () => force((n) => n + 1);
    return {
      data: currentTripData(),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  useCreateExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  useUpdateExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({ mutateAsync: mockUpdateTrip, isPending: false }),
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

describe("ExternalTripDetail — foreign display recomputes when the base rate is edited", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bumpRender = null;
    tripStore.baseRate = 16_500;
  });

  it("recomputes the foreign header total from the new rate while the kip total stays fixed", async () => {
    render(<ExternalTripDetail />);

    // Baseline: 52,800,000 / 16,500 = 3,200 USD, kip line shows the stored total.
    expect(screen.getByTestId("text-planned-total").textContent).toContain("USD");
    expect(screen.getByTestId("text-planned-total").textContent).toContain("3,200");
    expect(screen.getByTestId("text-planned-total-kip").textContent).toContain("52,800,000");

    // Traveler edits the USD base rate 16,500 → 13,200 mid-trip.
    fireEvent.click(screen.getByTestId("button-edit-trip"));
    fireEvent.click(screen.getByTestId("button-edit-plan"));
    fireEvent.change(screen.getByTestId("input-rate-USD"), {
      target: { value: "13200" },
    });
    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() => {
      expect(mockUpdateTrip).toHaveBeenCalled();
      expect(mockInvalidateQueries).toHaveBeenCalled();
    });

    // Foreign figure recomputes: 52,800,000 / 13,200 = 4,000 USD ...
    await waitFor(() => {
      expect(screen.getByTestId("text-planned-total").textContent).toContain("4,000");
    });
    // ... and it is no longer the old 3,200 figure.
    expect(screen.getByTestId("text-planned-total").textContent).not.toContain("3,200");

    // The kip total — the stored source of truth — is unchanged.
    expect(screen.getByTestId("text-planned-total-kip").textContent).toContain("52,800,000");
  });

  it("keeps the stored kip totals identical before and after the rate edit", async () => {
    render(<ExternalTripDetail />);

    const kipBefore = screen.getByTestId("text-planned-total-kip").textContent;

    fireEvent.click(screen.getByTestId("button-edit-trip"));
    fireEvent.click(screen.getByTestId("button-edit-plan"));
    fireEvent.change(screen.getByTestId("input-rate-USD"), {
      target: { value: "10000" },
    });
    fireEvent.click(screen.getByTestId("button-save-plan"));

    // 52,800,000 / 10,000 = 5,280 USD
    await waitFor(() => {
      expect(screen.getByTestId("text-planned-total").textContent).toContain("5,280");
    });

    const kipAfter = screen.getByTestId("text-planned-total-kip").textContent;
    expect(kipAfter).toBe(kipBefore);
  });
});
