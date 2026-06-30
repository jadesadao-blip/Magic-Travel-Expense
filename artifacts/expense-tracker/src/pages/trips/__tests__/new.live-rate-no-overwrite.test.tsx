/**
 * Verifies that a rate the user manually types is NOT overwritten when live
 * exchange-log rates arrive after the user has already edited an input.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The new-trip form applies live rates via a useEffect guarded by
 * `liveRatesAppliedRef`. The guard was designed to run only once, but the ref
 * was only set when liveLogRates was non-empty at effect time. If live rates
 * were empty on first run (early return without setting the ref) and the user
 * then typed a custom value, a subsequent live-rate arrival would re-run the
 * effect with ref still false and silently overwrite the user's input.
 *
 * The fix: the onChange handler for each rate input sets
 * `liveRatesAppliedRef.current = true`, permanently locking out the auto-fill
 * for that form session once the user takes manual ownership.
 *
 * These tests keep that invariant from regressing.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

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
      data: [
        { name: "ຄ່າທີ່ພັກ" },
        { name: "ອັດຕາກິນຂອງພະນັກງານ" },
        { name: "ຄ່າອື່ນໆ" },
      ],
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
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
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
  SelectContent: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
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
vi.mock("@/pages/trips/allowanceMatrix", () => ({
  getOverseasRates: () => null,
}));

import TripNew from "../new";

function jsonRes(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  global.fetch = vi.fn(async () => jsonRes([])) as typeof fetch;
});

function renderWithClient() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <TripNew />
    </QueryClientProvider>,
  );
  return { queryClient, ...utils };
}

describe("TripNew — typed rate is not overwritten by arriving live rates", () => {
  it("preserves a custom USD rate typed before live rates arrive", async () => {
    const { queryClient } = renderWithClient();

    // Let the form settle: prefillApplied effect fires, liveLogRates is []
    // so the live-rate effect returns early without setting the ref.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // User types a custom rate into the USD input (row 0).
    const usdInput = screen.getByTestId(
      "input-rate-value-0",
    ) as HTMLInputElement;
    fireEvent.change(usdInput, { target: { value: "25000" } });
    expect(usdInput.value).toBe("25000");

    // Live rates now arrive carrying a different USD value (23,000).
    // Without the fix, this would overwrite the user's "25000".
    await act(async () => {
      queryClient.setQueryData<unknown>(["/api/exchange-rates/latest"], [
        { currency: "USD", rate: 23000, loggedAt: "2026-06-30T10:00:00Z" },
        { currency: "CNY", rate: 3200, loggedAt: "2026-06-30T10:00:00Z" },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    // The user's typed value must be preserved — live rates must NOT overwrite it.
    expect(
      (screen.getByTestId("input-rate-value-0") as HTMLInputElement).value,
    ).toBe("25000");
  });

  it("preserves a custom CNY rate typed before live rates arrive", async () => {
    const { queryClient } = renderWithClient();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // User types a custom rate into the CNY input (row 1).
    const cnyInput = screen.getByTestId(
      "input-rate-value-1",
    ) as HTMLInputElement;
    fireEvent.change(cnyInput, { target: { value: "2999" } });
    expect(cnyInput.value).toBe("2999");

    // Live rates arrive with a different CNY rate.
    await act(async () => {
      queryClient.setQueryData<unknown>(["/api/exchange-rates/latest"], [
        { currency: "USD", rate: 23000, loggedAt: "2026-06-30T10:00:00Z" },
        { currency: "CNY", rate: 3200, loggedAt: "2026-06-30T10:00:00Z" },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    // The user's "2999" must not be replaced by the live "3200".
    expect(
      (screen.getByTestId("input-rate-value-1") as HTMLInputElement).value,
    ).toBe("2999");
  });
});
