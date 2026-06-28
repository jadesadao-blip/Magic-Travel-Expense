/**
 * Regression tests for the TripDetail Summary "ຄົງເຫຼືອ" (remaining balance)
 * card (trips/detail.tsx, Card 4 — data-testid="summary-card-balance").
 *
 * The remaining-balance card must reflect the RESERVE float only:
 *   balance = sum(advance-cash categories' allocatedAmountLak)
 *           − sum(advance-cash categories' spentAmount)
 *
 * The reserve float is drawn down ONLY by manual advance-cash spend
 * (category "ເງິນແຮ" or "V."-prefixed, not auto-generated). Auto per-diem
 * (ອັດຕາກິນ) and every other category (flight, accommodation, visa, …) charge
 * their own budget and must NOT reduce this card. The bug being guarded here is
 * the old formula `totalAdvance − trip.totalSpent`, which wrongly subtracted ALL
 * trip spend (including auto per-diem) from the reserve.
 *
 * Covered:
 *  - A non-reserve expense + auto per-diem do NOT reduce the remaining card
 *    (balance stays at reserve allocation − reserve spend).
 *  - The old all-spend value (totalAdvance − trip.totalSpent) is absent from the
 *    card.
 *  - A reserve (ເງິນແຮ) expense DOES reduce the remaining card.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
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

const RESERVE = "ເງິນແຮ";
const FLIGHT = "ຄ່າປີ້ຍົນ";
const PERDIEM = "ອັດຕາກິນ";

function makeCategory(
  id: number,
  categoryName: string,
  allocatedAmountLak: number,
  spentAmount: number,
) {
  return {
    id,
    tripId: 42,
    categoryName,
    subItem: null,
    currency: "LAK",
    allocatedAmount: allocatedAmountLak,
    allocatedAmountLak,
    spentAmount,
    remaining: allocatedAmountLak - spentAmount,
  };
}

function makeExpense(
  id: number,
  categoryId: number | null,
  categoryName: string | null,
  amountLak: number,
  isAutoGenerated: boolean,
) {
  return {
    id,
    tripId: 42,
    categoryId,
    categoryName,
    expenseDate: "2026-01-15",
    dayNumber: 1,
    description: `Expense ${id}`,
    amountPaid: amountLak,
    currency: "LAK",
    exchangeRate: 1,
    amountLak,
    budgetAmount: null,
    advanceCashSubCategoryId: null,
    isNoBill: false,
    isAutoGenerated,
    remark: null,
    recordedBy: null,
    roomType: null,
    roomOccupants: null,
    attachments: [],
    createdAt: "2026-01-15T00:00:00.000Z",
    recordedByUser: null,
  };
}

function makeDay(expenses: ReturnType<typeof makeExpense>[]) {
  return {
    dayNumber: 1,
    date: "2026-01-15",
    totalLak: expenses.reduce((s, e) => s + e.amountLak, 0),
    dailyBudget: 1_000_000,
    expenses,
  };
}

/**
 * Build a trip whose reserve category carries `reserveSpent` LAK of reserve
 * spend, while `totalSpent` is the (larger) all-category spend the server
 * reports for the whole trip.
 */
function makeTrip(reserveSpent: number, totalSpent: number) {
  return {
    id: 42,
    tripName: "Reserve Balance Test Trip",
    status: "ACTIVE",
    startDate: "2026-01-15",
    endDate: "2026-01-20",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 1,
    baseCurrency: "LAK",
    totalBudget: 20_000_000,
    totalSpent,
    noBillLimitLak: null,
    categories: [
      // Reserve (advance-cash) float: 10M allocated.
      makeCategory(1, RESERVE, 10_000_000, reserveSpent),
      // Non-reserve flight budget: 5M allocated, 3M spent.
      makeCategory(2, FLIGHT, 5_000_000, 3_000_000),
    ],
    participants: [],
    exchangeRates: [],
    myRole: "OWNER",
  };
}

function balanceCard() {
  return screen.getByTestId("summary-card-balance");
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail — ຄົງເຫຼືອ remaining-balance card is reserve-scoped", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("non-reserve expense + auto per-diem do NOT reduce the remaining card", () => {
    // Reserve allocation 10M, reserve spend 2M → remaining must be 8M.
    // trip.totalSpent is 5M (reserve 2M + flight 3M + auto per-diem etc.), which
    // the OLD buggy formula (totalAdvance − totalSpent = 5M) would have shown.
    mockUseGetTrip.mockReturnValue({
      data: makeTrip(2_000_000, 5_000_000),
      isLoading: false,
    });
    mockUseGetTripTimeline.mockReturnValue({
      data: [
        makeDay([
          makeExpense(101, 1, RESERVE, 2_000_000, false), // reserve spend
          makeExpense(102, 2, FLIGHT, 3_000_000, false), // non-reserve
          makeExpense(103, null, PERDIEM, 1_000_000, true), // auto per-diem
        ]),
      ],
      isLoading: false,
    });
    render(<TripDetail />);

    const card = within(balanceCard());
    expect(card.getByTestId("card-balance-LAK")).toHaveTextContent("8.0M₭");
    // The old all-spend value must NOT appear in the remaining card.
    expect(card.queryByText("5.0M₭")).not.toBeInTheDocument();
  });

  it("balance is unchanged whether or not non-reserve/auto rows exist", () => {
    // Same reserve numbers, but NO non-reserve or auto expenses recorded.
    mockUseGetTrip.mockReturnValue({
      data: makeTrip(2_000_000, 2_000_000),
      isLoading: false,
    });
    mockUseGetTripTimeline.mockReturnValue({
      data: [makeDay([makeExpense(201, 1, RESERVE, 2_000_000, false)])],
      isLoading: false,
    });
    render(<TripDetail />);

    const card = within(balanceCard());
    expect(card.getByTestId("card-balance-LAK")).toHaveTextContent("8.0M₭");
  });

  it("a reserve (ເງິນແຮ) expense DOES reduce the remaining card", () => {
    // Reserve spend rises to 6M → remaining drops to 4M.
    mockUseGetTrip.mockReturnValue({
      data: makeTrip(6_000_000, 9_000_000),
      isLoading: false,
    });
    mockUseGetTripTimeline.mockReturnValue({
      data: [
        makeDay([
          makeExpense(301, 1, RESERVE, 6_000_000, false),
          makeExpense(302, 2, FLIGHT, 3_000_000, false),
        ]),
      ],
      isLoading: false,
    });
    render(<TripDetail />);

    const card = within(balanceCard());
    expect(card.getByTestId("card-balance-LAK")).toHaveTextContent("4.0M₭");
    expect(card.queryByText("8.0M₭")).not.toBeInTheDocument();
  });
});
