/**
 * Component tests for EditExpenseModal — date round-trip.
 *
 * Verifies that:
 *  1. The date input is pre-populated from the existing expense's stored date
 *     without shifting the calendar day (UTC-5 regression guard).
 *  2. Changing the date and saving sends the correct UTC calendar date in the
 *     API payload.
 *
 * All tests run under TZ=America/New_York (set via the `test` script in
 * package.json as `TZ=America/New_York vitest run`).  UTC-5 / EST is the
 * timezone that exposes the date-only-string timezone bug:
 *
 *   new Date("2026-01-15") → UTC midnight → local Jan 14 19:00 (UTC-5)
 *   → getDate() returns 14, the WRONG calendar date
 *
 * The modal uses `parseLocalDate` for the initial population (avoids the bug)
 * and sends `expenseDate` as a plain YYYY-MM-DD string to the API — no
 * `new Date(...)` conversion — so the submitted calendar date is always the
 * literal value the user typed, with no timezone shift possible.
 */

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

function descriptionText(description: unknown): string {
  if (React.isValidElement(description)) return renderToStaticMarkup(description);
  return String(description);
}

// ---------------------------------------------------------------------------
// Shared mock handles — hoisted so the vi.mock factory below can reference them.
// ---------------------------------------------------------------------------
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

import EditExpenseModal from "./EditExpenseModal";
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

