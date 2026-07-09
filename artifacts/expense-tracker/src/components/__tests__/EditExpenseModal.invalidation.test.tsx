/**
 * Invalidation tests for EditExpenseModal (web — edit and delete flows).
 *
 * Verifies that queryClient.invalidateQueries is called with the trip
 * summary, timeline, and trip query keys after a successful expense update
 * or delete.
 *
 * Strategy
 * --------
 * - Hoist a shared `invalidateQueries` spy so every call to
 *   `useQueryClient()` returns the SAME spy instance (a fresh `vi.fn()` per
 *   call would make cross-call assertions impossible).
 * - Mock `useUpdateExpense` and `useDeleteExpense` to accept and invoke the
 *   `mutation.onSuccess` callback, so the component's real invalidation
 *   logic runs in the test environment.
 * - For the edit path: render the modal with a pre-populated expense and
 *   click Save.  The default values satisfy all guards, so no extra fields
 *   need to be filled.
 * - For the delete path: click the delete button, then confirm — this
 *   triggers the real `onSuccess` handler that fires invalidations.
 *
 * Covered
 *   ✓ Edit flow   → getGetTripSummaryQueryKey(tripId) invalidated
 *   ✓ Edit flow   → getGetTripTimelineQueryKey(tripId) invalidated
 *   ✓ Edit flow   → getGetTripQueryKey(tripId) invalidated
 *   ✓ Edit flow   → getGetDashboardQueryKey() invalidated
 *   ✓ Delete flow → getGetTripSummaryQueryKey(tripId) invalidated
 *   ✓ Delete flow → getGetTripTimelineQueryKey(tripId) invalidated
 *   ✓ Delete flow → getGetTripQueryKey(tripId) invalidated
 *   ✓ Delete flow → getGetDashboardQueryKey() invalidated
 *   ✓ Edit failure → invalidateQueries NOT called
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  updateFn: vi.fn(),
  deleteFn: vi.fn(),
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
    useDeleteExpense: (opts?: {
      mutation?: {
        onSuccess?: () => void;
        onError?: (e: unknown) => void;
      };
    }) => ({
      isPending: false,
      mutate: (vars: unknown) => {
        Promise.resolve(mocks.deleteFn(vars)).then(
          () => opts?.mutation?.onSuccess?.(),
          (e: unknown) => opts?.mutation?.onError?.(e),
        );
      },
    }),
    useScanReceipt: () => {
      const [isPending, setIsPending] = ReactMod.useState(false);
      return {
        isPending,
        mutateAsync: async () => {
          setIsPending(true);
          try {
            return await Promise.resolve(null);
          } finally {
            setIsPending(false);
          }
        },
      };
    },
    useRequestUploadUrl: () => ({
      isPending: false,
      mutateAsync: vi.fn().mockResolvedValue({
        uploadURL: "https://example.com/upload",
        objectPath: "uploads/receipt.jpg",
      }),
    }),
    useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
    getGetTripQueryKey: (id: number) => ["trip", id],
    getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
    getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
    getGetSettlementPreviewQueryKey: (id: number) => ["settlement-preview", id],
    getGetDashboardQueryKey: () => ["dashboard"],
    useListExchangeLogs: () => ({ data: { logs: [] } }),
    getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toastFn }),
}));

import EditExpenseModal from "../EditExpenseModal";
import type { TripDetail, Expense } from "@workspace/api-client-react";

const TRIP_ID = 7;

const trip = {
  id: TRIP_ID,
  name: "Test Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [],
  categories: [{ id: 10, categoryName: "Food", allocatedAmountLak: 500_000 }],
  participants: [],
  totalSpent: 0,
} as unknown as TripDetail;

const expense: Expense = {
  id: 42,
  expenseDate: "2026-06-15",
  description: "Lunch",
  amountPaid: 80_000,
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

async function renderModal() {
  const result = render(
    <EditExpenseModal
      trip={trip}
      expense={expense}
      open={true}
      onOpenChange={() => {}}
    />,
  );
  // The modal opens in the read-only detail view; click the pencil to reveal
  // the edit form (save/delete/rate controls) that these tests exercise.
  const user = userEvent.setup();
  await user.click(screen.getByTestId("button-edit-expense"));
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateFn.mockResolvedValue({});
  mocks.deleteFn.mockResolvedValue({});
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true }) as Response));
});

describe("EditExpenseModal — query invalidation after edit", () => {
  it("invalidates the trip summary query key after a successful update", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip-summary", TRIP_ID],
      });
    });
  });

  it("invalidates the trip timeline query key after a successful update", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip-timeline", TRIP_ID],
      });
    });
  });

  it("invalidates the trip query key after a successful update", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip", TRIP_ID],
      });
    });
  });

  it("invalidates the dashboard query key after a successful update", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["dashboard"],
      });
    });
  });

  it("does NOT call invalidateQueries when the update mutation fails", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockRejectedValue({ status: 500, data: { error: "server error" } });

    await renderModal();

    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      );
    });

    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });
});

describe("EditExpenseModal — query invalidation after delete", () => {
  it("invalidates the trip summary query key after a successful delete", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-confirm"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip-summary", TRIP_ID],
      });
    });
  });

  it("invalidates the trip timeline query key after a successful delete", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-confirm"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip-timeline", TRIP_ID],
      });
    });
  });

  it("invalidates the trip query key after a successful delete", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-confirm"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip", TRIP_ID],
      });
    });
  });

  it("invalidates the dashboard query key after a successful delete", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-confirm"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["dashboard"],
      });
    });
  });

  it("does NOT call invalidateQueries when the user cancels the delete", async () => {
    const user = userEvent.setup();
    await renderModal();

    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-cancel"));

    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });
});
