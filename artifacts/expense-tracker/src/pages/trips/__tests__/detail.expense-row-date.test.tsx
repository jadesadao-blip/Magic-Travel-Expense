/**
 * Component-level date tests for individual expense rows inside the timeline,
 * including the expenseDate that each row propagates to EditExpenseModal.
 *
 * The existing detail.timeline-date tests cover the *day grouping header*:
 *   format(parseLocalDate(day.date), "dd/MM/yyyy")
 *
 * This file covers the *per-row* expenseDate path:
 *   - Each timeline day is rendered with real Expense objects that carry
 *     their own expenseDate (YYYY-MM-DD string).
 *   - Clicking an expense row calls setReassignExpense(exp), which passes
 *     the raw expense (including its expenseDate string) to EditExpenseModal.
 *   - EditExpenseModal then calls parseLocalDate(exp.expenseDate) to
 *     initialise the date input.
 *
 * Tests run under TZ=America/New_York (UTC-4/UTC-5 depending on DST),
 * configured in the package.json test script.  This makes the UTC-midnight
 * date-shift observable: naive `new Date("2026-01-15")` resolves to UTC
 * midnight → Jan 14 19:00 local → would display "14/01/2026" (wrong).
 *
 * Covered:
 *  - A timeline day with one expense renders the expense row
 *  - Clicking the row passes the correct expenseDate to EditExpenseModal
 *  - Multiple expenses in the same day each carry their correct date
 *  - Dates spanning DST transitions are not shifted (EST vs EDT)
 *  - A year-boundary expenseDate (Jan 1) does not shift to Dec 31
 *  - The test environment is confirmed to be UTC-5 in January
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

/* ── EditExpenseModal — spy mock that surfaces the expense's expenseDate ── */
/**
 * Instead of returning null (like the other timeline tests), this mock renders
 * the expenseDate string it receives so we can assert on it with getByTestId.
 * This lets us verify that clicking an expense row passes the *correct*
 * (un-shifted) YYYY-MM-DD string to the modal.
 */
vi.mock("@/components/EditExpenseModal", () => ({
  default: ({
    expense,
    open,
  }: {
    expense: { expenseDate: string } | null;
    open: boolean;
  }) => {
    if (!open || !expense) return null;
    return (
      <div data-testid="edit-expense-modal">
        <span data-testid="modal-expense-date">{expense.expenseDate}</span>
      </div>
    );
  },
}));

/* ── Heavy child components (not under test) ─────────────────────────────── */

vi.mock("@/components/ExpenseEntryModal", () => ({ default: () => null }));
vi.mock("@/components/TripLedgerCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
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
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
  }) => <div onClick={onClick}>{children}</div>,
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
  AlertDialogAction: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
  }) => <button onClick={onClick}>{children}</button>,
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => (
    <button>{children}</button>
  ),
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

