/**
 * Tests that the new-trip form (trips/new.tsx) falls back to static default
 * exchange rates when the /api/exchange-rates/latest endpoint returns an empty
 * array (no exchange log entries exist yet).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The form has a live-rate pre-fill effect:
 *
 *   useEffect(() => {
 *     if (!prefillApplied) return;
 *     if (liveRatesAppliedRef.current) return;
 *     if (editTripId) { ... return; }
 *     if (!liveLogRates || liveLogRates.length === 0) return;  // ← guard
 *     // overwrite with live rates
 *   }, [prefillApplied, editTripId, liveLogRates, exchangeRates]);
 *
 * When the exchange log is empty the guard exits early and the form keeps its
 * initial static defaults (USD = 22,000 / CNY = 3,100 / VND = 0.044). A
 * future refactor could accidentally remove this guard and cause the form to
 * show blank rate inputs — these tests catch that regression.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import {
  DEFAULT_USD_RATE,
  DEFAULT_CNY_RATE,
  DEFAULT_VND_RATE,
} from "@/constants/exchangeRates";

// ---------------------------------------------------------------------------
// Mocks — registered before the component is imported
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
        if (p["data-testid"] && !testid) testid = p["data-testid"] as string;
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
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <option value={value}>{children}</option>
  ),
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
  // Stub fetch: the /api/exchange-rates/latest endpoint returns an empty array
  // (simulating no exchange log entries yet); all other endpoints return [].
  global.fetch = vi.fn(async () => jsonRes([])) as typeof fetch;
});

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

function rateInputValue(idx: number): string {
  return (screen.getByTestId(`input-rate-value-${idx}`) as HTMLInputElement).value;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripNew — live-rate empty-array fallback to static defaults", () => {
  it("shows the static USD default (22,000) when the live-rate endpoint returns []", async () => {
    renderForm();

    // Allow the useEffect chain (prefillApplied → liveLogRates effect) to settle.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Row 0 is USD (the FALLBACK_RATES order).
    expect(rateInputValue(0)).toBe(`${DEFAULT_USD_RATE.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
  });

  it("shows the static CNY default (3,100) when the live-rate endpoint returns []", async () => {
    renderForm();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Row 1 is CNY (FALLBACK_RATES order: USD, CNY, VND).
    expect(rateInputValue(1)).toBe(`${DEFAULT_CNY_RATE.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
  });

  it("shows the static VND default when the live-rate endpoint returns []", async () => {
    renderForm();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Row 2 is VND. formatCurrencyDisplay(0.044) renders as "0.04" (2 decimal
    // places), so we parse back to a number and compare loosely.
    const vndInput = screen.getByTestId("input-rate-value-2") as HTMLInputElement;
    const vndNum = Number(vndInput.value.replace(/,/g, ""));
    // The displayed value rounds to 2 dp — it should be close to but not
    // exactly DEFAULT_VND_RATE (0.044). Accept anything in the ±0.01 range.
    expect(vndNum).toBeGreaterThan(0);
    expect(vndNum).toBeLessThan(0.1);
    expect(vndNum).toBeCloseTo(DEFAULT_VND_RATE, 1);
  });

  it("does NOT overwrite user-saved rates when live-rate endpoint returns []", async () => {
    // Simulate a user who has saved custom rates (seeded via the query cache).
    renderForm([
      { currency: "USD", rate: 21500 },
      { currency: "CNY", rate: 3000 },
    ]);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // The saved rates must be preserved — no live rate arrived to overwrite them.
    // ensureUsdDefault keeps the valid 21500, so row 0 = USD 21,500.
    expect(rateInputValue(0)).toBe("21,500.00");
  });
});
