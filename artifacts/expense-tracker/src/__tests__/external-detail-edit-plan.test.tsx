/**
 * Unit tests for the merged EDIT-PLAN flow on the external trip detail page
 * (artifacts/expense-tracker/src/pages/external/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The detail header's old ⋮ dropdown + separate "Exchange rates" button were
 * replaced by a single labeled "Edit" button that opens an Edit/Delete chooser.
 * "Edit plan" then opens one merged dialog: name, destination picker, dates,
 * total cash (in the trip's base currency) and the editable exchange-rate list.
 * Saving must send ONLY the fields the user actually changed (a partial PATCH)
 * so untouched values are never restated server-side.
 *
 * Covered
 *   ✓ Edit button opens the chooser with "Edit plan" and "Delete" options
 *   ✓ chooser → edit-plan dialog opens prefilled (name, cash suffix, rates)
 *   ✓ changing the destination sends only { destination }
 *   ✓ switching to domestic + picking a province sends the province
 *   ✓ changing total cash sends only { cashAmounts } (per-currency rows)
 *   ✓ saving with no changes performs no PATCH and just closes the dialog
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { DESTINATION_LIST } from "@/constants/destinations";
import { LAO_PROVINCES } from "@/constants/laoProvinces";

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

// ── Select: context-backed stub so each item is a clickable button ───────────

vi.mock("@/components/ui/select", () => {
  const Ctx = React.createContext<{ onValueChange: (v: string) => void }>({
    onValueChange: () => {},
  });
  return {
    Select: ({
      onValueChange,
      children,
    }: {
      value: string;
      onValueChange: (v: string) => void;
      children: React.ReactNode;
    }) => <Ctx.Provider value={{ onValueChange }}>{children}</Ctx.Provider>,
    SelectTrigger: ({
      children,
      ...p
    }: React.HTMLAttributes<HTMLDivElement>) => <div {...p}>{children}</div>,
    SelectValue: () => null,
    SelectContent: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    SelectItem: ({
      value,
      children,
    }: {
      value: string;
      children: React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button
          type="button"
          data-testid={`select-item-${value}`}
          onClick={() => ctx.onValueChange(value)}
        >
          {children}
        </button>
      );
    },
  };
});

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
    ...p
  }: {
    children: React.ReactNode;
    className?: string;
    "data-testid"?: string;
  }) => <div data-testid={p["data-testid"]}>{children}</div>,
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

// ── Heavy children not exercised here ─────────────────────────────────────────

vi.mock("@/components/ExternalExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExternalShareDialog", () => ({ default: () => null }));

// ── Toast: stub ───────────────────────────────────────────────────────────────

const toastSpy = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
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

// ── api-client-react: controlled trip data + PATCH capture ───────────────────

const ORIGINAL_DEST = DESTINATION_LIST[0].label;
const NEW_DEST = DESTINATION_LIST[1].label;

let mockTripData: ReturnType<typeof makeTripData> | null = null;
const updateTripSpy = vi.fn().mockResolvedValue({});

function makeTripData(overrides: Record<string, unknown> = {}) {
  return {
    trip: {
      id: 42,
      tripName: "Bangkok Conference",
      destination: ORIGINAL_DEST,
      startDate: "2026-05-01",
      endDate: "2026-05-05",
      baseCurrency: "LAK",
      exchangeRates: [
        { currency: "USD", rate: 20_000 },
        { currency: "THB", rate: 580 },
      ],
      totalCash: null,
      permission: "OWNER",
      isOwner: true,
      ...overrides,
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
    mutateAsync: updateTripSpy,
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

function openEditPlanDialog() {
  fireEvent.click(screen.getByTestId("button-edit-trip"));
  fireEvent.click(screen.getByTestId("button-edit-plan"));
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — Edit chooser + merged edit-plan dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateTripSpy.mockResolvedValue({});
    mockTripData = makeTripData();
  });

  it("opens the Edit/Delete chooser from the header Edit button", () => {
    render(<ExternalTripDetail />);

    expect(screen.queryByTestId("dialog-edit-chooser")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-edit-trip"));

    expect(screen.getByTestId("dialog-edit-chooser")).toBeInTheDocument();
    expect(screen.getByTestId("button-edit-plan")).toBeInTheDocument();
    expect(screen.getByTestId("button-delete-trip")).toBeInTheDocument();
  });

  it("opens the merged edit-plan dialog prefilled from the chooser", () => {
    render(<ExternalTripDetail />);
    openEditPlanDialog();

    expect(screen.getByTestId("dialog-edit-plan")).toBeInTheDocument();
    // Chooser closed once the edit dialog is opened.
    expect(screen.queryByTestId("dialog-edit-chooser")).not.toBeInTheDocument();

    expect(screen.getByTestId("input-edit-plan-name")).toHaveValue(
      "Bangkok Conference",
    );
    expect(screen.getByTestId("input-edit-plan-start")).toHaveValue("2026-05-01");
    expect(screen.getByTestId("input-edit-plan-end")).toHaveValue("2026-05-05");
    // No stored cash → the field starts empty.
    expect(screen.getByTestId("input-edit-total-cash")).toHaveValue("");
    // Existing rates are editable inline.
    expect(screen.getByTestId("input-rate-USD")).toHaveValue("20000");
    expect(screen.getByTestId("input-rate-THB")).toHaveValue("580");
  });

  it("sends only { destination } when just the destination changes", async () => {
    render(<ExternalTripDetail />);
    openEditPlanDialog();

    fireEvent.click(screen.getByTestId(`select-item-${NEW_DEST}`));
    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() => expect(updateTripSpy).toHaveBeenCalledTimes(1));
    expect(updateTripSpy.mock.calls[0][0]).toEqual({
      tripId: 42,
      data: { destination: NEW_DEST },
    });
  });

  it("switches to domestic and sends the picked province as the destination", async () => {
    render(<ExternalTripDetail />);
    openEditPlanDialog();

    // Province picker is hidden while an international country is selected.
    expect(screen.queryByTestId("select-edit-province")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("select-item-__DOMESTIC__"));
    expect(screen.getByTestId("select-edit-province")).toBeInTheDocument();

    const province = LAO_PROVINCES[2];
    fireEvent.click(screen.getByTestId(`select-item-${province}`));
    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() => expect(updateTripSpy).toHaveBeenCalledTimes(1));
    expect(updateTripSpy.mock.calls[0][0]).toEqual({
      tripId: 42,
      data: { destination: province },
    });
  });

  it("sends only { cashAmounts } when just the cash figure changes (LAK base)", async () => {
    render(<ExternalTripDetail />);
    openEditPlanDialog();

    fireEvent.change(screen.getByTestId("input-edit-total-cash"), {
      target: { value: "750000" },
    });
    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() => expect(updateTripSpy).toHaveBeenCalledTimes(1));
    expect(updateTripSpy.mock.calls[0][0]).toEqual({
      tripId: 42,
      data: { cashAmounts: [{ currency: "LAK", amount: 750_000 }] },
    });
  });

  it("performs no PATCH and closes the dialog when nothing changed", async () => {
    render(<ExternalTripDetail />);
    openEditPlanDialog();

    fireEvent.click(screen.getByTestId("button-save-plan"));

    await waitFor(() =>
      expect(screen.queryByTestId("dialog-edit-plan")).not.toBeInTheDocument(),
    );
    expect(updateTripSpy).not.toHaveBeenCalled();
  });
});
