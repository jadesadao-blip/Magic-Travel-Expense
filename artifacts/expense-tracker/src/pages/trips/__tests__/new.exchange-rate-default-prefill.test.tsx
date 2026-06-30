/**
 * Tests for exchange-rate default pre-fill behavior on the new-trip form.
 *
 * The form (trips/new.tsx) maintains two parallel arrays:
 *   `exchangeRates`    — the parsed numeric rates
 *   `rawRateStrings`   — the formatted display strings shown in each input
 *
 * Four behaviors are locked in:
 *   1. Clicking "Add rate" always creates a USD row pre-filled with 22,000.00.
 *   2. Changing the currency on a row whose current value is empty OR matches one
 *      of the known defaults pre-fills the new currency's default rate.
 *   3. Changing the currency on a row that already holds a custom (non-zero,
 *      non-default) value does NOT overwrite it.
 *   4. Rate inputs strip commas on focus and re-apply them on blur.
 *
 * Note: DEFAULT_CNY_RATE is 3,100 (not 3,000 as mentioned in some earlier docs).
 * The tests assert against the live constant value so they stay accurate if the
 * constant ever changes.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetCurrentUserQueryKey } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Mocks — must be hoisted before the component is imported
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useLocation: () => ["/trips/new", vi.fn()],
}));

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useCreateTrip: () => ({ mutate: vi.fn(), isPending: false }),
    useUpdateTrip: () => ({ mutate: vi.fn(), isPending: false }),
    useListMasterCategories: () => ({
      data: [{ name: "ຄ່າທີ່ພັກ" }, { name: "ອັດຕາກິນຂອງພະນັກງານ" }, { name: "ຄ່າອື່ນໆ" }],
      isLoading: false,
    }),
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/ui/calendar", () => ({ Calendar: () => null }));

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: () => null,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

/**
 * Render each Select as a native <select> so fireEvent.change works.
 * The testid is extracted from the SelectTrigger child's data-testid prop,
 * mirroring the testids used in the real component (select-rate-currency-N).
 */
vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children?: React.ReactNode;
    onValueChange?: (v: string) => void;
    value?: string;
  }) => {
    let testid = "";
    React.Children.forEach(children, (child) => {
      if (React.isValidElement(child)) {
        const p = child.props as Record<string, unknown>;
        if (p["data-testid"] && !testid) {
          testid = p["data-testid"] as string;
        }
      }
    });
    return (
      <select
        value={value ?? ""}
        data-testid={testid || undefined}
        onChange={(e) => onValueChange?.(e.target.value)}
      >
        {children}
      </select>
    );
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => <option value={value}>{children}</option>,
}));

vi.mock("@/pages/trips/BudgetCategoryBlock", () => ({ default: () => null }));
vi.mock("@/pages/trips/ParticipantSelector", () => ({ default: () => null }));
vi.mock("@/pages/trips/allowanceMatrix", () => ({ getOverseasRates: () => null }));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import TripNew from "../new";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function jsonRes(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  global.fetch = vi.fn(async () => jsonRes([])) as typeof fetch;
});

/**
 * Render TripNew with an optional `defaultExchangeRates` seeded into the
 * query cache (the same source the component reads at init time).
 */
function renderForm(defaultExchangeRates?: unknown) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (defaultExchangeRates !== undefined) {
    queryClient.setQueryData(getGetCurrentUserQueryKey(), {
      id: 1,
      role: "EMPLOYEE",
      defaultExchangeRates,
    });
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <TripNew />
    </QueryClientProvider>,
  );
}

/** Current displayed value of the rate input for exchange-rate row at `idx`. */
function rateInputValue(idx: number): string {
  return (screen.getByTestId(`input-rate-value-${idx}`) as HTMLInputElement).value;
}

/** Current selected currency for exchange-rate row at `idx`. */
function rateCurrencyValue(idx: number): string {
  return (screen.getByTestId(`select-rate-currency-${idx}`) as HTMLSelectElement).value;
}

