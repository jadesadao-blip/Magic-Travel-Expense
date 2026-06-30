/**
 * Tests for live exchange-rate pre-fill on the new-trip form.
 *
 * When `/api/exchange-rates/latest` returns rates, the new-trip form should:
 *   1. Use the live USD rate (not the static 22,000 fallback) when clicking "Add".
 *   2. Apply the live rate for the chosen currency when switching the selector on
 *      a newly-added row.
 *   3. Fall back to the static fallback rate when no live rate exists for the
 *      chosen currency.
 *   4. Auto-update existing rows (initialised from saved/fallback rates) to the
 *      live rates once the fetch resolves (the liveRatesApplied effect).
 *
 * All tests pre-seed the `/api/exchange-rates/latest` query-cache entry so the
 * data is available synchronously without a real network call.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetCurrentUserQueryKey } from "@workspace/api-client-react";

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

import TripNew from "../new";

const LIVE_RATES = [
  { currency: "USD", rate: 23000, loggedAt: "2026-06-30T10:00:00Z" },
  { currency: "CNY", rate: 3200, loggedAt: "2026-06-30T10:00:00Z" },
  // VND intentionally absent to test static fallback
];

function jsonRes(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  global.fetch = vi.fn(async () => jsonRes([])) as typeof fetch;
});

/**
 * Render TripNew with live rates pre-seeded in the query cache and an optional
 * `defaultExchangeRates` on the current-user cache entry.
 */
function renderForm(defaultExchangeRates?: unknown) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData<unknown>(["/api/exchange-rates/latest"], LIVE_RATES);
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

function rateInputValue(idx: number): string {
  return (screen.getByTestId(`input-rate-value-${idx}`) as HTMLInputElement).value;
}

function rateCurrencyValue(idx: number): string {
  return (screen.getByTestId(`select-rate-currency-${idx}`) as HTMLSelectElement).value;
}

function changeCurrency(idx: number, currency: string) {
  fireEvent.change(screen.getByTestId(`select-rate-currency-${idx}`), {
    target: { value: currency },
  });
}

describe("TripNew — live exchange-rate pre-fill", () => {
  describe("Add button", () => {
    it("pre-fills the new USD row with the live rate, not the static fallback", () => {
      renderForm();

      // The form starts with 3 rows (USD=0, CNY=1, VND=2 from FALLBACK_RATES).
      // Clicking Add appends a 4th row at index 3.
      fireEvent.click(screen.getByTestId("button-add-rate"));

      expect(rateCurrencyValue(3)).toBe("USD");
      // Live rate is 23,000 — NOT the static fallback of 22,000.
      expect(rateInputValue(3)).toBe("23,000.00");
      expect(rateInputValue(3)).not.toBe("22,000.00");
    });
  });

  describe("Currency selector change", () => {
    it("updates the rate to the live value when switching to a currency that has a live rate", () => {
      renderForm();
      // Add a new USD row (index 3), then switch it to CNY.
      fireEvent.click(screen.getByTestId("button-add-rate"));

      // The new row starts as USD at 23,000 (live). "23,000.00" matches a live
      // rate so isDefaultValue is true → switching to CNY should apply the live
      // CNY rate, not the static 3,100 fallback.
      changeCurrency(3, "CNY");

      expect(rateInputValue(3)).toBe("3,200.00");
      expect(rateInputValue(3)).not.toBe("3,100.00");
    });

    it("uses the static fallback when no live rate exists for the chosen currency", () => {
      renderForm();
      // Add a new USD row (index 3) at 23,000.
      fireEvent.click(screen.getByTestId("button-add-rate"));

      // VND has no live rate in LIVE_RATES — the component should fall back to
      // DEFAULT_VND_RATE (0.044 → "0.04").
      changeCurrency(3, "VND");

      expect(rateInputValue(3)).toBe("0.04");
    });
  });

  describe("Existing row auto-update (liveRatesApplied effect)", () => {
    it("overwrites the initial fallback USD rate with the live rate on first render", () => {
      // No saved defaultExchangeRates — form starts with FALLBACK_RATES (USD=22000).
      // Once liveLogRates is available the effect should update row 0 to 23,000.
      renderForm();

      // Row 0 is USD; after the effect it should show the live rate.
      expect(rateCurrencyValue(0)).toBe("USD");
      expect(rateInputValue(0)).toBe("23,000.00");
    });

    it("leaves a row unchanged when no live rate exists for its currency", () => {
      // VND (row 2) has no entry in LIVE_RATES; it should keep the static fallback.
      renderForm();

      expect(rateCurrencyValue(2)).toBe("VND");
      expect(rateInputValue(2)).toBe("0.04");
    });
  });
});
