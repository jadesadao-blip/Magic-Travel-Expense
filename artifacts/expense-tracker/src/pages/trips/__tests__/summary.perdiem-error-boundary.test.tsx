/**
 * Component tests confirming that the ErrorBoundary wrapping PerDiemSection on
 * the TripSummary page catches render failures and shows the friendly Lao
 * fallback without crashing the rest of the page.
 *
 * What is covered:
 *  - When PerDiemSection throws during render, the per-diem fallback heading
 *    ("ບໍ່ສາມາດສະແດງຄ່າເບ້ຍລ້ຽງໄດ້") appears in the per-diem slot.
 *  - The secondary fallback description line is also rendered.
 *  - The balance card (ງົບປະມານລວມ / ຈ່າຍໄປແລ້ວ) is still visible.
 *  - The category summary table heading (ສະຫຼຸບຕາມໝວດໝູ່) is still visible.
 *  - When PerDiemSection renders without error, neither fallback message is shown.
 *
 * All data hooks from @workspace/api-client-react are mocked so this suite
 * runs entirely offline without network calls or a real API server.
 * The real ErrorBoundary component is used — not mocked — so the containment
 * behaviour is exercised end-to-end.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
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

// PerDiemSection is a plain vi.fn() so individual tests can swap between a
// normal render and one that throws during render.
const mockPerDiemSection = vi.fn();

vi.mock("@/components/PerDiemSection", () => ({
  default: () => mockPerDiemSection(),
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

function makeSummary(overrides: Partial<TripSummaryData> = {}): TripSummaryData {
  return {
    tripId: 10,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 10_000_000,
    totalSpent: 7_500_000,
    balance: 2_500_000,
    balanceType: "REFUND",
    totalAdvanceLak: 0,
    remainingAdvanceLak: 0,
    categories: [
      {
        id: 1,
        tripId: 10,
        categoryName: "ທີ່ພັກ",
        allocatedAmount: 5_000_000,
        allocatedAmountLak: 5_000_000,
        spentAmount: 4_000_000,
        remaining: 1_000_000,
        currency: "LAK",
      },
    ],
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
// Suppress React's own console.error noise from ErrorBoundary catches
// ---------------------------------------------------------------------------

let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  consoleErrorSpy.mockRestore();
});

// ---------------------------------------------------------------------------
// Helper that makes PerDiemSection throw during render
// ---------------------------------------------------------------------------

function makePerDiemThrow() {
  mockPerDiemSection.mockImplementation(function perDiemCrash() {
    throw new Error("per diem render boom");
  });
}

// ---------------------------------------------------------------------------
// Tests — per-diem ErrorBoundary catches render failures
// ---------------------------------------------------------------------------

describe("TripSummary — per-diem ErrorBoundary containment", () => {
  it("renders the Lao fallback heading when PerDiemSection throws", () => {
    makePerDiemThrow();
    mockSummary();

    render(<TripSummary />);

    expect(
      screen.getByText("ບໍ່ສາມາດສະແດງຄ່າເບ້ຍລ້ຽງໄດ້")
    ).toBeInTheDocument();
  });

  it("renders the Lao fallback description when PerDiemSection throws", () => {
    makePerDiemThrow();
    mockSummary();

    render(<TripSummary />);

    expect(
      screen.getByText(
        "ເກີດຂໍ້ຜິດພາດໃນການຄຳນວນຄ່າເບ້ຍລ້ຽງ. ຂໍ້ມູນສ່ວນອື່ນຍັງຄົງຖືກຕ້ອງ."
      )
    ).toBeInTheDocument();
  });

  it("keeps the balance card visible when PerDiemSection throws", () => {
    makePerDiemThrow();
    mockSummary();

    render(<TripSummary />);

    expect(screen.getByText("ງົບປະມານລວມ")).toBeInTheDocument();
    expect(screen.getByText("ຈ່າຍໄປແລ້ວ")).toBeInTheDocument();
  });

  it("keeps the category table visible when PerDiemSection throws", () => {
    makePerDiemThrow();
    mockSummary();

    render(<TripSummary />);

    expect(screen.getByText("ສະຫຼຸບຕາມໝວດໝູ່")).toBeInTheDocument();
    expect(screen.getByText("ທີ່ພັກ")).toBeInTheDocument();
  });

  it("does not show the fallback when PerDiemSection renders without error", () => {
    mockPerDiemSection.mockReturnValue(
      React.createElement(
        "div",
        { "data-testid": "perdiem-ok" },
        "per diem content"
      )
    );
    mockSummary();

    render(<TripSummary />);

    expect(
      screen.queryByText("ບໍ່ສາມາດສະແດງຄ່າເບ້ຍລ້ຽງໄດ້")
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("perdiem-ok")).toBeInTheDocument();
  });
});