function makeExpense(expenseDate: string): Expense {
  return {
    id: 42,
    expenseDate,
    description: "Old description",
    amountPaid: 100,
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

async function renderModal(expense: Expense) {
  const result = render(
    <EditExpenseModal
      trip={trip}
      expense={expense}
      open={true}
      onOpenChange={() => {}}
    />,
  );
  // The modal opens in the read-only detail view; click the pencil to reveal
  // the edit form (date/remark inputs, save & delete buttons).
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

describe("EditExpenseModal date field — initial population (TZ=America/New_York)", () => {
  it("pre-fills the date input with the stored date without shifting the calendar day", async () => {
    await renderModal(makeExpense("2026-01-15"));

    const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
    expect(dateInput.value).toBe("2026-01-15");
  });

  it("pre-fills the date input correctly for several representative dates", async () => {
    const cases = ["2026-01-01", "2026-06-18", "2026-12-31"];

    for (const dateStr of cases) {
      const { unmount } = await renderModal(makeExpense(dateStr));
      const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
      expect(dateInput.value).toBe(dateStr);
      unmount();
    }
  });
});

describe("EditExpenseModal — delete flow", () => {
  it("shows the delete-confirm dialog after clicking the delete button", async () => {
    const user = userEvent.setup();
    await renderModal(makeExpense("2026-01-15"));

    expect(screen.queryByTestId("button-delete-confirm")).toBeNull();
    expect(screen.queryByTestId("button-delete-cancel")).toBeNull();

    await user.click(screen.getByTestId("button-delete-expense"));

    expect(screen.getByTestId("button-delete-confirm")).toBeTruthy();
    expect(screen.getByTestId("button-delete-cancel")).toBeTruthy();
  });

  it("does NOT call useDeleteExpense when the user cancels after the confirm dialog appears", async () => {
    const user = userEvent.setup();
    await renderModal(makeExpense("2026-01-15"));

    await user.click(screen.getByTestId("button-delete-expense"));
    expect(screen.getByTestId("button-delete-cancel")).toBeTruthy();

    await user.click(screen.getByTestId("button-delete-cancel"));

    expect(mocks.deleteFn).not.toHaveBeenCalled();
    expect(screen.queryByTestId("button-delete-confirm")).toBeNull();
  });

  it("calls useDeleteExpense with the correct expenseId when the user confirms", async () => {
    const user = userEvent.setup();
    await renderModal(makeExpense("2026-01-15"));

    await user.click(screen.getByTestId("button-delete-expense"));
    await user.click(screen.getByTestId("button-delete-confirm"));

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1);
    expect(mocks.deleteFn).toHaveBeenCalledWith({ expenseId: 42 });
  });
});

describe("EditExpenseModal date field — save round-trip (TZ=America/New_York)", () => {
  /**
   * The component stores the date as a YYYY-MM-DD string in state and sends
   * that plain string to the API — no `new Date(...)` conversion.  The
   * submitted value therefore always matches the digits the user typed,
   * regardless of the client's timezone offset.
   */
  it("sends the date as a plain YYYY-MM-DD string (no ISO timestamp conversion)", async () => {
    const user = userEvent.setup();
    await renderModal(makeExpense("2026-01-15"));

    const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-03-20" } });

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);
    const sentDate: string = mocks.updateFn.mock.calls[0][0].data.expenseDate;

    // Must be a date-only string — not a full ISO timestamp.
    expect(sentDate).toBe("2026-03-20");
  });

  it("sends the correct UTC date when the user changes the date to 2026-03-20", async () => {
    const user = userEvent.setup();
    await renderModal(makeExpense("2026-01-15"));

    const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
    expect(dateInput.value).toBe("2026-01-15");

    // Change the date to March 20.
    fireEvent.change(dateInput, { target: { value: "2026-03-20" } });
    expect(dateInput.value).toBe("2026-03-20");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);

    const sentDate: string = mocks.updateFn.mock.calls[0][0].data.expenseDate;
    const d = new Date(sentDate);
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(2);  // March (0-indexed)
    expect(d.getUTCDate()).toBe(20);  // must be 20, not 19
  });

  it("sends January 15 in the payload when the original date is kept unchanged (UTC-5 regression guard)", async () => {
    const user = userEvent.setup();
    await renderModal(makeExpense("2026-01-15"));

    const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
    expect(dateInput.value).toBe("2026-01-15");

    // Save without changing the date.
    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);

    const sentDate: string = mocks.updateFn.mock.calls[0][0].data.expenseDate;
    const d = new Date(sentDate);
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(0);  // January (0-indexed)
    expect(d.getUTCDate()).toBe(15);  // must be 15, not 14
  });

  it("preserves the picked date in the API payload across several representative dates", async () => {
    const user = userEvent.setup();

    const cases: Array<{ input: string; y: number; m: number; d: number }> = [
      { input: "2026-01-01", y: 2026, m: 0,  d: 1  },
      { input: "2026-06-18", y: 2026, m: 5,  d: 18 },
      { input: "2026-12-31", y: 2026, m: 11, d: 31 },
    ];

    for (const { input, y, m, d } of cases) {
      vi.clearAllMocks();
      mocks.updateFn.mockResolvedValue({});

      const { unmount } = await renderModal(makeExpense("2026-01-15"));

      const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
      fireEvent.change(dateInput, { target: { value: input } });
      expect(dateInput.value).toBe(input);

      await user.click(screen.getByTestId("button-save-expense"));

      expect(mocks.updateFn).toHaveBeenCalledTimes(1);

      const sentDate: string = mocks.updateFn.mock.calls[0][0].data.expenseDate;
      const parsed = new Date(sentDate);
      expect(parsed.getUTCFullYear()).toBe(y);
      expect(parsed.getUTCMonth()).toBe(m);
      expect(parsed.getUTCDate()).toBe(d);

      unmount();
    }
  });
});

describe("EditExpenseModal — legacy dash-only remark stripping", () => {
  function makeNoBillExpense(remark: string | null): Expense {
    return {
      ...makeExpense("2026-01-15"),
      isNoBill: true,
      remark,
    } as unknown as Expense;
  }

  it("does NOT pre-fill the note input with a legacy '----' placeholder", async () => {
    await renderModal(makeNoBillExpense("----"));
    const remarkInput = screen.getByTestId("input-remark") as HTMLInputElement;
    expect(remarkInput.value).toBe("");
  });

  it("strips dash-only placeholders of any length (e.g. '--')", async () => {
    await renderModal(makeNoBillExpense("--"));
    const remarkInput = screen.getByTestId("input-remark") as HTMLInputElement;
    expect(remarkInput.value).toBe("");
  });

  it("keeps a genuine note value intact", async () => {
    await renderModal(makeNoBillExpense("Real reason"));
    const remarkInput = screen.getByTestId("input-remark") as HTMLInputElement;
    expect(remarkInput.value).toBe("Real reason");
  });

  it("does not re-save '----' when editing an entry that had the legacy placeholder", async () => {
    const user = userEvent.setup();
    await renderModal(makeNoBillExpense("----"));

    // Provide a fresh note so the no-bill required-note validation passes.
    const remarkInput = screen.getByTestId("input-remark") as HTMLInputElement;
    fireEvent.change(remarkInput, { target: { value: "Updated reason" } });

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.updateFn).toHaveBeenCalledTimes(1);
    expect(mocks.updateFn.mock.calls[0][0].data.remark).toBe("Updated reason");
  });
});

