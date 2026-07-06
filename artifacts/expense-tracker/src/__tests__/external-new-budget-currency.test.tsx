/**
 * Unit tests for the per-activity BUDGET CURRENCY selector on the external
 * create-trip form (artifacts/expense-tracker/src/pages/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * External users plan activity budgets that may be quoted in a foreign currency
 * (USD/CNY/VND), but the trip's stored/displayed totals stay in Kip (LAK). The
 * form therefore converts each foreign budget to LAK at submit time using the
 * rate the user provides, and seeds that rate onto the trip. A missing/invalid
 * rate must block submission (the app forbids silent 1:1 conversions).
 *
 * Covered
 *   ✓ LAK (default): amount stored as-is, no exchangeRates sent
 *   ✓ foreign currency: amount × rate stored as LAK, rate seeded on the trip
 *   ✓ foreign currency with a budget but no valid rate: submission blocked
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";
import { DESTINATION_LIST } from "@/constants/destinations";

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

function fillBaseForm(activityAmount: string) {
  fireEvent.change(screen.getByTestId("input-external-trip-name"), {
    target: { value: "Bangkok Conference" },
  });
  fireEvent.change(screen.getByTestId("input-activity-name-0"), {
    target: { value: "Hotel" },
  });
  fireEvent.change(screen.getByTestId("input-activity-amount-0"), {
    target: { value: activityAmount },
  });
}

describe("ExternalTripNew — budget currency selector", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutateAsyncSpy.mockResolvedValue({ id: 7 });
  });

  it("stores LAK budgets as-is and sends no exchangeRates", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("500000");
    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    await vi.waitFor(() => expect(mutateAsyncSpy).toHaveBeenCalledTimes(1));
    const body = mutateAsyncSpy.mock.calls[0][0].data;
    expect(body.activities[0].plannedAmount).toBe(500000);
    expect(body.exchangeRates).toBeUndefined();
  });

  it("converts a foreign budget to LAK and seeds the trip rate", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("100");
    fireEvent.click(screen.getByTestId("select-item-USD"));
    fireEvent.change(screen.getByTestId("input-budget-rate"), {
      target: { value: "20000" },
    });
    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    await vi.waitFor(() => expect(mutateAsyncSpy).toHaveBeenCalledTimes(1));
    const body = mutateAsyncSpy.mock.calls[0][0].data;
    expect(body.activities[0].plannedAmount).toBe(2_000_000);
    expect(body.exchangeRates).toEqual([{ currency: "USD", rate: 20000 }]);
  });

  it("blocks submission when a foreign budget has no valid rate", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("100");
    fireEvent.click(screen.getByTestId("select-item-USD"));
    // clear the pre-filled default so no valid rate remains
    fireEvent.change(screen.getByTestId("input-budget-rate"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    expect(mutateAsyncSpy).not.toHaveBeenCalled();
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("pre-fills 22,000 when USD is selected", () => {
    render(<ExternalTripNew />);
    fireEvent.click(screen.getByTestId("select-item-USD"));
    expect(screen.getByTestId("input-budget-rate")).toHaveValue("22,000");
  });

  it("pre-fills 3,050 when CNY is selected", () => {
    render(<ExternalTripNew />);
    fireEvent.click(screen.getByTestId("select-item-CNY"));
    expect(screen.getByTestId("input-budget-rate")).toHaveValue("3,050");
  });

  it("pre-fills 0.87 when the destination (Vietnam) adds VND", () => {
    render(<ExternalTripNew />);
    // VND is not a base currency; it only appears once Vietnam is the destination.
    const vietnam = DESTINATION_LIST.find((d) => d.code === "VN")!.label;
    fireEvent.click(screen.getByTestId(`select-item-${vietnam}`));
    fireEvent.click(screen.getByTestId("select-item-VND"));
    expect(screen.getByTestId("input-budget-rate")).toHaveValue("0.87");
  });

  it("clears the rate field when switching back to LAK", () => {
    render(<ExternalTripNew />);
    fireEvent.click(screen.getByTestId("select-item-USD"));
    expect(screen.getByTestId("input-budget-rate")).toHaveValue("22,000");
    fireEvent.click(screen.getByTestId("select-item-LAK"));
    expect(screen.queryByTestId("input-budget-rate")).not.toBeInTheDocument();
  });

  it("formats the activity amount with commas on blur", () => {
    render(<ExternalTripNew />);
    const amountInput = screen.getByTestId("input-activity-amount-0");
    fireEvent.change(amountInput, { target: { value: "20000" } });
    fireEvent.blur(amountInput);
    expect(amountInput).toHaveValue("20,000");
  });

  it("formats the rate field with commas on blur", () => {
    render(<ExternalTripNew />);
    fireEvent.click(screen.getByTestId("select-item-USD"));
    const rateInput = screen.getByTestId("input-budget-rate");
    fireEvent.change(rateInput, { target: { value: "23000" } });
    fireEvent.blur(rateInput);
    expect(rateInput).toHaveValue("23,000");
  });

  it("submits correctly using the pre-filled USD default rate", async () => {
    render(<ExternalTripNew />);
    fillBaseForm("1");
    fireEvent.click(screen.getByTestId("select-item-USD"));
    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    await vi.waitFor(() => expect(mutateAsyncSpy).toHaveBeenCalledTimes(1));
    const body = mutateAsyncSpy.mock.calls[0][0].data;
    expect(body.activities[0].plannedAmount).toBe(22000);
    expect(body.exchangeRates).toEqual([{ currency: "USD", rate: 22000 }]);
  });
});
