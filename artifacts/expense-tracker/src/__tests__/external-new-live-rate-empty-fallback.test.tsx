/**
 * Tests that the external new-trip form (pages/external/new.tsx) falls back to
 * static default exchange rates when the /api/exchange-rates/latest endpoint
 * returns an empty array (no exchange log entries exist yet).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The form has two code paths that rely on live rates from the exchange log:
 *
 *   1. The initial useEffect:
 *        if (!liveLogRates || liveLogRates.length === 0) return;  // ← guard
 *        // otherwise overwrite budgetRate with the live rate for the chosen currency
 *
 *   2. The onValueChange handler for the currency selector:
 *        const liveRate = liveLogRates?.find(r => r.currency === v);
 *        if (liveRate && liveRate.rate > 0) {
 *          setBudgetRate(formatThousands(String(liveRate.rate)));
 *        } else {
 *          // fall back to static DEFAULT_EXCHANGE_RATES
 *          const defaultNum = DEFAULT_EXCHANGE_RATES[v];
 *          setBudgetRate(defaultNum != null ? formatThousands(String(defaultNum)) : "");
 *        }
 *
 * When the exchange log is empty the static defaults must be shown. A future
 * refactor removing the fallback branch would leave the rate input blank and
 * block submission. These tests catch that regression.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";
import {
  DEFAULT_USD_RATE,
  DEFAULT_CNY_RATE,
  DEFAULT_VND_RATE,
} from "@/constants/exchangeRates";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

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

// Radix Select stub: each SelectItem is a clickable button that calls onValueChange.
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

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: { external: externalLo } }),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/external/trips/new", vi.fn()],
}));

const mutateAsyncSpy = vi.fn().mockResolvedValue({ id: 7 });
vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({
    mutateAsync: mutateAsyncSpy,
    isPending: false,
  }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import ExternalTripNew from "@/pages/external/new";

// ---------------------------------------------------------------------------
// Helpers — shared useQuery mock state
// ---------------------------------------------------------------------------

// We need to control what liveLogRates returns. We'll use the actual
// @tanstack/react-query but stub fetch to return the desired data.

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
  // Return empty array to simulate an exchange log that has no entries.
  useQuery: () => ({ data: [] as Array<{ currency: string; rate: number; loggedAt: string }>, isLoading: false }),
}));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ExternalTripNew — live-rate empty-array fallback to static defaults", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutateAsyncSpy.mockResolvedValue({ id: 7 });
  });

  it("pre-fills the static USD default when live rates are empty", async () => {
    render(<ExternalTripNew />);

    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByTestId("select-item-USD"));

    const rateInput = screen.getByTestId("input-budget-rate") as HTMLInputElement;
    const rateNum = Number(rateInput.value.replace(/,/g, ""));
    expect(rateNum).toBe(DEFAULT_USD_RATE);
  });

  it("pre-fills the static CNY default when live rates are empty", async () => {
    render(<ExternalTripNew />);

    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByTestId("select-item-CNY"));

    const rateInput = screen.getByTestId("input-budget-rate") as HTMLInputElement;
    const rateNum = Number(rateInput.value.replace(/,/g, ""));
    expect(rateNum).toBe(DEFAULT_CNY_RATE);
  });

  it("pre-fills the static VND default when live rates are empty", async () => {
    render(<ExternalTripNew />);

    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByTestId("select-item-VND"));

    const rateInput = screen.getByTestId("input-budget-rate") as HTMLInputElement;
    const rateNum = Number(rateInput.value.replace(/,/g, ""));
    expect(rateNum).toBeCloseTo(DEFAULT_VND_RATE, 4);
  });

  it("does NOT overwrite the budgetRate from the initial useEffect when live rates are empty", async () => {
    // The initial useEffect must bail out when liveLogRates.length === 0 and
    // leave any existing budgetRate unchanged (e.g. a user-typed value).
    render(<ExternalTripNew />);

    // Select USD so budgetRate is pre-filled with the static default.
    fireEvent.click(screen.getByTestId("select-item-USD"));
    const initialValue = (screen.getByTestId("input-budget-rate") as HTMLInputElement).value;

    // Settle effects — the useEffect with the empty-array guard must not fire.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Rate must still equal the static default, not blank.
    expect((screen.getByTestId("input-budget-rate") as HTMLInputElement).value).toBe(initialValue);
    expect(initialValue).not.toBe("");
  });
});
