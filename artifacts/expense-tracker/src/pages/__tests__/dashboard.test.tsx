/**
 * Component-level date-rendering tests for dashboard.tsx.
 *
 * The dashboard renders trip startDate/endDate with:
 *   format(parseLocalDate(trip.startDate), "dd MMM")
 *   format(parseLocalDate(trip.endDate), "dd MMM yyyy")
 *
 * These tests run under TZ=America/New_York (UTC-5) — set via the `test`
 * script: `TZ=America/New_York vitest run`.
 *
 * Under UTC-5, naive `new Date("2026-01-15")` resolves to Jan 14 at 19:00
 * local time, so format() would emit "14 Jan" instead of "15 Jan".
 * parseLocalDate() avoids the shift; this suite guards against regressions
 * in the three dashboard sections that display trip dates:
 *   - Trip list (filteredTrips, always visible when trips exist)
 *   - Approval queue (pendingApprovalTrips, SUBMITTED status, manager role)
 *   - Clearance queue (pendingClearTrips, APPROVED status, finance role)
 *
 * Queue-section tests use within() to scope assertions to the queue container
 * so a regression in the queue section cannot be masked by the always-visible
 * trip list rendering the same date.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── External dependency mocks ───────────────────────────────────────────── */

vi.mock("@clerk/clerk-react", () => ({
  useUser: () => ({ user: { imageUrl: null } }),
  useAuth: () => ({ isSignedIn: true }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined, isLoading: false, isError: false }),
}));

vi.mock("wouter", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useLocation: () => ["/", () => {}],
}));

vi.mock("recharts", () => ({
  BarChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Bar: () => null,
  XAxis: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PieChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Pie: () => null,
  Cell: () => null,
}));

vi.mock("@/components/CreateTripModal", () => ({
  default: () => null,
}));

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
}));

/* ── api-client-react mock ── */

const mockUseGetDashboard = vi.fn();
const mockUseGetCurrentUser = vi.fn();
const mockUseListTrips = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetDashboard: (...args: unknown[]) => mockUseGetDashboard(...args),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useListTrips: (...args: unknown[]) => mockUseListTrips(...args),
  getGetDashboardQueryKey: () => ["/api/dashboard"],
  getGetCurrentUserQueryKey: () => ["/api/me"],
  getListTripsQueryKey: () => ["/api/trips"],
  customFetch: () => Promise.resolve(undefined),
}));

/* ── Test helpers ─────────────────────────────────────────────────────────── */

/** Minimal dashboard summary — only fields dashboard.tsx actually reads. */
const MOCK_SUMMARY = {
  activeTrips: 1,
  tripsWithOverBudget: 0,
  statusBreakdown: [{ status: "SUBMITTED", count: 0 }],
};

/** Build a minimal Trip object accepted by the dashboard render. */
function makeTrip(overrides: {
  id: number;
  status: string;
  startDate: string;
  endDate: string;
}) {
  return {
    id: overrides.id,
    tripName: `Trip ${overrides.id}`,
    status: overrides.status,
    startDate: overrides.startDate,
    endDate: overrides.endDate,
    destination: null,
    ownerName: "Test User",
    totalBudget: 500000,
    totalSpent: 100000,
  };
}

