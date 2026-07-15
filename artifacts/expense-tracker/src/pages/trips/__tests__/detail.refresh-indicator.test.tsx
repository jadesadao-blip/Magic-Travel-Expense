/**
 * Unit tests asserting that the <RefreshIndicator> appears in the
 * budget/ledger section header of TripDetail (trips/detail.tsx).
 *
 * The section header is:
 *   <div>
 *     <h3>ສ່ວນທຸລະກຳ</h3>
 *     <RefreshIndicator {...tripRefresh} />
 *   </div>
 *
 * where tripRefresh = useLastRefreshed(isFetchingTrip, tripUpdatedAt).
 *
 * RefreshIndicator renders:
 *   - A Loader2 SVG (animate-spin) when isFetching === true
 *   - A <span> with "{N}s ago" when isFetching === false and secondsAgo >= 5
 *   - A <span> with "ໄໝ່ສຸດ" when isFetching === false and 0 < secondsAgo < 5
 *   - null when secondsAgo === 0 and not fetching
 *
 * We mock the hook so we can drive both states deterministically without
 * relying on timers or refetch cycles.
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
  useQuery: () => ({ data: undefined, isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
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

/* ── use-refetch-indicator hook ──────────────────────────────────────────── */

const mockUseRefetchIndicator = vi.fn<() => boolean>();
const mockUseLastRefreshed = vi.fn<
  () => { isFetching: boolean; secondsAgo: number }
>();

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useRefetchIndicator: (...args: unknown[]) => mockUseRefetchIndicator(...(args as [])),
  useLastRefreshed: (...args: unknown[]) => mockUseLastRefreshed(...(args as [])),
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
    tripName: "Refresh Indicator Test Trip",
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
 * Return the element that wraps the budget section header:
 *   <div class="..."><h3>ສ່ວນທຸລະກຳ</h3> <RefreshIndicator /></div>
 *
 * We find the heading text and walk up to its parent container.
 */
function getBudgetSectionHeader(): HTMLElement {
  const heading = screen.getByText("ສ່ວນທຸລະກຳ");
  const parent = heading.parentElement;
  if (!parent) throw new Error("Budget section header parent not found");
  return parent;
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail budget section — RefreshIndicator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseRefetchIndicator.mockReturnValue(false);
    mockUseGetTrip.mockReturnValue({
      data: makeTrip(),
      isLoading: false,
      isFetching: false,
      dataUpdatedAt: 0,
    });
    mockUseGetTripTimeline.mockReturnValue({
      data: [],
      isLoading: false,
      isFetching: false,
      dataUpdatedAt: 0,
    });
  });

  it("renders the budget section header with the 'ສ່ວນທຸລະກຳ' heading", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<TripDetail />);

    const header = getBudgetSectionHeader();
    expect(header).toBeInTheDocument();
    expect(within(header).getByText("ສ່ວນທຸລະກຳ")).toBeInTheDocument();
  });

  it("shows a spinner in the budget section header when the trip query is fetching", () => {
    // Simulate an active background refetch: isFetching=true, secondsAgo=0.
    mockUseLastRefreshed.mockReturnValue({ isFetching: true, secondsAgo: 0 });
    render(<TripDetail />);

    const header = getBudgetSectionHeader();

    // RefreshIndicator renders <Loader2> (a lucide SVG) when isFetching is true.
    // Lucide icons are rendered as <svg> elements in jsdom.
    const svg = header.querySelector("svg");
    expect(svg).not.toBeNull();
    // The spinner carries the animate-spin class.
    expect(svg).toHaveClass("animate-spin");
  });

  it("shows no spinner and no timestamp in the budget section header when idle with no data", () => {
    // secondsAgo=0 and isFetching=false → RefreshIndicator returns null.
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<TripDetail />);

    const header = getBudgetSectionHeader();
    expect(header.querySelector("svg")).toBeNull();
    expect(within(header).queryByText(/ago/)).not.toBeInTheDocument();
    expect(within(header).queryByText("ໄໝ່ສຸດ")).not.toBeInTheDocument();
  });

  it("shows '10s ago' in the budget section header after a fetch completes 10 seconds ago", () => {
    // secondsAgo=10 >= 5 → RefreshIndicator renders "{10}s ago".
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 10 });
    render(<TripDetail />);

    const header = getBudgetSectionHeader();
    expect(within(header).getByText("10s ago")).toBeInTheDocument();
    expect(header.querySelector("svg")).toBeNull();
  });

  it("shows 'ໄໝ່ສຸດ' in the budget section header when the data is very fresh (< 5s ago)", () => {
    // secondsAgo=3 < 5 → RefreshIndicator renders "ໄໝ່ສຸດ" (Lao for "latest").
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 3 });
    render(<TripDetail />);

    const header = getBudgetSectionHeader();
    expect(within(header).getByText("ໄໝ່ສຸດ")).toBeInTheDocument();
    expect(header.querySelector("svg")).toBeNull();
  });

  it("transitions from spinner to timestamp: re-render with completed fetch shows timestamp", () => {
    // First render: fetching in progress.
    mockUseLastRefreshed.mockReturnValue({ isFetching: true, secondsAgo: 0 });
    const { rerender } = render(<TripDetail />);

    const headerDuringFetch = getBudgetSectionHeader();
    expect(headerDuringFetch.querySelector("svg")).not.toBeNull();
    expect(headerDuringFetch.querySelector("svg")).toHaveClass("animate-spin");

    // Second render: fetch completed 7 seconds ago.
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 7 });
    rerender(<TripDetail />);

    const headerAfterFetch = getBudgetSectionHeader();
    expect(headerAfterFetch.querySelector("svg")).toBeNull();
    expect(within(headerAfterFetch).getByText("7s ago")).toBeInTheDocument();
  });
});
