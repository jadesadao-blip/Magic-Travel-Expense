/**
 * Component-level date-rendering tests for TripDetail (trips/detail.tsx).
 *
 * The trip detail header renders startDate/endDate with:
 *   format(parseLocalDate(trip.startDate), "dd/MM/yyyy")
 *   format(parseLocalDate(trip.endDate),   "dd/MM/yyyy")
 *
 * These tests run under TZ=America/New_York (UTC-5) — set via the `test`
 * script in package.json: `TZ=America/New_York vitest run`.
 *
 * Under UTC-5, a naive `new Date("2026-01-15")` resolves to Jan 14 at
 * 19:00 local time, so format() would emit "14/01/2026" instead of
 * "15/01/2026". parseLocalDate() avoids the shift by appending "T00:00:00"
 * to date-only strings, forcing local-midnight semantics.
 *
 * This suite is a dedicated regression guard: if parseLocalDate() were
 * removed or replaced with a naive parse in the detail header, these tests
 * would fail immediately.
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

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: () => ({ data: [], isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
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

/** Build a minimal TripDetail object the component can render without crashing. */
function makeTrip(startDate: string, endDate: string) {
  return {
    id: 42,
    tripName: "Test Trip",
    status: "ACTIVE",
    startDate,
    endDate,
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 1,
    baseCurrency: "LAK",
    totalBudget: 1_000_000,
    totalSpent: 200_000,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    myRole: "OWNER",
  };
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail — date rendering in the header (UTC-5 off-by-one regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("test environment is UTC-5 — confirms date-shift assertions are meaningful", () => {
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  it("renders startDate '2026-01-15' as '15/01/2026', not '14/01/2026'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-01-15", "2026-01-20"),
      isLoading: false,
    });
    render(<TripDetail />);
    // Correct local date — naive new Date("2026-01-15") under UTC-5 gives "14/01/2026"
    expect(screen.getByText(/15\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/14\/01\/2026/)).not.toBeInTheDocument();
  });

  it("renders endDate '2026-06-18' as '18/06/2026', not '17/06/2026'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-06-01", "2026-06-18"),
      isLoading: false,
    });
    render(<TripDetail />);
    // Correct: "18/06/2026" — naive parse under UTC-5 gives "17/06/2026"
    expect(screen.getByText(/18\/06\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/17\/06\/2026/)).not.toBeInTheDocument();
  });

  it("renders both dates together in the 'dd/MM/yyyy – dd/MM/yyyy' header pattern", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-03-31", "2026-04-05"),
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText(/31\/03\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/05\/04\/2026/)).toBeInTheDocument();
  });

  it("handles a year boundary: Jan 1 renders as '01/01/2026', not '31/12/2025'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-01-01", "2026-01-07"),
      isLoading: false,
    });
    render(<TripDetail />);
    // Under UTC-5 a naive parse of "2026-01-01" gives Dec 31 of the previous year
    expect(screen.getByText(/01\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/31\/12\/2025/)).not.toBeInTheDocument();
  });

  it("handles a year-end boundary: Dec 31 renders as '31/12/2025', not '30/12/2025'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2025-12-31", "2026-01-03"),
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText(/31\/12\/2025/)).toBeInTheDocument();
    expect(screen.queryByText(/30\/12\/2025/)).not.toBeInTheDocument();
  });

  it("renders a loading skeleton when the trip data has not yet arrived", () => {
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: true });
    render(<TripDetail />);
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
  });
});

/**
 * fmtDate regression guard — stats card section (lines 1116–1118 of detail.tsx).
 *
 * fmtDate appends "T00:00:00" to date-only strings before constructing a Date
 * so that toLocaleDateString returns the correct calendar date even in UTC-5.
 * Without the guard, "2026-01-15" → Jan 14 @ 19:00 local → "14 Jan 2026".
 *
 * The stats card renders startDate and endDate via fmtDate, e.g. "15 Jan 2026".
 * These tests confirm the correct day is shown and the off-by-one day is absent.
 */
describe("TripDetail — fmtDate in the stats card (UTC-5 off-by-one regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders startDate '2026-01-15' as '15 Jan 2026', not '14 Jan 2026'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-01-15", "2026-01-20"),
      isLoading: false,
    });
    render(<TripDetail />);
    // fmtDate output: toLocaleDateString("en-GB", {day:"2-digit",month:"short",year:"numeric"})
    expect(screen.getByText(/15 Jan 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/14 Jan 2026/)).not.toBeInTheDocument();
  });

  it("renders endDate '2026-06-18' as '18 Jun 2026', not '17 Jun 2026'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-06-01", "2026-06-18"),
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText(/18 Jun 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/17 Jun 2026/)).not.toBeInTheDocument();
  });

  it("handles a year boundary: '2026-01-01' renders as '01 Jan 2026', not '31 Dec 2025'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2026-01-01", "2026-01-07"),
      isLoading: false,
    });
    render(<TripDetail />);
    // Naive new Date("2026-01-01") under UTC-5 gives Dec 31, 2025
    expect(screen.getByText(/01 Jan 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/31 Dec 2025/)).not.toBeInTheDocument();
  });

  it("handles a year-end boundary: '2025-12-31' renders as '31 Dec 2025', not '30 Dec 2025'", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip("2025-12-31", "2026-01-03"),
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByText(/31 Dec 2025/)).toBeInTheDocument();
    expect(screen.queryByText(/30 Dec 2025/)).not.toBeInTheDocument();
  });
});
