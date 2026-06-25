/**
 * Regression test for the ເງິນແຮ (reserve / category "V.") row in the trip
 * detail "by category" breakdown.
 *
 * The bug this guards against: the reserve breakdown row used to show the
 * DISBURSED advance cash instead of the RECORDED reserve expenses. That made
 * "ຈ່າຍຈິງ" (actual spend) ignore recorded reserve expenses while the advance
 * disbursement inflated it — and it surfaced a "ຍັງບໍ່ໄດ້ຮັບ" (not yet
 * received) warning on the row.
 *
 * The fix renders the reserve group through the SAME generic category row as
 * every other category, so "ຈ່າຍຈິງ" reflects the summed recorded expenses
 * (`spentAmount`) — never the disbursed advance amount — and the row carries no
 * "not received" warning (that warning lives only on the summary card).
 *
 * This test renders the real TripDetail page for a trip that has BOTH an
 * advance-cash disbursement (8,000,000 ₭) and recorded reserve expenses
 * (1,200,000 ₭ against a 5,000,000 ₭ plan) and asserts the reserve breakdown
 * row shows the recorded spend, the bar reflects spent ÷ planned (24%), and the
 * "not received" warning is absent from the row.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const RESERVE_PLANNED_LAK = 5_000_000;
const RESERVE_RECORDED_LAK = 1_200_000;
const DISBURSED_ADVANCE_LAK = 8_000_000;

const { TRIP, USER } = vi.hoisted(() => ({
  TRIP: {
    id: 1,
    tripName: "ການເດີນທາງທົດສອບ",
    status: "ACTIVE",
    ownerId: 1,
    ownerName: "ເຈົ້າຂອງ",
    destination: "ນະຄອນຫຼວງວຽງຈັນ",
    projectCode: "PRJ-1",
    baseCurrency: "LAK",
    startDate: "2026-06-01",
    endDate: "2026-06-03",
    totalBudget: 8_000_000,
    totalSpent: 1_700_000,
    noBillLimitLak: 0,
    planEdited: false,
    rejectionNote: null,
    participants: [],
    exchangeRates: [],
    categories: [
      {
        id: 1,
        categoryName: "ຄ່າອາຫານ",
        subItem: null,
        currency: "LAK",
        allocatedAmount: 3_000_000,
        allocatedAmountLak: 3_000_000,
        spentAmount: 500_000,
      },
      {
        id: 2,
        categoryName: "ເງິນແຮ",
        subItem: null,
        currency: "LAK",
        allocatedAmount: 5_000_000,
        allocatedAmountLak: 5_000_000,
        spentAmount: 1_200_000,
      },
    ],
  },
  USER: { id: 1, role: "STAFF", name: "ເຈົ້າຂອງ" },
}));

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "1" }],
  useLocation: () => ["/trips/1", vi.fn()],
  Link: ({ children, ...rest }: { children: ReactNode }) => (
    <a {...rest}>{children}</a>
  ),
}));

const queryResult = (data: unknown) => ({
  data,
  isLoading: false,
  isError: false,
  error: null,
  isFetching: false,
  isSuccess: true,
  dataUpdatedAt: Date.now(),
  refetch: vi.fn(),
});
const mutationResult = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: () => queryResult(TRIP),
  getGetTripQueryKey: () => ["trip", 1],
  useGetTripTimeline: () => queryResult([]),
  getGetTripTimelineQueryKey: () => ["timeline", 1],
  useGetCurrentUser: () => queryResult(USER),
  getGetCurrentUserQueryKey: () => ["current-user"],
  useTransitionTripStatus: () => mutationResult(),
  useDeleteTrip: () => mutationResult(),
  getListTripsQueryKey: () => ["trips"],
  getGetDashboardQueryKey: () => ["dashboard"],
  useGetTripCollaborators: () => queryResult([]),
  getGetTripCollaboratorsQueryKey: () => ["collaborators", 1],
  useAddTripCollaborator: () => mutationResult(),
  useRemoveTripCollaborator: () => mutationResult(),
  useSearchUsers: () => queryResult([]),
  getSearchUsersQueryKey: () => ["search-users"],
}));

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/use-refetch-indicator", () => ({
  useRefetchIndicator: () => false,
  useLastRefreshed: () => ({}),
}));
vi.mock("@/components/RefreshIndicator", () => ({ RefreshIndicator: () => null }));
vi.mock("@/components/ExpenseEntryModal", () => ({ default: () => null }));
vi.mock("@/components/TripLedgerCard", () => ({ default: () => null }));
vi.mock("@/components/EditExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExchangeLogCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
vi.mock("@/components/AdvanceCashDisbursementsCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
vi.mock("@/components/BalanceDirectionBanner", () => ({ BalanceDirectionBanner: () => null }));

import TripDetail from "@/pages/trips/detail";

function jsonResponse(data: unknown) {
  return Promise.resolve({ ok: true, json: () => Promise.resolve(data) } as Response);
}

beforeEach(() => {
  global.fetch = vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/advance-cash-sub-categories")) return jsonResponse([]);
    if (url.includes("/advance-cash")) {
      return jsonResponse({
        records: [{ amount: DISBURSED_ADVANCE_LAK, currency: "LAK", amountLak: DISBURSED_ADVANCE_LAK }],
        totalAdvanceLak: DISBURSED_ADVANCE_LAK,
      });
    }
    if (url.includes("/history")) return jsonResponse([]);
    return jsonResponse({});
  }) as unknown as typeof fetch;
});

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TripDetail />
    </QueryClientProvider>,
  );
}

// The breakdown lists non-advance groups first, then advance-cash groups, so the
// single reserve row is the 2nd category → its progress bar is `cat-bar-fill-2`.
// `cat-bar-fill-1` is the ordinary ຄ່າອາຫານ category.
function getReserveRow(): HTMLElement {
  const bar = screen.getByTestId("cat-bar-fill-2");
  const row = bar.closest("[class*='py-3.5']") as HTMLElement | null;
  if (!row) throw new Error("reserve breakdown row container not found");
  return row;
}

describe("reserve (ເງິນແຮ) by-category breakdown row", () => {
  it("shows the recorded reserve spend as ຈ່າຍຈິງ, not the disbursed advance", () => {
    renderPage();
    const row = getReserveRow();

    // The row names the reserve category.
    expect(within(row).getByText("ເງິນແຮ")).toBeInTheDocument();
    // "ຈ່າຍຈິງ" = summed recorded reserve expenses (spentAmount), 1,200,000 ₭.
    expect(row).toHaveTextContent(/1,200,000/);
    // It must NOT show the disbursed advance amount (8,000,000 ₭).
    expect(row).not.toHaveTextContent(/8,000,000/);
  });

  it("progress bar reflects recorded spend ÷ planned (24%)", () => {
    renderPage();
    const bar = screen.getByTestId("cat-bar-fill-2");
    const expectedPct = Math.min((RESERVE_RECORDED_LAK / RESERVE_PLANNED_LAK) * 100, 100);
    expect(expectedPct).toBe(24);
    expect(bar).toHaveStyle({ width: `${expectedPct}%` });
  });

  it("does not show the ‘ຍັງບໍ່ໄດ້ຮັບ’ (not received) warning on the row", () => {
    renderPage();
    const row = getReserveRow();
    expect(row).not.toHaveTextContent("ຍັງບໍ່ໄດ້ຮັບ");
    expect(within(row).queryByTestId("advance-not-received")).toBeNull();
  });
});