describe("EditExpenseModal — budget warning toast", () => {
  /**
   * When the update-expense API returns a `budgetWarning` object the component
   * must fire a second, destructive toast so the user sees the overage.
   * When the field is absent no warning toast should appear.
   */

  it("fires a destructive budget-warning toast when the response contains budgetWarning", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({
      budgetWarning: {
        categoryName: "Food",
        allocatedLak: 1_000_000,
        actualLak: 1_200_000,
        overagePercent: 20,
      },
    });

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
      const warning = calls.find(
        (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
      );
      expect(warning).toBeDefined();
    });

    const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
    const warning = calls.find(
      (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
    );
    expect(warning!.title).toContain("Food");
    expect(warning!.duration).toBe(Infinity);
  });

  it("includes the overage percentage in the warning toast description", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({
      budgetWarning: {
        categoryName: "Transport",
        allocatedLak: 500_000,
        actualLak: 750_000,
        overagePercent: 50,
      },
    });

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
      const warning = calls.find(
        (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
      );
      expect(descriptionText(warning?.description)).toContain("50%");
    });
  });

  it("does NOT fire a budget-warning toast when budgetWarning is absent from the response", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({});

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    // Wait for the success toast to confirm the save path ran.
    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalled();
    });

    const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
    const warning = calls.find(
      (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
    );
    expect(warning).toBeUndefined();
  });

  it("does NOT fire a budget-warning toast when budgetWarning is null", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({ budgetWarning: null });

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalled();
    });

    const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
    const warning = calls.find(
      (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
    );
    expect(warning).toBeUndefined();
  });

  it("falls back to generic label when categoryName is null", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({
      budgetWarning: {
        categoryName: null,
        allocatedLak: 1_000_000,
        actualLak: 1_300_000,
        overagePercent: 30,
      },
    });

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
      const warning = calls.find(
        (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
      );
      expect(warning).toBeDefined();
      expect(String(warning!.title)).toContain("ໝວດໝູ່");
      expect(String(warning!.title)).not.toContain("undefined");
      expect(String(warning!.title)).not.toContain("null");
    });
  });

  it("falls back to generic label when categoryName is undefined", async () => {
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({
      budgetWarning: {
        allocatedLak: 800_000,
        actualLak: 900_000,
        overagePercent: 12,
      },
    });

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
      const warning = calls.find(
        (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
      );
      expect(warning).toBeDefined();
      expect(String(warning!.title)).toContain("ໝວດໝູ່");
      expect(String(warning!.title)).not.toContain("undefined");
    });
  });

  it("fires a destructive budget-warning toast with overagePercent=100 for a zero-allocation category", async () => {
    // The API returns overagePercent=100 when allocatedLak=0 — any spend on a
    // category with no budget allocation is treated as 100% over budget.  The
    // toast must render correctly: title must name the category and description
    // must display "100%".
    const user = userEvent.setup();
    mocks.updateFn.mockResolvedValue({
      budgetWarning: {
        categoryName: "Miscellaneous",
        allocatedLak: 0,
        actualLak: 50_000,
        overagePercent: 100,
      },
    });

    await renderModal(makeExpense("2026-01-15"));
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
      const warning = calls.find(
        (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
      );
      expect(warning).toBeDefined();
      expect(String(warning!.title)).toContain("Miscellaneous");
      expect(descriptionText(warning!.description)).toContain("100%");
    });
  });
});
