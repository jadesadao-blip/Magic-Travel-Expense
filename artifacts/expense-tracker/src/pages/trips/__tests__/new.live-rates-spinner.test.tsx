/**
 * Tests that the new-trip form shows a Loader2 spinner next to the exchange-rates
 * section heading while live rates are loading, and hides it once data arrives.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The component renders:
 *
 *   {isLiveRatesLoading && !editTripId && (
 *     <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
 *   )}
 *
 * A future CSS/JSX refactor could accidentally remove the spinner or keep it
 * stuck. These tests lock that behaviour in place.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getGetCurrentUserQueryKey } from "@workspace/api-client-react";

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

// Render Loader2 as a testable element instead of the real SVG icon.
vi.mock("lucide-react", async () => {
  const actual = await import("lucide-react");
  return {
    ...actual,
    Loader2: () => <span data-testid="live-rates-spinner" />,
  };
});

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import TripNew from "../new";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  // Keep fetch unresolved by default so the query stays in loading state when needed.
  global.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
});

function renderForm(opts: { seedRates?: boolean } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(getGetCurrentUserQueryKey(), {
    id: 1,
    role: "EMPLOYEE",
  });
  if (opts.seedRates) {
    // Pre-seeding the cache makes the query resolve immediately (isLoading: false).
    queryClient.setQueryData<unknown>(["/api/exchange-rates/latest"], [
      { currency: "USD", rate: 23000, loggedAt: "2026-06-30T10:00:00Z" },
      { currency: "CNY", rate: 3200, loggedAt: "2026-06-30T10:00:00Z" },
    ]);
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <TripNew />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripNew — live-rates spinner (new-trip mode)", () => {
  it("shows the spinner while exchange rates are loading", () => {
    // fetch never resolves → query stays in loading state.
    renderForm({ seedRates: false });

    expect(screen.getByTestId("live-rates-spinner")).toBeInTheDocument();
  });

  it("hides the spinner once live rates have loaded", () => {
    // Pre-seeded cache → query resolves synchronously (isLoading: false).
    renderForm({ seedRates: true });

    expect(screen.queryByTestId("live-rates-spinner")).toBeNull();
  });
});