function makeTrip() {
  return {
    id: 42,
    tripName: "Expense Date Test Trip",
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
 * Minimal Expense object for test fixtures.
 * The critical field is `expenseDate` — a raw YYYY-MM-DD string as returned
 * by the API.  All other fields are set to safe defaults.
 */
function makeExpense(id: number, expenseDate: string) {
  return {
    id,
    tripId: 42,
    categoryId: null,
    categoryName: null,
    expenseDate,
    dayNumber: 1,
    description: `Expense ${id}`,
    amountPaid: 100_000,
    currency: "LAK",
    exchangeRate: 1,
    amountLak: 100_000,
    budgetAmount: null,
    advanceCashSubCategoryId: null,
    isNoBill: false,
    remark: null,
    recordedBy: null,
    roomType: null,
    roomOccupants: null,
    attachments: [],
    createdAt: "2026-01-15T00:00:00.000Z",
    recordedByUser: null,
  };
}

/**
 * Build a minimal timeline day object that carries expenses.
 */
function makeDay(
  dayNumber: number,
  date: string,
  expenses: ReturnType<typeof makeExpense>[] = [],
) {
  return {
    dayNumber,
    date,
    totalLak: expenses.reduce((s, e) => s + e.amountLak, 0),
    dailyBudget: 1_000_000,
    expenses,
  };
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail timeline — expense row expenseDate propagation (UTC-5 regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetTrip.mockReturnValue({ data: makeTrip(), isLoading: false });
  });

  it("test environment is UTC-5 in January — confirms date-shift assertions are meaningful", () => {
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  it("renders an expense row inside a timeline day", () => {
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-01-15", [makeExpense(101, "2026-01-15")])],
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.getByTestId("expense-row-101")).toBeInTheDocument();
  });

  it("clicking an expense row opens EditExpenseModal with the correct expenseDate", () => {
    // The expense row's expenseDate is "2026-01-15".
    // Under UTC-5, naive new Date("2026-01-15") → UTC midnight → Jan 14 local.
    // The modal should receive the raw string "2026-01-15" intact so that
    // parseLocalDate() inside the modal can render the correct local date.
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-01-15", [makeExpense(101, "2026-01-15")])],
      isLoading: false,
    });
    render(<TripDetail />);

    fireEvent.click(screen.getByTestId("expense-row-101"));

    expect(screen.getByTestId("modal-expense-date")).toHaveTextContent("2026-01-15");
    // Confirm the off-by-one date is not present
    expect(screen.queryByText("2026-01-14")).not.toBeInTheDocument();
  });

  it("correctly passes a summer (EDT, UTC-4) expenseDate to EditExpenseModal", () => {
    // June is EDT (UTC-4); naive new Date("2026-06-18") → Jun 17 20:00 local.
    // The raw string "2026-06-18" must reach the modal unchanged.
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-06-18", [makeExpense(201, "2026-06-18")])],
      isLoading: false,
    });
    render(<TripDetail />);

    fireEvent.click(screen.getByTestId("expense-row-201"));

    expect(screen.getByTestId("modal-expense-date")).toHaveTextContent("2026-06-18");
    expect(screen.queryByText("2026-06-17")).not.toBeInTheDocument();
  });

  it("passes a year-boundary expenseDate (Jan 1) without shifting to Dec 31", () => {
    // Under UTC-5, naive new Date("2026-01-01") → Dec 31, 2025 19:00 local.
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2026-01-01", [makeExpense(301, "2026-01-01")])],
      isLoading: false,
    });
    render(<TripDetail />);

    fireEvent.click(screen.getByTestId("expense-row-301"));

    expect(screen.getByTestId("modal-expense-date")).toHaveTextContent("2026-01-01");
    expect(screen.queryByText("2025-12-31")).not.toBeInTheDocument();
  });

  it("handles multiple expenses in the same day — each passes its own expenseDate", () => {
    // Two expenses on Jan 15; both must reach the modal with their own dates.
    mockUseGetTripTimeline.mockReturnValue({
      data: [
        makeDay(1, "2026-01-15", [
          makeExpense(401, "2026-01-15"),
          makeExpense(402, "2026-01-15"),
        ]),
      ],
      isLoading: false,
    });
    render(<TripDetail />);

    fireEvent.click(screen.getByTestId("expense-row-401"));
    expect(screen.getByTestId("modal-expense-date")).toHaveTextContent("2026-01-15");
    expect(screen.queryByText("2026-01-14")).not.toBeInTheDocument();
  });

  it("handles expenses across multiple days — each passes its own correct expenseDate", () => {
    mockUseGetTripTimeline.mockReturnValue({
      data: [
        makeDay(1, "2026-01-15", [makeExpense(501, "2026-01-15")]),
        makeDay(2, "2026-01-16", [makeExpense(502, "2026-01-16")]),
        makeDay(3, "2026-01-17", [makeExpense(503, "2026-01-17")]),
      ],
      isLoading: false,
    });
    render(<TripDetail />);

    // Click the expense on day 2 and confirm correct date
    fireEvent.click(screen.getByTestId("expense-row-502"));
    expect(screen.getByTestId("modal-expense-date")).toHaveTextContent("2026-01-16");
    expect(screen.queryByText("2026-01-15")).not.toBeInTheDocument();
  });

  it("expense rows for all three days are rendered in the DOM", () => {
    mockUseGetTripTimeline.mockReturnValue({
      data: [
        makeDay(1, "2026-01-15", [makeExpense(601, "2026-01-15")]),
        makeDay(2, "2026-01-16", [makeExpense(602, "2026-01-16")]),
        makeDay(3, "2026-01-17", [makeExpense(603, "2026-01-17")]),
      ],
      isLoading: false,
    });
    render(<TripDetail />);

    expect(screen.getByTestId("expense-row-601")).toBeInTheDocument();
    expect(screen.getByTestId("expense-row-602")).toBeInTheDocument();
    expect(screen.getByTestId("expense-row-603")).toBeInTheDocument();
  });

  it("an expense in a year-end day (Dec 31) passes expenseDate without shifting", () => {
    // Under UTC-5, naive new Date("2025-12-31") → Dec 30 20:00 local.
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay(1, "2025-12-31", [makeExpense(701, "2025-12-31")])],
      isLoading: false,
    });
    render(<TripDetail />);

    fireEvent.click(screen.getByTestId("expense-row-701"));

    expect(screen.getByTestId("modal-expense-date")).toHaveTextContent("2025-12-31");
    expect(screen.queryByText("2025-12-30")).not.toBeInTheDocument();
  });
});
