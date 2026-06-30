/**
 * Tests for the new-trip exchange-rate default: the USD row must always
 * pre-fill with a rate of 22,000 unless the user has a valid saved USD rate.
 *
 * The "Create new trip" form seeds its exchange-rate rows from the cached
 * current-user `defaultExchangeRates`. Previously the 22,000 fallback only
 * applied when there were NO saved rates at all — so a saved set whose USD
 * entry was blank/zero (or missing) rendered an empty input. These tests lock
 * in that the USD row falls back to 22,000 in those cases, while a valid saved
 * USD rate is still respected.
 *
 * The whole `TripNew` page is rendered; all data hooks are mocked and `fetch`
 * is stubbed so the suite runs entirely offline.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetCurrentUserQueryKey } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before the component is imported.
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

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import TripNew from "../new";

function jsonRes(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

beforeEach(() => {
  global.fetch = vi.fn(async () => jsonRes([])) as typeof fetch;
});

/**
 * Render the form with the given cached `defaultExchangeRates` seeded into the
 * current-user query cache (what `new.tsx` reads at init time).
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

/** The displayed value of the rate input for the USD row. */
function usdRateValue(): string {
  const currencyTriggers = screen.getAllByTestId(/^select-rate-currency-\d+$/);
  const usdIdx = currencyTriggers.findIndex((el) => /USD/.test(el.textContent ?? ""));
  expect(usdIdx).toBeGreaterThanOrEqual(0);
  return (screen.getByTestId(`input-rate-value-${usdIdx}`) as HTMLInputElement).value;
}

describe("TripNew exchange-rate USD default (22,000)", () => {
  it("defaults USD to 22,000 when there are no saved rates", () => {
    renderForm(); // no current-user cache at all
    expect(usdRateValue()).toBe("22,000.00");
  });

  it("defaults USD to 22,000 when saved rates exist but the USD entry is zero", () => {
    renderForm([
      { currency: "USD", rate: 0 },
      { currency: "CNY", rate: 3000 },
    ]);
    expect(usdRateValue()).toBe("22,000.00");
  });

  it("defaults USD to 22,000 when saved rates exist but have no USD entry", () => {
    renderForm([{ currency: "CNY", rate: 3000 }]);
    expect(usdRateValue()).toBe("22,000.00");
  });

  it("respects a valid saved USD rate instead of the default", () => {
    renderForm([
      { currency: "USD", rate: 21500 },
      { currency: "CNY", rate: 3000 },
    ]);
    expect(usdRateValue()).toBe("21,500.00");
  });
});
