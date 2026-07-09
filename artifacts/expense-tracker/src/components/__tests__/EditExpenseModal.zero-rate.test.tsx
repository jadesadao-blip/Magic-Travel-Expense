/**
 * Zero-rate validation tests for EditExpenseModal (edit flow).
 *
 * Verifies that the UI blocks updating an expense when the stored currency has
 * no configured exchange rate (or a zero rate) in the trip, BEFORE the request
 * reaches the API.
 *
 * Strategy
 * --------
 * - The "no-rate trip" has baseCurrency "LAK" and an empty exchangeRates array,
 *   so any non-LAK expense triggers noRateForCurrency=true immediately.
 * - The "zero-rate trip" has exchangeRates=[{currency:"THB",rate:0}].
 *   buildCurrencyRates skips entries with rate <= 0, so THB still won't appear
 *   in the currencyRates map — noRateForCurrency is true even here.
 * - The "rated trip" has exchangeRates=[{currency:"THB",rate:130}], so THB
 *   passes the guard and the mutation is allowed through.
 * - All external hooks are mocked; updateFn is a spy so we can assert it was
 *   never (or always) called.
 *
 * Covered (edit flow)
 *   ✓ Inline no-rate-warning is visible on open for a foreign-currency expense
 *     with no configured rate (missing rate)
 *   ✓ Inline no-rate-warning is visible on open for a foreign-currency expense
 *     where the trip rate is explicitly zero (zero rate)
 *   ✓ Clicking Save does NOT call the update-expense mutation when no rate is set
 *   ✓ A destructive toast is shown explaining the missing rate
 *   ✓ Warning is absent when the expense currency has a positive trip rate
 *   ✓ Clicking Save DOES call the update-expense mutation when the rate is valid
 *   ✓ A LAK expense on a no-rate trip saves without error (LAK always valid)
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  updateFn: vi.fn(),
  deleteFn: vi.fn(),
  uploadFn: vi.fn(),
  scanFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  return {
    useUpdateExpense: (opts?: {
      mutation?: {
        onSuccess?: (data: unknown) => void;
        onError?: (e: unknown) => void;
      };
    }) => ({
      isPending: false,
      mutate: (vars: unknown) => {
        Promise.resolve(mocks.updateFn(vars)).then(
          (data) => opts?.mutation?.onSuccess?.(data),
          (e: unknown) => opts?.mutation?.onError?.(e),
        );
      },
    }),
    useDeleteExpense: () => ({
      isPending: false,
      mutate: mocks.deleteFn,
    }),
    useRequestUploadUrl: () => ({
      isPending: false,
      mutateAsync: (vars: unknown) => mocks.uploadFn(vars),
    }),
    useScanReceipt: () => {
      const [isPending, setIsPending] = ReactMod.useState(false);
      return {
        isPending,
        mutateAsync: async (vars: unknown) => {
          setIsPending(true);
          try {
            return await mocks.scanFn(vars);
          } finally {
            setIsPending(false);
          }
        },
      };
    },
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
    getGetTripQueryKey: (id: number) => ["trip", id],
    getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
    getGetDashboardQueryKey: () => ["dashboard"],
    getGetSettlementPreviewQueryKey: (id: number) => ["settlement-preview", id],
    getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
    useListExchangeLogs: () => ({ data: { logs: [] } }),
    getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toastFn }),
}));

import EditExpenseModal from "../EditExpenseModal";
import type { TripDetail, Expense } from "@workspace/api-client-react";

const noRateTrip = {
  id: 20,
  name: "No-Rate Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [],
  categories: [{ id: 10, categoryName: "Food" }],
  participants: [],
} as unknown as TripDetail;

const zeroRateTrip = {
  id: 22,
  name: "Zero-Rate Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [{ currency: "THB", rate: 0 }],
  categories: [{ id: 10, categoryName: "Food" }],
  participants: [],
} as unknown as TripDetail;

const ratedTrip = {
  id: 21,
  name: "Rated Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [{ currency: "THB", rate: 130 }],
  categories: [{ id: 10, categoryName: "Food" }],
  participants: [],
} as unknown as TripDetail;

function makeTHBExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 99,
    expenseDate: "2026-06-01",
    description: "Bangkok meal",
    amountPaid: 500,
    currency: "THB",
    exchangeRate: 130,
    isNoBill: false,
    categoryId: 10,
    remark: null,
    budgetAmount: null,
    advanceCashSubCategoryId: null,
    roomType: null,
    roomOccupants: [],
    attachments: [],
    ...overrides,
  } as unknown as Expense;
}

function makeLAKExpense(): Expense {
  return {
    id: 100,
    expenseDate: "2026-06-01",
    description: "Local meal",
    amountPaid: 50000,
    currency: "LAK",
    exchangeRate: 1,
    isNoBill: false,
    categoryId: 10,
    remark: null,
    budgetAmount: null,
    advanceCashSubCategoryId: null,
    roomType: null,
    roomOccupants: [],
    attachments: [],
  } as unknown as Expense;
}

async function renderModal(trip: TripDetail, expense: Expense) {
  const result = render(
    <EditExpenseModal
      trip={trip}
      expense={expense}
      open={true}
      onOpenChange={() => {}}
    />,
  );
  // The modal opens in the read-only detail view; click the pencil to reveal
  // the edit form (rate warning + save button) that these tests exercise.
  const user = userEvent.setup();
  await user.click(screen.getByTestId("button-edit-expense"));
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateFn.mockResolvedValue({});
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true }) as Response),
  );
});

describe("EditExpenseModal zero-rate validation — edit flow", () => {
  it("shows the inline no-rate-warning when the expense currency has no trip rate (missing rate)", async () => {
    await renderModal(noRateTrip, makeTHBExpense());

    expect(screen.getByTestId("no-rate-warning")).toBeInTheDocument();
  });

  it("shows the inline no-rate-warning when the trip rate for the expense currency is zero", async () => {
    await renderModal(zeroRateTrip, makeTHBExpense({ exchangeRate: 0 }));

    expect(screen.getByTestId("no-rate-warning")).toBeInTheDocument();
  });

  it("does NOT call the update-expense mutation when there is no rate for the expense currency", async () => {
    const user = userEvent.setup();
    await renderModal(noRateTrip, makeTHBExpense());

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).not.toHaveBeenCalled();
  });

  it("does NOT call the update-expense mutation when the trip rate for the expense currency is zero", async () => {
    const user = userEvent.setup();
    await renderModal(zeroRateTrip, makeTHBExpense({ exchangeRate: 0 }));

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).not.toHaveBeenCalled();
  });

  it("shows a destructive toast when saving is blocked by a missing exchange rate", async () => {
    const user = userEvent.setup();
    await renderModal(noRateTrip, makeTHBExpense());

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("does NOT show the no-rate-warning when the expense currency has a positive trip rate", async () => {
    await renderModal(ratedTrip, makeTHBExpense({ exchangeRate: 130 }));

    expect(screen.queryByTestId("no-rate-warning")).not.toBeInTheDocument();
  });

  it("calls the update-expense mutation when the expense currency has a positive trip rate", async () => {
    const user = userEvent.setup();
    await renderModal(ratedTrip, makeTHBExpense({ exchangeRate: 130 }));

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);
    expect(mocks.updateFn).toHaveBeenCalledWith(
      expect.objectContaining({
        expenseId: 99,
        data: expect.objectContaining({ currency: "THB" }),
      }),
    );
  });

  it("saves a LAK expense successfully even when the trip has no foreign-currency rates configured", async () => {
    const user = userEvent.setup();
    await renderModal(noRateTrip, makeLAKExpense());

    expect(screen.queryByTestId("no-rate-warning")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);
  });
});
