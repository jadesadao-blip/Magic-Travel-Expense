/**
 * Unit tests for the ADDITIONAL CURRENCIES section on the external create-trip
 * form (artifacts/expense-tracker/src/pages/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * External plans can now be created with MULTIPLE currencies up front: besides
 * the budget (base) currency, the traveller may add extra currency rows — each
 * with its own editable kip rate — so every configured currency is offered when
 * recording expenses later. The submit payload must merge the base currency's
 * rate (when foreign) with all extra rows, and an invalid extra rate must block
 * submission (the app forbids silent 1:1 conversions).
 *
 * Covered
 *   ✓ "Add currency" appends a row pre-filled with the currency's default rate
 *   ✓ LAK base + extra USD → exchangeRates carries just the USD row
 *   ✓ foreign base + extra row → base rate first, then the extra rows
 *   ✓ an empty/invalid extra rate blocks submission with a destructive toast
 *   ✓ removing a row drops it from the form
 *   ✓ switching a row's currency reseeds that currency's default rate
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";
import { getDefaultRate } from "@workspace/currency";

vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Plus: () => null,
  Trash2: () => null,
  Loader2: () => null,
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({ children, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...p}>{children}</label>
  ),
}));

// Radix Select is portal/pointer driven; replace with a context-backed stub so
// each <SelectItem> becomes a clickable button that calls onValueChange.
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

const toastSpy = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: { external: externalLo } }),
}));

const setLocationSpy = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/external/trips/new", setLocationSpy],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));

const mutateAsyncSpy = vi.fn().mockResolvedValue({ id: 7 });
vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({
    mutateAsync: mutateAsyncSpy,
    isPending: false,
  }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

import ExternalTripNew from "@/pages/external/new";

// Extra-row select items share values with the budget-currency select; the
// extra rows render after it, so the LAST matching item belongs to the row.
function clickLastSelectItem(value: string) {
  const items = screen.getAllByTestId(`select-item-${value}`);
  fireEvent.click(items[items.length - 1]);
}

function fillBaseForm(totalCash: string) {
  fireEvent.change(screen.getByTestId("input-external-trip-name"), {
    target: { value: "Bangkok Conference" },
  });
  fireEvent.change(screen.getByTestId("input-total-cash"), {
    target: { value: totalCash },
  });
}

describe("ExternalTripNew — additional currencies at create time", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutateAsyncSpy.mockResolvedValue({ id: 7 });
  });

  it("adds a row pre-filled with the first unused currency's default rate", () => {
    render(<ExternalTripNew />);

    expect(screen.queryByTestId("input-extra-rate-0")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-add-currency"));

    // Base is LAK, so the first unused pool currency is USD (default 22,000).
    expect(screen.getByTestId("select-extra-currency-0")).toBeInTheDocument();
    expect(screen.getByTestId("input-extra-rate-0")).toHaveValue("22,000");
  });

  it("sends the extra USD rate alongside a LAK base", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("500000");
    fireEvent.click(screen.getByTestId("button-add-currency"));
    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    await vi.waitFor(() => expect(mutateAsyncSpy).toHaveBeenCalledTimes(1));
    const body = mutateAsyncSpy.mock.calls[0][0].data;
    expect(body.cashAmounts).toEqual([{ currency: "LAK", amount: 500_000 }]);
    expect(body.baseCurrency).toBeUndefined();
    expect(body.exchangeRates).toEqual([{ currency: "USD", rate: 22_000 }]);
  });

  it("puts the foreign base rate first, then the extra rows", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("100");
    fireEvent.click(screen.getByTestId("select-item-USD"));
    // USD is now the base, so the added row picks the next unused: CNY.
    fireEvent.click(screen.getByTestId("button-add-currency"));

    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    await vi.waitFor(() => expect(mutateAsyncSpy).toHaveBeenCalledTimes(1));
    const body = mutateAsyncSpy.mock.calls[0][0].data;
    expect(body.baseCurrency).toBe("USD");
    expect(body.exchangeRates).toEqual([
      { currency: "USD", rate: 22_000 },
      { currency: "CNY", rate: getDefaultRate("CNY") },
    ]);
  });

  it("blocks submission when an extra row's rate is empty", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("500000");
    fireEvent.click(screen.getByTestId("button-add-currency"));
    fireEvent.change(screen.getByTestId("input-extra-rate-0"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    expect(mutateAsyncSpy).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("removes a row when its trash button is clicked", () => {
    render(<ExternalTripNew />);
    fireEvent.click(screen.getByTestId("button-add-currency"));
    expect(screen.getByTestId("input-extra-rate-0")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-remove-extra-currency-0"));
    expect(screen.queryByTestId("input-extra-rate-0")).not.toBeInTheDocument();
  });

  it("reseeds the default rate when a row's currency is switched", () => {
    render(<ExternalTripNew />);
    fireEvent.click(screen.getByTestId("button-add-currency"));
    expect(screen.getByTestId("input-extra-rate-0")).toHaveValue("22,000");

    // Switch the row from USD to CNY — the CNY default (3,050) replaces it.
    clickLastSelectItem("CNY");
    expect(screen.getByTestId("input-extra-rate-0")).toHaveValue("3,050");
  });
});