/** Set up the three hook mocks with the given trip list and optional user role. */
function setupMocks(trips: ReturnType<typeof makeTrip>[], role = "EMPLOYEE") {
  mockUseGetDashboard.mockReturnValue({
    data: MOCK_SUMMARY,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  mockUseGetCurrentUser.mockReturnValue({
    data: { fullName: "Test User", role, department: "IT", avatarUrl: null },
  });
  mockUseListTrips.mockReturnValue({
    data: { data: trips },
    isLoading: false,
  });
}

/**
 * Find a queue section by its Lao heading text and return the parent container
 * so assertions can be scoped to that section with within().
 */
function getQueueSection(headingText: string): HTMLElement {
  const heading = screen.getByText(headingText);
  const section = heading.closest("div.space-y-3");
  if (!section) throw new Error(`Queue section container not found for heading: ${headingText}`);
  return section as HTMLElement;
}

/* ── Import subject under test ────────────────────────────────────────────── */

const { default: Dashboard } = await import("../dashboard");

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("Dashboard — trip date rendering (UTC-5 regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("test environment is UTC-5 — confirms date-shift assertions are meaningful", () => {
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  describe("trip list section (filteredTrips — always visible when trips exist)", () => {
    it("renders the correct calendar day for startDate in dd MMM format", () => {
      setupMocks([makeTrip({ id: 1, status: "ACTIVE", startDate: "2026-01-15", endDate: "2026-01-20" })]);
      render(<Dashboard />);
      // Correct: "15 Jan" — naive new Date("2026-01-15") under UTC-5 gives "14 Jan"
      expect(screen.getByText(/15 Jan/)).toBeInTheDocument();
    });

    it("renders the correct calendar day for endDate in dd MMM yyyy format", () => {
      setupMocks([makeTrip({ id: 2, status: "ACTIVE", startDate: "2026-06-01", endDate: "2026-06-18" })]);
      render(<Dashboard />);
      // Correct: "18 Jun 2026" — naive parse under UTC-5 gives "17 Jun 2026"
      expect(screen.getByText(/18 Jun 2026/)).toBeInTheDocument();
    });

    it("renders startDate and endDate together in the expected range pattern", () => {
      setupMocks([makeTrip({ id: 3, status: "DRAFT", startDate: "2026-03-31", endDate: "2026-04-05" })]);
      render(<Dashboard />);
      expect(screen.getByText(/31 Mar/)).toBeInTheDocument();
      expect(screen.getByText(/05 Apr 2026/)).toBeInTheDocument();
    });

    it("does NOT show the off-by-one startDate that naive new Date() would produce", () => {
      setupMocks([makeTrip({ id: 4, status: "ACTIVE", startDate: "2026-01-15", endDate: "2026-01-20" })]);
      render(<Dashboard />);
      expect(screen.queryByText(/14 Jan/)).not.toBeInTheDocument();
    });

    it("does NOT show the off-by-one endDate that naive new Date() would produce", () => {
      setupMocks([makeTrip({ id: 4, status: "ACTIVE", startDate: "2026-01-15", endDate: "2026-06-18" })]);
      render(<Dashboard />);
      // Correct: "18 Jun 2026" — naive parse under UTC-5 gives "17 Jun 2026"
      expect(screen.queryByText(/17 Jun 2026/)).not.toBeInTheDocument();
      expect(screen.getByText(/18 Jun 2026/)).toBeInTheDocument();
    });

    it("handles the year boundary correctly: Dec 31 stays Dec 31, not Dec 30", () => {
      setupMocks([makeTrip({ id: 5, status: "ACTIVE", startDate: "2025-12-31", endDate: "2026-01-03" })]);
      render(<Dashboard />);
      expect(screen.getByText(/31 Dec/)).toBeInTheDocument();
      expect(screen.getByText(/03 Jan 2026/)).toBeInTheDocument();
    });
  });

  describe("approval queue section (pendingApprovalTrips — SUBMITTED trips, manager role)", () => {
    it("renders the correct startDate in the approval queue for a SUBMITTED trip", () => {
      setupMocks(
        [makeTrip({ id: 10, status: "SUBMITTED", startDate: "2026-02-28", endDate: "2026-03-05" })],
        "ADMIN",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການອະນຸມັດ");
      expect(within(section).getByText(/28 Feb/)).toBeInTheDocument();
    });

    it("renders the correct endDate in the approval queue for a SUBMITTED trip", () => {
      setupMocks(
        [makeTrip({ id: 10, status: "SUBMITTED", startDate: "2026-02-28", endDate: "2026-03-05" })],
        "ADMIN",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການອະນຸມັດ");
      expect(within(section).getByText(/05 Mar 2026/)).toBeInTheDocument();
    });

    it("does not show off-by-one startDate in approval queue (naive UTC-midnight shifts day back)", () => {
      setupMocks(
        [makeTrip({ id: 11, status: "SUBMITTED", startDate: "2026-06-18", endDate: "2026-06-25" })],
        "ADMIN",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການອະນຸມັດ");
      // Correct: "18 Jun" — naive UTC-midnight resolves to Jun 17 under UTC-5
      expect(within(section).getByText(/18 Jun/)).toBeInTheDocument();
      expect(within(section).queryByText(/17 Jun/)).not.toBeInTheDocument();
    });

    it("does not show off-by-one endDate in approval queue", () => {
      setupMocks(
        [makeTrip({ id: 11, status: "SUBMITTED", startDate: "2026-06-01", endDate: "2026-06-18" })],
        "ADMIN",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການອະນຸມັດ");
      // Correct: "18 Jun 2026" — naive parse gives "17 Jun 2026"
      expect(within(section).getByText(/18 Jun 2026/)).toBeInTheDocument();
      expect(within(section).queryByText(/17 Jun 2026/)).not.toBeInTheDocument();
    });
  });

  describe("clearance queue section (pendingClearTrips — APPROVED trips, finance role)", () => {
    it("renders the correct startDate in the clearance queue for an APPROVED trip", () => {
      setupMocks(
        [makeTrip({ id: 20, status: "APPROVED", startDate: "2026-05-01", endDate: "2026-05-10" })],
        "FINANCE",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການສະສາງ");
      expect(within(section).getByText(/01 May/)).toBeInTheDocument();
    });

    it("renders the correct endDate in the clearance queue for an APPROVED trip", () => {
      setupMocks(
        [makeTrip({ id: 20, status: "APPROVED", startDate: "2026-05-01", endDate: "2026-05-10" })],
        "FINANCE",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການສະສາງ");
      expect(within(section).getByText(/10 May 2026/)).toBeInTheDocument();
    });

    it("does not show off-by-one startDate in clearance queue (Jan 1 stays Jan 1, not Dec 31)", () => {
      setupMocks(
        [makeTrip({ id: 21, status: "APPROVED", startDate: "2026-01-01", endDate: "2026-01-07" })],
        "FINANCE",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການສະສາງ");
      // Correct: "01 Jan" — naive parse under UTC-5 gives "31 Dec" (previous year!)
      expect(within(section).getByText(/01 Jan/)).toBeInTheDocument();
      expect(within(section).queryByText(/31 Dec/)).not.toBeInTheDocument();
    });

    it("does not show off-by-one endDate in clearance queue", () => {
      setupMocks(
        [makeTrip({ id: 21, status: "APPROVED", startDate: "2026-05-01", endDate: "2026-06-18" })],
        "FINANCE",
      );
      render(<Dashboard />);
      const section = getQueueSection("ລໍຖ້າການສະສາງ");
      // Correct: "18 Jun 2026" — naive parse gives "17 Jun 2026"
      expect(within(section).getByText(/18 Jun 2026/)).toBeInTheDocument();
      expect(within(section).queryByText(/17 Jun 2026/)).not.toBeInTheDocument();
    });
  });
});
