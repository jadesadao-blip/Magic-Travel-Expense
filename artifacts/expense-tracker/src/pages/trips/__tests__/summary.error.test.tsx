/**
 * Tests for the error state on the TripSummary page.
 *
 * Covers:
 *  - Summary fetch error: renders a visible error fallback when useGetTripSummary returns isError=true
 *  - Trip fetch error: renders a visible error fallback when useGetTrip returns isError=true
 *  - Error state does not render skeleton placeholders
 *  - Retry button calls refetch on both queries
 *
 * A regression here could silently leave users on a blank trip summary page
 * when data fails to load.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before component import (vi.mock hoisting)
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42/summary", vi.fn()],
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

const mockUseGetTripSummary = vi.fn();
const mockUseGetTrip = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: (...args: unknown[]) => mockUseGetTripSummary(...args),
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  useTransitionTripStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
  getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetCurrentUserQueryKey: () => ["currentUser"],
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
    useQuery: () => ({ data: undefined, isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
  };
});

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useRefetchIndicator: () => false,
  useLastRefreshed: () => null,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/date", () => ({
  parseLocalDate: (s: string) => new Date(s),
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => path,
}));

vi.mock("date-fns", () => ({
  format: (_d: Date, fmt: string) => fmt,
  differenceInCalendarDays: () => 3,
}));

// ── Custom component mocks ───────────────────────────────────────────────────

vi.mock("@/components/RefreshIndicator", () => ({
  RefreshIndicator: () => null,
}));

vi.mock("@/components/PrintableReport", () => ({
  default: () => null,
}));

vi.mock("@/components/PerDiemSection", () => ({
  default: () => null,
}));

vi.mock("@/components/ErrorBoundary", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// ── UI primitive mocks ───────────────────────────────────────────────────────

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    variant,
    className,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    variant?: string;
    className?: string;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled} data-variant={variant} className={className} {...rest}>
      {children}
    </button>
  ),
}));

// ---------------------------------------------------------------------------
// Import subject under test (after all mocks are registered)
// ---------------------------------------------------------------------------

import TripSummary from "../summary";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderSummary() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripSummary />
    </QueryClientProvider>,
  );
}

const baseSummaryOk = {
  data: undefined,
  isLoading: false,
  isError: false,
  isFetching: false,
  dataUpdatedAt: 0,
  refetch: vi.fn(),
};

const baseTripOk = {
  data: undefined,
  isLoading: false,
  isError: false,
  isFetching: false,
  dataUpdatedAt: 0,
  refetch: vi.fn(),
};

// ---------------------------------------------------------------------------
// Tests: Error state — summary fetch fails
// ---------------------------------------------------------------------------

describe("TripSummary — summary fetch error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the error fallback element when useGetTripSummary returns isError=true", () => {
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, isError: true });
    mockUseGetTrip.mockReturnValue(baseTripOk);
    renderSummary();
    expect(screen.getByTestId("trip-summary-error")).toBeInTheDocument();
  });

  it("renders the error heading text when the summary fetch fails", () => {
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, isError: true });
    mockUseGetTrip.mockReturnValue(baseTripOk);
    renderSummary();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render skeleton placeholders when the summary fetch errors", () => {
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, isError: true });
    mockUseGetTrip.mockReturnValue(baseTripOk);
    renderSummary();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("renders a retry button in the error fallback when the summary fetch fails", () => {
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, isError: true });
    mockUseGetTrip.mockReturnValue(baseTripOk);
    renderSummary();
    expect(screen.getByTestId("trip-summary-retry-button")).toBeInTheDocument();
  });

  it("calls refetch on both queries when the retry button is clicked after summary fetch error", () => {
    const refetchSummary = vi.fn().mockResolvedValue(undefined);
    const refetchTrip = vi.fn().mockResolvedValue(undefined);
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, isError: true, refetch: refetchSummary });
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, refetch: refetchTrip });
    renderSummary();
    fireEvent.click(screen.getByTestId("trip-summary-retry-button"));
    expect(refetchSummary).toHaveBeenCalledTimes(1);
    expect(refetchTrip).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Tests: Error state — trip fetch fails
// ---------------------------------------------------------------------------

describe("TripSummary — trip fetch error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the error fallback element when useGetTrip returns isError=true", () => {
    mockUseGetTripSummary.mockReturnValue(baseSummaryOk);
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    renderSummary();
    expect(screen.getByTestId("trip-summary-error")).toBeInTheDocument();
  });

  it("renders the error heading text when the trip fetch fails", () => {
    mockUseGetTripSummary.mockReturnValue(baseSummaryOk);
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    renderSummary();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render skeleton placeholders when the trip fetch errors", () => {
    mockUseGetTripSummary.mockReturnValue(baseSummaryOk);
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    renderSummary();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("renders a retry button in the error fallback when the trip fetch fails", () => {
    mockUseGetTripSummary.mockReturnValue(baseSummaryOk);
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    renderSummary();
    expect(screen.getByTestId("trip-summary-retry-button")).toBeInTheDocument();
  });

  it("calls refetch on both queries when the retry button is clicked after trip fetch error", () => {
    const refetchSummary = vi.fn().mockResolvedValue(undefined);
    const refetchTrip = vi.fn().mockResolvedValue(undefined);
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, refetch: refetchSummary });
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true, refetch: refetchTrip });
    renderSummary();
    fireEvent.click(screen.getByTestId("trip-summary-retry-button"));
    expect(refetchSummary).toHaveBeenCalledTimes(1);
    expect(refetchTrip).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Tests: Loading state is unaffected by this change
// ---------------------------------------------------------------------------

describe("TripSummary — loading state (regression guard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders skeleton placeholder while isLoading=true, not the error fallback", () => {
    mockUseGetTripSummary.mockReturnValue({ ...baseSummaryOk, isLoading: true });
    mockUseGetTrip.mockReturnValue(baseTripOk);
    renderSummary();
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("trip-summary-error")).not.toBeInTheDocument();
  });
});
