/**
 * Component-level tests for date rendering in TripsList (trips/list.tsx).
 *
 * These tests guard against the YYYY-MM-DD timezone bug: a date-only string like
 * "2026-01-15" parsed with plain `new Date(d)` is treated as UTC midnight.  In
 * a UTC+ timezone (e.g. UTC+7 — Laos Standard Time) that is already the previous
 * local day, so the rendered card would show "14 Jan" instead of "15 Jan".
 *
 * The component uses parseLocalDate() which appends "T00:00:00" to date-only
 * strings before constructing a Date, forcing local-midnight semantics and the
 * correct calendar date regardless of the host timezone.
 *
 * What is covered:
 *  - A trip with startDate "2026-01-15" renders the start date as "15 Jan" (not "14 Jan")
 *  - A trip with endDate "2026-06-30" renders the end date as "30 Jun 2026"
 *  - Multiple trips each render their own correct dates
 *  - A trip spanning month boundaries (Jan 31 → Feb 2) renders both dates correctly
 *
 * All data hooks are mocked so the suite runs offline without a real server.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// Module mocks — registered before component import so vi.mock hoisting works.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
  useLocation: () => ["/trips", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: () => ({
    data: { id: 1, role: "EMPLOYEE" },
  }),
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getListTripsQueryKey: () => ["trips"],
  useListExternalTrips: () => ({ data: undefined }),
  useTransitionTripStatus: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

const mockUseTrips = vi.fn();

vi.mock("@/hooks/useTrips", () => ({
  useTrips: (...args: unknown[]) => mockUseTrips(...args),
}));

// ---------------------------------------------------------------------------
// Import the component AFTER mocks are registered.
// ---------------------------------------------------------------------------

import TripsList from "../list";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTrip(overrides: { id: number; tripName: string; startDate: string; endDate: string }) {
  return {
    id: overrides.id,
    tripName: overrides.tripName,
    startDate: overrides.startDate,
    endDate: overrides.endDate,
    status: "ACTIVE" as const,
    destination: "ວຽງຈັນ",
    totalSpent: 0,
    totalBudget: 100_000,
    topCategory: null,
    hasOverBudget: false,
    noBillCount: 0,
    projectCode: null,
    ownerName: null,
    myRole: "OWNER",
  };
}

function renderList() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripsList />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockUseTrips.mockReturnValue({
    data: null,
    isLoading: true,
  });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripsList — date rendering (YYYY-MM-DD must show the correct calendar date)", () => {
  it("renders startDate '2026-01-15' as '15 Jan', not '14 Jan'", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [makeTrip({ id: 1, tripName: "January Trip", startDate: "2026-01-15", endDate: "2026-01-17" })],
        pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });

    renderList();

    expect(screen.getByText(/15 Jan/)).toBeInTheDocument();
    expect(screen.queryByText(/14 Jan/)).not.toBeInTheDocument();
  });

  it("renders endDate '2026-01-17' as '17 Jan 2026'", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [makeTrip({ id: 1, tripName: "January Trip", startDate: "2026-01-15", endDate: "2026-01-17" })],
        pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });

    renderList();

    expect(screen.getByText(/17 Jan 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/16 Jan/)).not.toBeInTheDocument();
  });

  it("renders end-of-month date '2026-06-30' as '30 Jun 2026', not '29 Jun'", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [makeTrip({ id: 1, tripName: "June Trip", startDate: "2026-06-28", endDate: "2026-06-30" })],
        pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });

    renderList();

    expect(screen.getByText(/30 Jun 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/29 Jun 2026/)).not.toBeInTheDocument();
  });

  it("renders correct dates for a trip spanning a month boundary (Jan 31 → Feb 02)", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [makeTrip({ id: 1, tripName: "Month Boundary Trip", startDate: "2026-01-31", endDate: "2026-02-02" })],
        pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });

    renderList();

    expect(screen.getByText(/31 Jan/)).toBeInTheDocument();
    expect(screen.getByText(/02 Feb 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/30 Jan/)).not.toBeInTheDocument();
    expect(screen.queryByText(/01 Feb/)).not.toBeInTheDocument();
  });

  it("renders correct dates for multiple trips independently", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [
          makeTrip({ id: 1, tripName: "Trip Alpha", startDate: "2026-03-01", endDate: "2026-03-05" }),
          makeTrip({ id: 2, tripName: "Trip Beta",  startDate: "2026-07-10", endDate: "2026-07-15" }),
        ],
        pagination: { total: 2, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });

    renderList();

    expect(screen.getByText(/01 Mar/)).toBeInTheDocument();
    expect(screen.getByText(/05 Mar 2026/)).toBeInTheDocument();
    expect(screen.getByText(/10 Jul/)).toBeInTheDocument();
    expect(screen.getByText(/15 Jul 2026/)).toBeInTheDocument();
  });

  it("renders the first day of the year '2026-01-01' as '01 Jan', not '31 Dec'", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [makeTrip({ id: 1, tripName: "New Year Trip", startDate: "2026-01-01", endDate: "2026-01-03" })],
        pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });

    renderList();

    expect(screen.getByText(/01 Jan/)).toBeInTheDocument();
    expect(screen.queryByText(/31 Dec/)).not.toBeInTheDocument();
  });
});
