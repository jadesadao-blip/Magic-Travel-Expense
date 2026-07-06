/**
 * Tests for the no-saved-rate guard on the web external expense modal
 * (artifacts/expense-tracker/src/components/ExternalExpenseModal.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The modal converts a foreign amount to LAK using the trip's exchangeRates.
 * If the chosen currency has no saved rate (or its rate was just removed in the
 * editor), the form must NOT silently fall back to a 1:1 conversion — that
 * corrupts the trip's actual/remaining totals (a known failure mode elsewhere,
 * see the exchange-log-derived-currencies memory). Instead it raises an inline
 * warning, blocks the save, and only lets the expense through once the user has
 * entered a real rate by hand.
 *
 * Covered
 *   ✓ selecting a currency with no trip rate shows the warning and blocks save
 *   ✓ typing a manual rate clears the warning and lets the save through at that
 *     rate (not 1:1)
 *   ✓ a currency whose rate was removed in the editor (absent from the modal's
 *     rates) cannot be saved at 1:1
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

// ── Lucide icons: lightweight stubs ──────────────────────────────────────────

vi.mock("lucide-react", () => ({
  Camera: () => null,
  FileText: () => null,
  X: () => null,
  Save: () => null,
}));

// ── Dialog: pass-through so content renders inline (no portal) ────────────────

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div data-testid="dialog-root">{children}</div> : null,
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

// ── Form primitives: minimal pass-throughs ────────────────────────────────────

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: (props: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...props} />
  ),
}));

vi.mock("@/components/ui/textarea", () => ({
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
}));

// ── Select: render a native <select> so onValueChange is drivable ─────────────
//
// SelectTrigger/SelectValue collapse to nothing; SelectContent passes its
// option children straight through; SelectItem becomes an <option>. With
// activities=[] the modal renders only the currency Select, so the lone
// combobox in the tree is always the currency picker.

vi.mock("@/components/ui/select", () => {
  // The modal renders several Selects (day, activity, currency). Derive each
  // native <select>'s testid from its SelectTrigger child's data-testid so every
  // picker is addressable (the currency one is "select-external-currency").
  const findTestId = (children: React.ReactNode): string => {
    let id = "select";
    React.Children.forEach(children, (child) => {
      if (React.isValidElement(child)) {
        const tid = (child.props as { "data-testid"?: string })["data-testid"];
        if (tid) id = tid;
      }
    });
    return id;
  };
  return {
    Select: ({
      value,
      onValueChange,
      children,
    }: {
      value: string;
      onValueChange: (v: string) => void;
      children: React.ReactNode;
    }) => (
      <select
        data-testid={findTestId(children)}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      >
        {children}
      </select>
    ),
    SelectTrigger: () => null,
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
    }) => <option value={value}>{children}</option>,
  };
});

// ── Toast: capture calls ──────────────────────────────────────────────────────

const mockToast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

// ── react-query: stub query client ───────────────────────────────────────────

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
}));

// ── api-client-react: stub the mutations the modal uses ──────────────────────

const mockCreate = vi.fn().mockResolvedValue({});
const mockUpdate = vi.fn().mockResolvedValue({});

vi.mock("@workspace/api-client-react", () => ({
  useScanReceipt: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useRequestUploadUrl: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useCreateExternalExpense: () => ({ mutateAsync: mockCreate, isPending: false }),
  useUpdateExternalExpense: () => ({ mutateAsync: mockUpdate, isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

// ── component under test ──────────────────────────────────────────────────────

import ExternalExpenseModal from "@/components/ExternalExpenseModal";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderModal(
  exchangeRates: Array<{ currency: string; rate: number }>,
) {
  return render(
    <ExternalExpenseModal
      tripId={7}
      tripStartDate="2026-01-01"
      tripEndDate="2026-01-05"
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      exchangeRates={exchangeRates as any}
      baseCurrency="LAK"
      expense={null}
      open
      onOpenChange={vi.fn()}
    />,
  );
}

function selectCurrency(code: string) {
  fireEvent.change(screen.getByTestId("select-external-currency"), {
    target: { value: code },
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalExpenseModal — no-saved-rate guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the warning and blocks save when the currency has no trip rate", async () => {
    // The trip only has a THB rate; the user picks USD which has none.
    renderModal([{ currency: "THB", rate: 600 }]);

    fireEvent.change(screen.getByTestId("input-external-category"), {
      target: { value: "Taxi" },
    });
    selectCurrency("USD");
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "100" },
    });

    // The inline warning must appear so the 1:1 fallback is visible.
    expect(
      screen.getByTestId("text-external-rate-warning"),
    ).toBeInTheDocument();
    // The kip total currently reflects the placeholder 1:1 (100 × 1)…
    expect(screen.getByTestId("text-external-amount-lak")).toHaveTextContent(
      "₭100",
    );

    fireEvent.click(screen.getByTestId("button-external-save-expense"));

    // …but the save must be blocked and a destructive toast surfaced.
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      );
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("clears the warning and saves at the manual rate once the user enters one", async () => {
    renderModal([{ currency: "THB", rate: 600 }]);

    fireEvent.change(screen.getByTestId("input-external-category"), {
      target: { value: "Taxi" },
    });
    selectCurrency("USD");
    expect(
      screen.getByTestId("text-external-rate-warning"),
    ).toBeInTheDocument();

    // The user types a real rate by hand — warning clears.
    fireEvent.change(screen.getByTestId("input-external-rate"), {
      target: { value: "21000" },
    });
    expect(
      screen.queryByTestId("text-external-rate-warning"),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "100" },
    });

    fireEvent.click(screen.getByTestId("button-external-save-expense"));

    // The expense saves at the typed rate (21,000), never the silent 1:1.
    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });
    expect(mockCreate).toHaveBeenCalledWith({
      tripId: 7,
      data: expect.objectContaining({
        currency: "USD",
        exchangeRate: 21000,
        amountPaid: 100,
      }),
    });
  });

  it("warns and blocks save when editing an expense whose currency rate was removed", async () => {
    // The expense was recorded in THB, but the owner has since removed THB's
    // rate from the trip — the modal now receives an empty rate list. Opening
    // the expense for edit must surface the warning and block save until a real
    // rate is re-entered, never silently keep the now-unvalidated saved rate.
    const expense = {
      id: 42,
      activityId: null,
      category: "Hotel",
      expenseDate: "2026-06-20",
      amountPaid: 100,
      currency: "THB",
      exchangeRate: 600,
      remark: null,
      dayNumber: null,
      timeSlot: null,
      attachments: [],
    };
    render(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[]}
        baseCurrency="LAK"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expense={expense as any}
        open
        onOpenChange={vi.fn()}
      />,
    );

    expect(
      screen.getByTestId("text-external-rate-warning"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-external-save-expense"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      );
    });
    expect(mockUpdate).not.toHaveBeenCalled();

    // Re-entering a rate by hand clears the warning and lets the edit through.
    fireEvent.change(screen.getByTestId("input-external-rate"), {
      target: { value: "21000" },
    });
    expect(
      screen.queryByTestId("text-external-rate-warning"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-external-save-expense"));

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledTimes(1);
    });
    expect(mockUpdate).toHaveBeenCalledWith({
      expenseId: 42,
      data: expect.objectContaining({ currency: "THB", exchangeRate: 21000 }),
    });
  });

  it("does not warn when editing an expense whose currency rate still exists", async () => {
    const expense = {
      id: 43,
      activityId: null,
      category: "Hotel",
      expenseDate: "2026-06-20",
      amountPaid: 100,
      currency: "THB",
      exchangeRate: 600,
      remark: null,
      dayNumber: null,
      timeSlot: null,
      attachments: [],
    };
    render(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 600 }]}
        baseCurrency="LAK"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expense={expense as any}
        open
        onOpenChange={vi.fn()}
      />,
    );

    expect(
      screen.queryByTestId("text-external-rate-warning"),
    ).not.toBeInTheDocument();
  });

  it("does not let an expense save at 1:1 when its rate was removed in the editor", async () => {
    // Models the post-removal state: the editor deleted THB's rate, so the
    // modal now receives an empty rate list. Picking THB must NOT slip through
    // at the 1:1 placeholder. (That the editor's saved rates actually reach the
    // modal is proven by external-detail-rate-propagation.test.tsx.)
    renderModal([]);

    fireEvent.change(screen.getByTestId("input-external-category"), {
      target: { value: "Hotel" },
    });
    selectCurrency("THB");
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "100" },
    });

    expect(
      screen.getByTestId("text-external-rate-warning"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-external-save-expense"));

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      );
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
