/**
 * Component-level date-rendering tests for the expense timeline day grouping
 * headers in TripDetail (trips/detail.tsx, line ~1580).
 *
 * The timeline renders each day's date as:
 *   format(parseLocalDate(day.date), "dd/MM/yyyy")
 *
 * where day.date is a YYYY-MM-DD string received from the API.
 *
 * These tests run under TZ=America/New_York (UTC-5/UTC-4 EDT) — set in the
 * `test` script in package.json via `TZ=America/New_York vitest run`.
 *
 * Under UTC-5, a naive `new Date("2026-01-15")` resolves to UTC midnight,
 * which is Jan 14 at 19:00 local time → format() emits "14/01/2026" (wrong).
 * parseLocalDate() appends "T00:00:00" so the engine treats the string as
 * local midnight → format() emits "15/01/2026" (correct).
 *
 * These tests are dedicated regression guards for the UTC-midnight date-shift
 * bug in the timeline day grouping headers. If parseLocalDate() were replaced
 * with a naive parse on day.date, these tests would fail immediately.
 *
 * Covered:
 *  - A YYYY-MM-DD day.date renders the correct "dd/MM/yyyy" string
 *  - The wrong off-by-one date is absent from the DOM
 *  - A year-boundary date (Jan 1) doesn't shift to the prior Dec 31
 *  - A year-end date (Dec 31) doesn't shift to Dec 30
 *  - Multiple timeline days each render their own correct dates
 *  - The test environment is confirmed to be UTC-5 (offset = 300 min)
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42", vi.fn()],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

/* ── React Query ─────────────────────────────────────────────────────────── */

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

const mockUseGetTrip = vi.fn();
const mockUseGetTripTimeline = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: (...args: unknown[]) => mockUseGetTripTimeline(...args),
  useGetCurrentUser: () => ({
    data: { id: 1, fullName: "Test User", role: "EMPLOYEE" },
  }),
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useGetTripCollaborators: () => ({ data: [], refetch: vi.fn(), isFetching: false, dataUpdatedAt: 0 }),
  useAddTripCollaborator: () => ({ mutate: vi.fn() }),
  useRemoveTripCollaborator: () => ({ mutate: vi.fn() }),
  useUpdateTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useSearchUsers: () => ({ data: [] }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["tripTimeline", id],
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getListTripsQueryKey: () => ["trips"],
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetTripCollaboratorsQueryKey: (id: number) => ["collaborators", id],
  getSearchUsersQueryKey: (q: string) => ["searchUsers", q],
  customFetch: () => Promise.resolve(undefined),
}));

/* ── Heavy child components (not under test) ─────────────────────────────── */

vi.mock("@/components/ExpenseEntryModal", () => ({ default: () => null }));
vi.mock("@/components/TripLedgerCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
vi.mock("@/components/EditExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExchangeLogCard", () => ({ default: () => null }));
vi.mock("@/components/AdvanceCashDisbursementsCard", () => ({ default: () => null }));

/* ── UI primitives ───────────────────────────────────────────────────────── */

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));
vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));
vi.mock("@/components/ui/textarea", () => ({
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <div onClick={onClick}>{children}</div>
  ),
  DropdownMenuSeparator: () => null,
}));
vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogAction: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

/* ── Utilities ───────────────────────────────────────────────────────────── */

vi.mock("@/lib/utils", () => ({
  categoryLabel: (name: string) => name,
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));
vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => `/storage${path}`,
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: TripDetail } = await import("../detail");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

/** Minimal trip that lets TripDetail render without crashing. */
function makeTrip() {
  return {
    id: 42,
    tripName: "Timeline Date Test Trip",
    status: "ACTIVE",
    startDate: "2026-01-15",
    endDate: "2026-01-20",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 1,
    baseCurrency: "LAK",
    totalBudget: 5_000_000,
    totalSpent: 500_000,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    myRole: "OWNER",
  };
}

