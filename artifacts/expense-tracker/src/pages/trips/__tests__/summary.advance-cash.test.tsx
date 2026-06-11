/**
 * Component tests for advance cash totals on the TripSummary page.
 *
 * What is covered:
 *  - totalAdvanceLak is rendered with the correct formatted value (₭)
 *  - remainingAdvanceLak is rendered with the correct formatted value (₭)
 *  - A trip with no advance cash records shows 0 ₭ for both fields
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TripSummary as ApiTripSummary } from "@workspace/api-client-react";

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
    useGetTrip: () => ({ data: undefined, isLoading: false }),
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

const { useGetTripSummary } = await import("@workspace/api-client-react");

function makeSummary(overrides: Partial<ApiTripSummary> = {}): ApiTripSummary {
  return {
    tripId: 10,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 5000000,
    totalSpent: 3000000,
    balance: 2000000,
    balanceType: "REFUND",
    totalAdvanceLak: 0,
    remainingAdvanceLak: 0,
    categories: [],
    days: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — advance cash totals", () => {
  it("renders totalAdvanceLak and remainingAdvanceLak with the correct formatted values", () => {
    vi.mocked(useGetTripSummary).mockReturnValue({
      data: makeSummary({ totalAdvanceLak: 14000000, remainingAdvanceLak: 6000000 }),
      isLoading: false,
    } as ReturnType<typeof useGetTripSummary>);

    render(<TripSummary />);

    expect(screen.getByText("ເງິນທົດລອງທັງໝົດ")).toBeInTheDocument();
    expect(screen.getByText("ເງິນທົດລອງຄົງເຫຼືອ")).toBeInTheDocument();

    expect(screen.getByText("14,000,000 ₭")).toBeInTheDocument();
    expect(screen.getByText("6,000,000 ₭")).toBeInTheDocument();
  });

  it("renders 0 ₭ for both advance cash fields when no advance cash records exist", () => {
    vi.mocked(useGetTripSummary).mockReturnValue({
      data: makeSummary({ totalAdvanceLak: 0, remainingAdvanceLak: 0 }),
      isLoading: false,
    } as ReturnType<typeof useGetTripSummary>);

    render(<TripSummary />);

    expect(screen.getByText("ເງິນທົດລອງທັງໝົດ")).toBeInTheDocument();
    expect(screen.getByText("ເງິນທົດລອງຄົງເຫຼືອ")).toBeInTheDocument();

    const zeroBadges = screen.getAllByText("0 ₭");
    expect(zeroBadges.length).toBeGreaterThanOrEqual(2);
  });

  it("renders 0 ₭ for both advance cash fields when the fields are absent from the summary", () => {
    const summaryWithoutAdvance: ApiTripSummary = {
      tripId: 10,
      tripName: "Bare Trip",
      ownerName: "Bob",
      baseCurrency: "LAK",
      totalBudget: 0,
      totalSpent: 0,
      balance: 0,
      balanceType: "BALANCED",
      categories: [],
      days: [],
    };

    vi.mocked(useGetTripSummary).mockReturnValue({
      data: summaryWithoutAdvance,
      isLoading: false,
    } as ReturnType<typeof useGetTripSummary>);

    render(<TripSummary />);

    expect(screen.getByText("ເງິນທົດລອງທັງໝົດ")).toBeInTheDocument();
    expect(screen.getByText("ເງິນທົດລອງຄົງເຫຼືອ")).toBeInTheDocument();

    const zeroBadges = screen.getAllByText("0 ₭");
    expect(zeroBadges.length).toBeGreaterThanOrEqual(2);
  });
});
