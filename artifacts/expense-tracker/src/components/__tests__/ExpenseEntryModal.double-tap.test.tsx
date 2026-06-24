/**
 * Double-tap guard and save-failure error-message tests for ExpenseEntryModal.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * handleSubmit() inside ExpenseEntryModal opens with:
 *
 *   if (isBusy) return;   // isBusy = uploading || createExpense.isPending
 *
 * This prevents a second submission while the first mutation is still in
 * flight. Without this guard a rapid double-tap on the Save button would call
 * the API twice and create duplicate expenses.
 *
 * A separate onError callback branches on the error type to show the
 * appropriate toast:
 *   • TypeError (or any error with no .status) → "ບໍ່ມີການເຊື່ອມຕໍ່"
 *   • 409 CONCURRENT_LOCK → "ກຳລັງບັນທຶກຢູ່"
 *   • 409 other → "ຄຳຂໍຊ້ຳກັນ"
 *   • generic server error → "ຜິດພາດ"
 *
 * The double-tap tests verify the guard by:
 *   1. Rendering the modal with a createExpense mock whose isPending is
 *      driven by real React state (it goes true as soon as mutate() is called
 *      and stays true until the underlying promise settles).
 *   2. Clicking Save once — mutation starts, isPending → true, button becomes
 *      disabled and the guard is active.
 *   3. Firing a second click via fireEvent (which bypasses the browser's
 *      disabled-button click suppression and goes straight to the React
 *      handler), confirming that handleSubmit() returns immediately because
 *      isBusy is now true.
 *   4. Asserting the underlying API function was called exactly once.
 *
 * APPROACH
 * ────────
 * The @workspace/api-client-react mock in this file gives useCreateExpense a
 * dynamic isPending flag backed by useState so the component sees a real
 * reactive isPending value — unlike the static `isPending: false` in the
 * companion test files that cover other behaviours.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  createFn: vi.fn(),
  uploadFn: vi.fn(),
  scanFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  return {
    useCreateExpense: (opts?: {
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
          Promise.resolve(mocks.createFn(vars)).then(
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

import ExpenseEntryModal from "../ExpenseEntryModal";
import type { TripDetail } from "@workspace/api-client-react";

const trip = {
  id: 1,
  name: "Test Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [],
  categories: [{ id: 10, categoryName: "Food" }],
} as unknown as TripDetail;

function renderModal() {
  return render(
    <ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true }) as Response));
});

describe("ExpenseEntryModal — double-tap Save guard", () => {
  it("calls createExpense only once when Save is clicked twice in quick succession", async () => {
    const user = userEvent.setup();

    // Keep the first mutation pending so isPending stays true for the second click.
    let resolveCreate!: () => void;
    mocks.createFn.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveCreate = res;
      }),
    );

    renderModal();

    await user.type(screen.getByTestId("input-amount"), "100");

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
    resolveCreate();
    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).not.toBeDisabled();
    });

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
  });

  it("disables the Save button while createExpense is pending", async () => {
    const user = userEvent.setup();

    let resolveCreate!: () => void;
    mocks.createFn.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveCreate = res;
      }),
    );

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");

    const saveButton = screen.getByTestId("button-save-expense");
    expect(saveButton).not.toBeDisabled();

    await user.click(saveButton);

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).toBeDisabled();
    });

    // Re-enable by settling the mutation.
    resolveCreate();

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).not.toBeDisabled();
    });
  });

  it("re-enables the Save button after the mutation completes", async () => {
    const user = userEvent.setup();

    let resolveCreate!: () => void;
    mocks.createFn.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveCreate = res;
      }),
    );

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).toBeDisabled();
    });

    resolveCreate();

    // After the mutation resolves the button must be enabled again.
    await waitFor(() => {
      expect(screen.getByTestId("button-save-expense")).not.toBeDisabled();
    });

    // onSuccess calls resetAndClose() which clears the form fields. Re-fill
    // the amount so the validation guard doesn't block the second save.
    await user.type(screen.getByTestId("input-amount"), "200");

    // A second independent save now works — the guard is no longer active.
    mocks.createFn.mockResolvedValueOnce(undefined);
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.createFn).toHaveBeenCalledTimes(2);
    });
  });
});

describe("ExpenseEntryModal — save failure error messages", () => {
  it("shows the offline toast when createExpense rejects with a TypeError", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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

  it("shows the offline toast when the error has no .status (plain object, no network)", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockRejectedValueOnce({ message: "Network error" });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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

  it("shows a generic error toast when createExpense rejects with a server error", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockRejectedValueOnce({ status: 500, data: { error: "Internal server error" } });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "Internal server error",
        }),
      );
    });
  });

  it("shows a concurrent-lock toast on 409 CONCURRENT_LOCK", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockRejectedValueOnce({
      status: 409,
      data: { code: "CONCURRENT_LOCK" },
    });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
    mocks.createFn.mockRejectedValueOnce({ status: 409, data: { code: "OTHER" } });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
});
