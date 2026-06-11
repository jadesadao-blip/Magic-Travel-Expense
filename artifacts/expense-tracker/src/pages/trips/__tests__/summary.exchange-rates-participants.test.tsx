/**
 * Component tests for the exchange rates grid and participant list on the
 * TripSummary page.
 *
 * What is covered:
 *  Exchange rates section:
 *   - Currency/rate rows appear when trip.exchangeRates is non-empty
 *   - Formatted rate string (e.g. "$1 = ₭20,000") is rendered correctly
 *   - Section is absent when exchangeRates is an empty array
 *   - Section is absent when the trip data is undefined (useGetTrip returns no data)
 *
 *  Participants section:
 *   - Participant names render when trip.participants is non-empty
 *   - Level badges (P{n}) render when levelNumber is present
 *   - Level badge is absent when levelNumber is null/undefined
 *   - Section is absent when participants is an empty array
 *   - Section is absent when the trip data is undefined
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { TripSummary as TripSummaryData } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before the component is imported.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "10" }],
  useLocation: () => ["/trips/10/summary", vi.fn()],
}));

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useGetTripSummary: vi.fn(),
    useGetTrip: vi.fn(),
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
    useTransitionTripStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
    getGetTripSummaryQueryKey: () => ["tripSummary"],
    getGetTripQueryKey: () => ["trip"],
    getGetCurrentUserQueryKey: () => ["currentUser"],
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/PrintableReport", () => ({
  default: () => null,
}));

vi.mock("@/components/PerDiemSection", () => ({
  default: () => null,
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (url: string) => `/api/storage${url}`,
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import TripSummary from "../summary";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const { useGetTripSummary, useGetTrip } = await import(
  "@workspace/api-client-react"
);

function makeSummary(overrides: Partial<TripSummaryData> = {}): TripSummaryData {
  return {
    tripId: 10,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 5_000_000,
    totalSpent: 3_000_000,
    balance: 2_000_000,
    balanceType: "REFUND",
    totalAdvanceLak: 0,
    remainingAdvanceLak: 0,
    categories: [],
    days: [],
    ...overrides,
  };
}

function mockSummary(overrides: Partial<TripSummaryData> = {}) {
  vi.mocked(useGetTripSummary).mockReturnValue({
    data: makeSummary(overrides),
    isLoading: false,
  } as ReturnType<typeof useGetTripSummary>);
}

type TripStub = {
  exchangeRates?: { currency: string; rate: number }[];
  participants?: {
    userId?: number | null;
    userName: string;
    role: string;
    accommodationRate: number;
    levelNumber?: number | null;
  }[] | null;
  startDate?: string | null;
  endDate?: string | null;
  ownerId?: number;
};

function mockTrip(trip: TripStub | undefined) {
  vi.mocked(useGetTrip).mockReturnValue({
    data: trip,
    isLoading: false,
  } as ReturnType<typeof useGetTrip>);
}

const EXCHANGE_RATES = [
  { currency: "USD", rate: 20_000 },
  { currency: "THB", rate: 560 },
];

const PARTICIPANTS = [
  {
    userId: 1,
    userName: "Alice",
    role: "OWNER",
    accommodationRate: 200_000,
    levelNumber: 3,
  },
  {
    userId: 2,
    userName: "Bob",
    role: "MEMBER",
    accommodationRate: 150_000,
    levelNumber: null,
  },
];

// ---------------------------------------------------------------------------
// Tests — exchange rates section visibility
// ---------------------------------------------------------------------------

describe("TripSummary — exchange rates section", () => {
  it("renders currency rows when exchangeRates is non-empty", () => {
    mockSummary();
    mockTrip({ exchangeRates: EXCHANGE_RATES });

    render(<TripSummary />);

    expect(screen.getByText("USD")).toBeInTheDocument();
    expect(screen.getByText("THB")).toBeInTheDocument();
  });

  it("renders formatted rate strings for each currency", () => {
    mockSummary();
    mockTrip({ exchangeRates: EXCHANGE_RATES });

    render(<TripSummary />);

    expect(screen.getByText("$1 = ₭20,000")).toBeInTheDocument();
    expect(screen.getByText("฿1 = ₭560")).toBeInTheDocument();
  });

  it("does not render the exchange rates section when exchangeRates is empty", () => {
    mockSummary();
    mockTrip({ exchangeRates: [] });

    render(<TripSummary />);

    expect(
      screen.queryByText(/ອັດຕາແລກປ່ຽນ/)
    ).not.toBeInTheDocument();
    expect(screen.queryByText("USD")).not.toBeInTheDocument();
  });

  it("does not render the exchange rates section when trip data is undefined", () => {
    mockSummary();
    mockTrip(undefined);

    render(<TripSummary />);

    expect(
      screen.queryByText(/ອັດຕາແລກປ່ຽນ/)
    ).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests — exchange rates toggle (collapse / re-expand)
// ---------------------------------------------------------------------------

describe("TripSummary — exchange rates toggle", () => {
  it("shows the rates grid by default (expanded)", () => {
    mockSummary();
    mockTrip({ exchangeRates: EXCHANGE_RATES });

    render(<TripSummary />);

    expect(screen.getByText("USD")).toBeInTheDocument();
    expect(screen.getByText("THB")).toBeInTheDocument();
  });

  it("collapses the rates grid when the toggle button is clicked", () => {
    mockSummary();
    mockTrip({ exchangeRates: EXCHANGE_RATES });

    render(<TripSummary />);

    const toggleBtn = screen.getByRole("button", { name: /toggle exchange rates/i });
    fireEvent.click(toggleBtn);

    expect(screen.queryByText("USD")).not.toBeInTheDocument();
    expect(screen.queryByText("THB")).not.toBeInTheDocument();
  });

  it("re-expands the rates grid when the toggle button is clicked again", () => {
    mockSummary();
    mockTrip({ exchangeRates: EXCHANGE_RATES });

    render(<TripSummary />);

    const toggleBtn = screen.getByRole("button", { name: /toggle exchange rates/i });
    fireEvent.click(toggleBtn);
    fireEvent.click(toggleBtn);

    expect(screen.getByText("USD")).toBeInTheDocument();
    expect(screen.getByText("THB")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests — participants section visibility
// ---------------------------------------------------------------------------

describe("TripSummary — participants section", () => {
  it("renders participant names when participants is non-empty", () => {
    mockSummary();
    mockTrip({ participants: PARTICIPANTS });

    render(<TripSummary />);

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });

  it("renders a level badge when levelNumber is present", () => {
    mockSummary();
    mockTrip({ participants: PARTICIPANTS });

    render(<TripSummary />);

    expect(screen.getByText("P3")).toBeInTheDocument();
  });

  it("does not render a level badge when levelNumber is null", () => {
    mockSummary();
    mockTrip({
      participants: [
        {
          userId: 1,
          userName: "Charlie",
          role: "MEMBER",
          accommodationRate: 100_000,
          levelNumber: null,
        },
      ],
    });

    render(<TripSummary />);

    expect(screen.getByText("Charlie")).toBeInTheDocument();
    expect(screen.queryByText(/^P\d+$/)).not.toBeInTheDocument();
  });

  it("does not render the participants section when participants is an empty array", () => {
    mockSummary();
    mockTrip({ participants: [] });

    render(<TripSummary />);

    expect(
      screen.queryByText(/ຜູ້ເດີນທາງ/)
    ).not.toBeInTheDocument();
  });

  it("does not render the participants section when trip data is undefined", () => {
    mockSummary();
    mockTrip(undefined);

    render(<TripSummary />);

    expect(
      screen.queryByText(/ຜູ້ເດີນທາງ/)
    ).not.toBeInTheDocument();
  });
});
