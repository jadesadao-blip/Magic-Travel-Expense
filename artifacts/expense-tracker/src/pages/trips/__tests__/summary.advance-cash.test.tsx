/**
 * Component tests for the advance cash feature on the TripSummary page.
 *
 * What is covered:
 *  Totals (balance card):
 *   - totalAdvanceLak is rendered with the correct formatted value (₭)
 *   - remainingAdvanceLak is rendered with the correct formatted value (₭)
 *   - A trip with no advance cash records shows 0 ₭ for both fields
 *
 *  Section visibility:
 *   - "ເງິນລ່ວງໜ້າ" section heading appears when advanceCashRecords is non-empty
 *   - Section is absent when advanceCashRecords is an empty array
 *   - Section is absent when advanceCashRecords is undefined
 *   - Record rows (givenByName) are rendered when the section is present
 *
 *  Toggle (collapse / expand):
 *   - Section content is visible by default (expanded)
 *   - Clicking the toggle button collapses the content
 *   - Clicking the toggle button again re-expands the content
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

const ADVANCE_RECORDS = [
  {
    id: 1,
    tripId: 10,
    givenById: null,
    givenByName: "Finance Manager",
    givenAt: "2024-01-15T00:00:00Z",
    amount: 5_000_000,
    amountLak: 5_000_000,
    exchangeRate: 1,
    currency: "LAK" as const,
    note: "Travel advance",
    createdAt: "2024-01-15T00:00:00Z",
  },
  {
    id: 2,
    tripId: 10,
    givenById: null,
    givenByName: "Dept Head",
    givenAt: "2024-01-16T00:00:00Z",
    amount: 500,
    amountLak: 9_000_000,
    exchangeRate: 18_000,
    currency: "USD" as const,
    note: null,
    createdAt: "2024-01-16T00:00:00Z",
  },
];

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

// ---------------------------------------------------------------------------
// Tests — totals (balance card)
// ---------------------------------------------------------------------------

describe("TripSummary — advance cash totals", () => {
  it("renders totalAdvanceLak and remainingAdvanceLak with the correct formatted values", () => {
    mockSummary({ totalAdvanceLak: 14_000_000, remainingAdvanceLak: 6_000_000 });

    render(<TripSummary />);

    expect(screen.getByText("ເງິນລ່ວງໜ້າທັງໝົດ")).toBeInTheDocument();
    expect(screen.getByText("ເງິນລ່ວງໜ້າຄົງເຫຼືອ")).toBeInTheDocument();

    expect(screen.getByText("14,000,000 ₭")).toBeInTheDocument();
    expect(screen.getByText("6,000,000 ₭")).toBeInTheDocument();
  });

  it("renders 0 ₭ for both advance cash fields when no advance cash records exist", () => {
    mockSummary({ totalAdvanceLak: 0, remainingAdvanceLak: 0 });

    render(<TripSummary />);

    expect(screen.getByText("ເງິນລ່ວງໜ້າທັງໝົດ")).toBeInTheDocument();
    expect(screen.getByText("ເງິນລ່ວງໜ້າຄົງເຫຼືອ")).toBeInTheDocument();

    const zeroBadges = screen.getAllByText("0 ₭");
    expect(zeroBadges.length).toBeGreaterThanOrEqual(2);
  });

  it("renders 0 ₭ for both advance cash fields when the fields are absent from the summary", () => {
    const summaryWithoutAdvance: TripSummaryData = {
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

    expect(screen.getByText("ເງິນລ່ວງໜ້າທັງໝົດ")).toBeInTheDocument();
    expect(screen.getByText("ເງິນລ່ວງໜ້າຄົງເຫຼືອ")).toBeInTheDocument();

    const zeroBadges = screen.getAllByText("0 ₭");
    expect(zeroBadges.length).toBeGreaterThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// Tests — section visibility
// ---------------------------------------------------------------------------

describe("TripSummary — advance cash section visibility", () => {
  it("renders the section heading when advanceCashRecords is non-empty", () => {
    mockSummary({ advanceCashRecords: ADVANCE_RECORDS });

    render(<TripSummary />);

    expect(
      screen.getByRole("heading", { name: /ເງິນລ່ວງໜ້າ/ })
    ).toBeInTheDocument();
  });

  it("renders record rows (givenByName) when advanceCashRecords is non-empty", () => {
    mockSummary({ advanceCashRecords: ADVANCE_RECORDS });

    render(<TripSummary />);

    expect(screen.getByText("Finance Manager")).toBeInTheDocument();
    expect(screen.getByText("Dept Head")).toBeInTheDocument();
  });

  it("does not render the section heading when advanceCashRecords is an empty array", () => {
    mockSummary({ advanceCashRecords: [] });

    render(<TripSummary />);

    expect(
      screen.queryByRole("heading", { name: /ເງິນລ່ວງໜ້າ/ })
    ).not.toBeInTheDocument();
  });

  it("does not render the section heading when advanceCashRecords is undefined", () => {
    mockSummary({ advanceCashRecords: undefined });

    render(<TripSummary />);

    expect(
      screen.queryByRole("heading", { name: /ເງິນລ່ວງໜ້າ/ })
    ).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests — toggle (collapse / expand)
// ---------------------------------------------------------------------------

describe("TripSummary — advance cash section toggle", () => {
  it("shows record rows by default (section starts expanded)", () => {
    mockSummary({ advanceCashRecords: ADVANCE_RECORDS });

    render(<TripSummary />);

    expect(screen.getByText("Finance Manager")).toBeInTheDocument();
    expect(screen.getByText("Dept Head")).toBeInTheDocument();
  });

  it("collapses the record rows when the toggle button is clicked", async () => {
    mockSummary({ advanceCashRecords: ADVANCE_RECORDS });

    render(<TripSummary />);

    const toggleBtn = screen.getByRole("button", { name: /ເງິນລ່ວງໜ້າ/ });
    await userEvent.click(toggleBtn);

    expect(screen.queryByText("Finance Manager")).not.toBeInTheDocument();
    expect(screen.queryByText("Dept Head")).not.toBeInTheDocument();
  });

  it("re-expands the record rows when the toggle button is clicked a second time", async () => {
    mockSummary({ advanceCashRecords: ADVANCE_RECORDS });

    render(<TripSummary />);

    const toggleBtn = screen.getByRole("button", { name: /ເງິນລ່ວງໜ້າ/ });
    await userEvent.click(toggleBtn);
    await userEvent.click(toggleBtn);

    expect(screen.getByText("Finance Manager")).toBeInTheDocument();
    expect(screen.getByText("Dept Head")).toBeInTheDocument();
  });
});
