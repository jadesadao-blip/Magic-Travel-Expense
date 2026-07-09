/**
 * Component tests: participant picker rows in ExpenseEntryModal /
 * EditExpenseModal render the gender title + nickname when present and degrade
 * to the plain name when those fields are absent (external guests / legacy
 * participants).
 *
 * The data-layer hooks from `@workspace/api-client-react` are mocked so the
 * suite runs offline. We only exercise the picker dropdown rows; no save is
 * performed.
 *
 * Covered:
 *  - ExpenseEntryModal per-person picker (flight category): a participant with
 *    gender+nickname shows "ທ້າວ Name (Nick)"; an external guest with neither
 *    shows the plain name (no stray "undefined", "()", or leading space).
 *  - EditExpenseModal accommodation occupant picker: same contract.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  const noopMutation = () => ({ isPending: false, mutate: vi.fn() });
  return {
    useCreateExpense: noopMutation,
    useUpdateExpense: noopMutation,
    useDeleteExpense: noopMutation,
    useRequestUploadUrl: () => ({ isPending: false, mutateAsync: vi.fn() }),
    useScanReceipt: () => {
      const [isPending] = ReactMod.useState(false);
      return { isPending, mutateAsync: vi.fn() };
    },
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
    useListExchangeLogs: () => ({ data: { logs: [] } }),
    getGetTripQueryKey: (id: number) => ["trip", id],
    getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
    getGetDashboardQueryKey: () => ["dashboard"],
    getGetSettlementPreviewQueryKey: (id: number) => ["settlement-preview", id],
    getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
    getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import ExpenseEntryModal from "../ExpenseEntryModal";
import EditExpenseModal from "../EditExpenseModal";
import type { TripDetail, Expense } from "@workspace/api-client-react";

/** Participants: one fully-populated, one external guest with no gender/nick. */
const participants = [
  { userId: 1, userName: "Somchai", role: "EMPLOYEE", accommodationRate: 0, gender: "MALE", nickName: "Chai" },
  { userId: 2, userName: "Noy", role: "EMPLOYEE", accommodationRate: 0, gender: "FEMALE", nickName: null },
  { userId: 3, userName: "Bob External", role: "EMPLOYEE", accommodationRate: 0, gender: null, nickName: null },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ExpenseEntryModal per-person picker — participant name rendering", () => {
  const flightTrip = {
    id: 1,
    name: "Flight Trip",
    startDate: "2026-01-01T00:00:00.000Z",
    endDate: "2026-12-31T00:00:00.000Z",
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ id: 10, categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ" }],
    participants,
  } as unknown as TripDetail;

  it("shows title + nickname when present and the plain name for an external guest", async () => {
    const user = userEvent.setup();
    render(<ExpenseEntryModal trip={flightTrip} open={true} onOpenChange={() => {}} />);

    // Open the per-person picker dropdown.
    await user.click(screen.getByTestId("people-trigger"));

    expect(screen.getByText("ທ້າວ Somchai (Chai)")).toBeInTheDocument();
    expect(screen.getByText("ນາງ Noy")).toBeInTheDocument();

    const guest = screen.getByText("Bob External");
    expect(guest).toBeInTheDocument();
    expect(guest.textContent).not.toContain("undefined");
    expect(guest.textContent).not.toContain("()");
    expect(guest.textContent!.startsWith(" ")).toBe(false);
  });

  it("does not render empty parens for a participant missing a nickname", async () => {
    const user = userEvent.setup();
    render(<ExpenseEntryModal trip={flightTrip} open={true} onOpenChange={() => {}} />);

    await user.click(screen.getByTestId("people-trigger"));

    const noNick = screen.getByText("ນາງ Noy");
    expect(noNick.textContent).not.toContain("()");
  });
});

describe("EditExpenseModal accommodation occupant picker — participant name rendering", () => {
  const accomTrip = {
    id: 1,
    name: "Accom Trip",
    startDate: "2026-01-01T00:00:00.000Z",
    endDate: "2026-12-31T00:00:00.000Z",
    baseCurrency: "LAK",
    exchangeRates: [],
    categories: [{ id: 10, categoryName: "ຄ່າທີ່ພັກ" }],
    participants,
  } as unknown as TripDetail;

  const expense = {
    id: 42,
    expenseDate: "2026-06-01",
    description: "Hotel",
    amountPaid: 100,
    currency: "LAK",
    exchangeRate: 1,
    isNoBill: false,
    categoryId: 10,
    remark: null,
    budgetAmount: null,
    advanceCashSubCategoryId: null,
    roomType: null,
    roomOccupants: null,
    attachments: [],
  } as unknown as Expense;

  it("shows title + nickname when present and the plain name for an external guest", async () => {
    const user = userEvent.setup();
    render(
      <EditExpenseModal trip={accomTrip} expense={expense} open={true} onOpenChange={() => {}} />,
    );

    // The modal opens in read-only detail view; click the pencil to reveal the
    // edit form (which contains the accommodation occupant picker).
    await user.click(screen.getByTestId("button-edit-expense"));

    // Open the occupant picker dropdown.
    await user.click(screen.getByTestId("occupants-trigger"));

    expect(screen.getByText("ທ້າວ Somchai (Chai)")).toBeInTheDocument();
    expect(screen.getByText("ນາງ Noy")).toBeInTheDocument();

    const guest = screen.getByText("Bob External");
    expect(guest).toBeInTheDocument();
    expect(guest.textContent).not.toContain("undefined");
    expect(guest.textContent).not.toContain("()");
    expect(guest.textContent!.startsWith(" ")).toBe(false);
  });
});