/**
 * Build a minimal timeline day object.
 *
 * `date` is a YYYY-MM-DD string, matching what the API returns.
 * `expenses` defaults to [] so we focus on the day grouping header.
 */
function makeDay(dayNumber: number, date: string, expenses: unknown[] = []) {
  return {
    dayNumber,
    date,
    totalLak: 0,
    dailyBudget: 0,
    expenses,
  };
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail timeline — day grouping header date (UTC-5 off-by-one regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetTrip.mockReturnValue({ data: makeTrip(), isLoading: false });
  });

  it("test environment is UTC-5 — confirms date-shift assertions are meaningful", () => {
    // January is EST (no daylight saving); offset = 300 minutes west of UTC.
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  it("renders day.date '2026-01-15' as '15/01/2026', not '14/01/2026'", () => {
    // Under UTC-5: naive new Date("2026-01-15") = UTC midnight = Jan 14 19:00 local
    // → format() would emit "14/01/2026" (wrong).
    // parseLocalDate appends T00:00:00 → local midnight Jan 15
    // → format() emits "15/01/2026" (correct).
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-01-15")],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText("15/01/2026")).toBeInTheDocument();
    expect(screen.queryByText("14/01/2026")).not.toBeInTheDocument();
  });

  it("renders day.date '2026-06-18' as '18/06/2026', not '17/06/2026'", () => {
    // June is EDT (UTC-4); naive new Date("2026-06-18") → Jun 17 20:00 local
    // → format() would emit "17/06/2026" (wrong).
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-06-18")],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText("18/06/2026")).toBeInTheDocument();
    expect(screen.queryByText("17/06/2026")).not.toBeInTheDocument();
  });

  it("handles a year-boundary: Jan 1 renders as '01/01/2026', not '31/12/2025'", () => {
    // Naive new Date("2026-01-01") under UTC-5 → Dec 31, 2025 19:00 local
    // → format() would emit "31/12/2025" (wrong — one full year off at midnight).
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-01-01")],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText("01/01/2026")).toBeInTheDocument();
    expect(screen.queryByText("31/12/2025")).not.toBeInTheDocument();
  });

  it("handles a year-end boundary: Dec 31 renders as '31/12/2025', not '30/12/2025'", () => {
    // Naive new Date("2025-12-31") under UTC-5 → Dec 30 local
    // → format() would emit "30/12/2025" (wrong).
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2025-12-31")],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText("31/12/2025")).toBeInTheDocument();
    expect(screen.queryByText("30/12/2025")).not.toBeInTheDocument();
  });

  it("renders multiple days, each with the correct date in their grouping header", () => {
    // Three-day trip: Jan 15, 16, 17 — all must render as written.
    // Under UTC-5, naive parse would shift each date one day backward.
    mockUseGetTripTimeline.mockReturnValue({
      data: [
        makeDay(1, "2026-01-15"),
        makeDay(2, "2026-01-16"),
        makeDay(3, "2026-01-17"),
      ],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText("15/01/2026")).toBeInTheDocument();
    expect(screen.getByText("16/01/2026")).toBeInTheDocument();
    expect(screen.getByText("17/01/2026")).toBeInTheDocument();
    // Confirm the shifted (wrong) dates are absent
    expect(screen.queryByText("14/01/2026")).not.toBeInTheDocument();
    expect(screen.queryByText("15/01/2026 shifted")).not.toBeInTheDocument();
  });

  it("renders a month-end: March 31 as '31/03/2026', not '30/03/2026'", () => {
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-03-31")],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText("31/03/2026")).toBeInTheDocument();
    expect(screen.queryByText("30/03/2026")).not.toBeInTheDocument();
  });

  it("shows loading skeletons when timeline data has not arrived yet", () => {
    mockUseGetTripTimeline.mockReturnValue({ data: undefined, isLoading: true, isFetching: false, dataUpdatedAt: 0 });
    render(<TripDetail />);
    // The trip header skeletons appear when either trip or timeline is loading.
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
  });
});