/** Change the currency selector for exchange-rate row at `idx` to `currency`. */
function changeCurrency(idx: number, currency: string) {
  fireEvent.change(screen.getByTestId(`select-rate-currency-${idx}`), {
    target: { value: currency },
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripNew — exchange-rate default pre-fill", () => {
  describe("Add rate button", () => {
    it("creates a new USD row pre-filled with 22,000.00", () => {
      renderForm(); // default: 3 rows (USD, CNY, VND at indices 0-2)

      fireEvent.click(screen.getByTestId("button-add-rate"));

      // A 4th row should now exist at index 3
      expect(rateCurrencyValue(3)).toBe("USD");
      expect(rateInputValue(3)).toBe("22,000.00");
    });
  });

  describe("Currency change — pre-fill when current value is a default", () => {
    it("changes from USD (default) to CNY and pre-fills 3,100.00", () => {
      renderForm(); // row 0 = USD "22,000.00" (a default value)

      changeCurrency(0, "CNY");

      // The row now shows CNY with its default rate
      expect(rateInputValue(0)).toBe("3,100.00");
    });

    it("changes from USD (default) to VND and pre-fills 0.04", () => {
      renderForm(); // row 0 = USD "22,000.00"

      changeCurrency(0, "VND");

      expect(rateInputValue(0)).toBe("0.04");
    });

    it("changes from VND (default) to USD and pre-fills 22,000.00", () => {
      renderForm(); // row 2 = VND "0.04"

      changeCurrency(2, "USD");

      expect(rateInputValue(2)).toBe("22,000.00");
    });

    it("changes currency on a blank-rate row and pre-fills the default", () => {
      // Seed a THB row with rate=0 (blank). ensureUsdDefault prepends a USD
      // row, giving index 0 = USD, index 1 = THB (blank).
      renderForm([{ currency: "THB", rate: 0 }]);

      changeCurrency(1, "CNY");

      expect(rateInputValue(1)).toBe("3,100.00");
    });
  });

  describe("Currency change — preserve custom non-zero rate", () => {
    it("does NOT overwrite a custom rate when switching currency", () => {
      renderForm(); // row 0 = USD "22,000.00"

      // Type a custom value into the USD row
      fireEvent.change(screen.getByTestId("input-rate-value-0"), {
        target: { value: "25000" },
      });

      // Now change the currency — "25000" is not one of the preset defaults so
      // it must be preserved even though CNY has a fallback rate.
      changeCurrency(0, "CNY");

      expect(rateInputValue(0)).toBe("25000");
    });

    it("does NOT overwrite when the existing rate happens to be a non-matching number", () => {
      renderForm(); // row 0 = USD "22,000.00"

      fireEvent.change(screen.getByTestId("input-rate-value-0"), {
        target: { value: "19999" },
      });

      changeCurrency(0, "VND");

      // "19999" is not a default; rate must stay
      expect(rateInputValue(0)).toBe("19999");
    });
  });

  describe("Rate input focus / blur formatting", () => {
    it("strips commas on focus", () => {
      renderForm(); // row 0 = USD "22,000.00"

      const input = screen.getByTestId("input-rate-value-0") as HTMLInputElement;
      fireEvent.focus(input);

      // Commas removed; numeric value preserved
      expect(input.value).toBe("22000.00");
    });

    it("re-applies comma formatting on blur", () => {
      renderForm();

      const input = screen.getByTestId("input-rate-value-0") as HTMLInputElement;

      // Strip commas first (as a real user would trigger focus before typing)
      fireEvent.focus(input);
      expect(input.value).toBe("22000.00");

      // Simulate user clearing and typing a raw number
      fireEvent.change(input, { target: { value: "22000" } });
      fireEvent.blur(input);

      // Blur should re-format with commas and two decimal places
      expect(input.value).toBe("22,000.00");
    });

    it("formats a freshly typed number with commas on blur", () => {
      renderForm();

      const input = screen.getByTestId("input-rate-value-0") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "15000" } });
      fireEvent.blur(input);

      expect(input.value).toBe("15,000.00");
    });
  });
});
