/**
 * Double-tap guard tests for EditExpenseModal.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * handleSubmit() inside EditExpenseModal opens with:
 *
 *   if (isBusy) return;   // isBusy = uploading || updateExpense.isPending || deleteExpense.isPending
 *
 * This prevents a second submission while the first mutation is still in
 * flight. Without this guard a rapid double-tap on the Save button would call
 * the API twice and create duplicate updates.
 *
 * These tests verify the guard by:
 *   1. Rendering the modal with a useUpdateExpense mock whose isPending is
 *      driven by real React state (goes true when mutate() is called, stays
 *      true until the underlying promise settles).
 *   2. Clicking Save once — mutation starts, isPending → true, button becomes
 *      disabled and the guard is active.
 *   3. Firing a second click via fireEvent (bypasses browser's disabled-button
 *      suppression so the React onClick handler is invoked), confirming that
 *      handleSubmit() returns immediately because isBusy is now true.
 *   4. Asserting the underlying API function was called exactly once.
 *
 * APPROACH
 * ────────
 * The @workspace/api-client-react mock here gives useUpdateExpense a
 * dynamic isPending flag backed by useState — unlike the static false in
 * the companion date-round-trip test files.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  updateFn: vi.fn(),
  uploadFn: vi.fn(),
  scanFn: vi.fn(),
  deleteFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  return {
    useUpdateExpense: (opts?: {
      mutation?: {
        onSuccess?: () => void;
        onError?: (e: unknown) => void;
      };
    }) => {
      const [isPending, setIsPending] = ReactMod.useState(false);
      return {
        isPending,
        mutate: (vars: unknown) => {
          setIsPending(true);
          Promise.resolve(mocks.updateFn(vars)).then(
            () => {
              setIsPending(false);
              opts?.mutation?.onSuccess?.();
            },
            (e: unknown) => {
              setIsPending(false);
              opts?.mutation?.onError?.(e);
            },
          );
        },
      };
    },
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

const trip = {
  id: 1,
  name: "Test Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [],
  categories: [{ id: 10, categoryName: "Food" }],
  participants: [],
} as unknown as TripDetail;

function makeExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 42,
    expenseDate: "2026-06-01",
    description: "Hotel Bill",
    amountPaid: 500_000,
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
    ...overrides,
  } as unknown as Expense;
}

async function renderModal(expense: Expense = makeExpense()) {
  const result = render(
    <EditExpenseModal
      trip={trip}
      expense={expense}
      open={true}
      onOpenChange={() => {}}
    />,
  );
  // The modal opens in the read-only detail view; click the pencil to reveal
  // the edit form (save button) that these tests exercise.
  const user = userEvent.setup();
  await user.click(screen.getByTestId("button-edit-expense"));
  return result;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true }) as Response));
});

describe("EditExpenseModal — double-tap Save guard", () => {
  it("calls updateExpense only once when Save is clicked twice in quick succession", async () => {
    const user = userEvent.setup();

    // Keep the first mutation pending so isPending stays true for the second click.
    let resolveUpdate!: () => void;
    mocks.updateFn.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveUpdate = res;
      }),
    );

    await renderModal();

    const saveButton = screen.getByTestId("button-save-expense");
    expect(saveButton).not.toBeDisabled();

    // First click — mutation starts, isPending becomes true.
    await user.click(saveButton);

    // Wait until the component re-renders with isPending = true (button disabled).
    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).toBeDisabled();
    });

    // Remove the disabled attribute so the browser does not suppress the click
    // event and React's onClick handler is invoked.  handleSubmit() then reads
    // the current isBusy value (true, because isPending is still set in React
    // state) and returns immediately — the guard is exercised, not just the
    // disabled-button behaviour.
    const saveBtn = screen.getByTestId("button-save-expense");
    saveBtn.removeAttribute("disabled");
    fireEvent.click(saveBtn);

    // Settle the first pending mutation.
    resolveUpdate();
    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).not.toBeDisabled();
    });

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);
  });

  it("disables the Save button while updateExpense is pending", async () => {
    const user = userEvent.setup();

    let resolveUpdate!: () => void;
    mocks.updateFn.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveUpdate = res;
      }),
    );

    await renderModal();

    const saveButton = screen.getByTestId("button-save-expense");
    expect(saveButton).not.toBeDisabled();

    await user.click(saveButton);

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).toBeDisabled();
    });

    resolveUpdate();

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).not.toBeDisabled();
    });
  });

  it("re-enables the Save button after the mutation completes", async () => {
    const user = userEvent.setup();

    let resolveUpdate!: () => void;
    mocks.updateFn.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveUpdate = res;
      }),
    );

    await renderModal();
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).toBeDisabled();
    });

    resolveUpdate();

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).not.toBeDisabled();
    });

    // A subsequent save now works — the guard is no longer active.
    mocks.updateFn.mockResolvedValueOnce(undefined);
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.updateFn).toHaveBeenCalledTimes(2);
    });
  });
});

describe("EditExpenseModal — save failure error messages", () => {
  it("shows a generic error toast when updateExpense rejects with an unknown error", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockRejectedValueOnce({ status: 500, data: { error: "Server exploded" } });

    await renderModal();
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "Server exploded",
        }),
      );
    });
  });

  it("falls back to the default description when the error has no message", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockRejectedValueOnce({ status: 500 });

    await renderModal();
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "ບໍ່ສາມາດບັນທຶກໄດ້.",
        }),
      );
    });
  });

  it("shows a concurrent-lock toast on 409 CONCURRENT_LOCK", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockRejectedValueOnce({
      status: 409,
      data: { code: "CONCURRENT_LOCK" },
    });

    await renderModal();
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ກຳລັງບັນທຶກຢູ່",
        }),
      );
    });
  });

  it("shows a duplicate-request toast on 409 without CONCURRENT_LOCK", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockRejectedValueOnce({ status: 409, data: { code: "OTHER" } });

    await renderModal();
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຄຳຂໍຊ້ຳກັນ",
        }),
      );
    });
  });

  it("shows a no-connection toast when updateExpense rejects with a TypeError", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await renderModal();
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ບໍ່ມີການເຊື່ອມຕໍ່",
        }),
      );
    });
  });
});

describe("EditExpenseModal — delete-expense failure error toast", () => {
  async function triggerDelete(user: ReturnType<typeof userEvent.setup>) {
    await renderModal();
    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-confirm"));
  }

  it("shows a destructive toast with the server error message when deleteExpense rejects", async () => {
    const user = userEvent.setup();
    mocks.deleteFn.mockRejectedValueOnce({
      status: 500,
      data: { error: "Delete failed on server" },
    });

    await triggerDelete(user);

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "Delete failed on server",
        }),
      );
    });
  });

  it("falls back to the default description when deleteExpense rejects with no message", async () => {
    const user = userEvent.setup();
    mocks.deleteFn.mockRejectedValueOnce({ status: 500 });

    await triggerDelete(user);

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "ບໍ່ສາມາດລຶບໄດ້.",
        }),
      );
    });
  });

  it("shows a no-connection toast when deleteExpense rejects with a TypeError", async () => {
    const user = userEvent.setup();
    mocks.deleteFn.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await triggerDelete(user);

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ບໍ່ມີການເຊື່ອມຕໍ່",
        }),
      );
    });
  });

  it("shows a no-connection toast when deleteExpense rejects with a status-less error", async () => {
    const user = userEvent.setup();
    mocks.deleteFn.mockRejectedValueOnce({ data: { error: "Network gone" } });

    await triggerDelete(user);

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ບໍ່ມີການເຊື່ອມຕໍ່",
        }),
      );
    });
  });
});
