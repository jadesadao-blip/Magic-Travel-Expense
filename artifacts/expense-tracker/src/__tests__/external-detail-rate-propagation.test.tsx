/**
 * Regression test for rate propagation on the external trip detail page
 * (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * Saving new exchange rates calls `updateTrip.mutateAsync(...)` then invalidates
 * the trip query. The refetched trip carries the new rates, and the page hands
 * them straight to <ExternalExpenseModal exchangeRates={trip.exchangeRates} />.
 * If that wiring breaks, the expense form would keep converting foreign
 * currency at the stale rate until a full page reload. Nothing verified that
 * the modal actually receives the refreshed rates after a save + invalidation.
 *
 * Strategy
 * --------
 * `useGetExternalTrip` is backed by a mutable store. The `updateTrip` mutation
 * spy writes the saved rates into the store (mimicking the server persist) and
 * the mocked `invalidateQueries` forces a re-render via a bumped state hook so
 * the page re-reads fresh trip data. ExternalExpenseModal is mocked to record
 * the props it receives; we assert the latest captured `exchangeRates` reflect
 * the just-saved values.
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

// ── Dialog: pass-through so content renders inline (no portal) ────────────────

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

// ── Input: simple <input> pass-through ────────────────────────────────────────

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

// ── ExternalExpenseModal: record the props it receives ────────────────────────

const modalProps: Array<Record<string, unknown>> = [];

vi.mock("@/components/ExternalExpenseModal", () => ({
  default: (props: Record<string, unknown>) => {
    modalProps.push(props);
    return null;
  },
}));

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

// ── react-query: invalidateQueries triggers a re-render of the page ──────────
//
// The real queryClient.invalidateQueries refetches the trip, which re-renders
// the page with fresh data. Here we mutate a render-bumping callback registered
// by the page mock below so the next render re-reads the mutable store.

let bumpRender: (() => void) | null = null;
const mockInvalidateQueries = vi.fn(async () => {
  bumpRender?.();
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

// ── api-client-react: trip data backed by a mutable store ────────────────────

const tripStore: {
  exchangeRates: Array<{ currency: string; rate: number }>;
} = {
  exchangeRates: [
    { currency: "USD", rate: 20_000 },
    { currency: "THB", rate: 580 },
  ],
};

const mockUpdateTrip = vi.fn(
  async ({ data }: { data: { exchangeRates: typeof tripStore.exchangeRates } }) => {
    tripStore.exchangeRates = data.exchangeRates;
    return {};
  },
);

function currentTripData() {
  return {
    trip: {
      id: 42,
      tripName: "Bangkok Conference",
      destination: "Bangkok",
      startDate: "2026-05-01",
      endDate: "2026-05-05",
      baseCurrency: "LAK",
      exchangeRates: tripStore.exchangeRates,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [],
    expenses: [],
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
  useGetExternalTrip: () => {
    // A state bump forces this hook to re-read the mutable store, mimicking the
    // query refetch that runs after invalidation.
    const [, force] = React.useState(0);
    bumpRender = () => force((n) => n + 1);
    return {
      data: currentTripData(),
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    };
  },
  useCreateExternalActivity: () => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({
    mutateAsync: mockUpdateTrip,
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

function latestModalRates(): Array<{ currency: string; rate: number }> {
  return modalProps[modalProps.length - 1].exchangeRates as Array<{
    currency: string;
    rate: number;
  }>;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — refreshed rates reach ExternalExpenseModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    modalProps.length = 0;
    bumpRender = null;
    tripStore.exchangeRates = [
      { currency: "USD", rate: 20_000 },
      { currency: "THB", rate: 580 },
    ];
  });

  it("hands the edited rate to the modal after a save + query invalidation", async () => {
    render(<ExternalTripDetail />);

    // Initially the modal receives the original USD rate.
    expect(latestModalRates().find((r) => r.currency === "USD")?.rate).toBe(
      20_000,
    );

    // Open the edit-plan dialog (header Edit → chooser → Edit plan) and bump
    // USD 20,000 → 21,500.
    fireEvent.click(screen.getByTestId("button-edit-trip"));
    fireEvent.click(screen.getByTestId("button-edit-plan"));
    const usdInput = screen.getByDisplayValue("20000");
    fireEvent.change(usdInput, { target: { value: "21500" } });

    // Save — persists to the store and invalidates (re-render with fresh data).
    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() => {
      expect(mockUpdateTrip).toHaveBeenCalled();
      expect(mockInvalidateQueries).toHaveBeenCalled();
    });

    // The modal must now receive the refreshed rate — not the stale 20,000.
    await waitFor(() => {
      expect(latestModalRates().find((r) => r.currency === "USD")?.rate).toBe(
        21_500,
      );
    });
  });

  it("hands a newly added currency to the modal after a save", async () => {
    render(<ExternalTripDetail />);

    fireEvent.click(screen.getByTestId("button-edit-trip"));
    fireEvent.click(screen.getByTestId("button-edit-plan"));

    fireEvent.change(screen.getByTestId("input-new-rate-currency"), {
      target: { value: "EUR" },
    });
    fireEvent.change(screen.getByTestId("input-new-rate-value"), {
      target: { value: "22000" },
    });
    fireEvent.click(screen.getByTestId("button-add-rate"));

    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() => {
      expect(latestModalRates()).toEqual(
        expect.arrayContaining([{ currency: "EUR", rate: 22_000 }]),
      );
    });
  });
});
