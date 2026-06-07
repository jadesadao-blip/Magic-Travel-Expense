/**
 * Component tests for ReassignCategoryModal.
 *
 * This modal lets a user pick a new category for an expense — the key flow for
 * fixing expenses whose original category was deleted (categoryId set but
 * categoryName null). The data-layer hooks from `@workspace/api-client-react`
 * are mocked so the suite runs offline with no real network calls:
 *
 *  - `useUpdateExpense` is a controllable mutation that records its payload via
 *    `updateFn` and invokes the supplied `onSuccess` so the close + invalidate
 *    behaviour can be observed.
 *
 * Covered:
 *  - The save button is blocked (and no update fires) when no category is chosen
 *  - Picking an existing category and saving sends the right { categoryId }
 *    payload for the given expense and closes the modal
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  updateFn: vi.fn(),
  deleteFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  useUpdateExpense: (opts: {
    mutation?: { onSuccess?: () => void; onError?: (e: unknown) => void };
  }) => ({
    isPending: false,
    mutate: (vars: unknown) => {
      mocks.updateFn(vars);
      opts?.mutation?.onSuccess?.();
    },
  }),
  useDeleteExpense: (opts: {
    mutation?: { onSuccess?: () => void; onError?: (e: unknown) => void };
  }) => ({
    isPending: false,
    mutate: (vars: unknown) => {
      mocks.deleteFn(vars);
      opts?.mutation?.onSuccess?.();
    },
  }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

import ReassignCategoryModal from "./ReassignCategoryModal";
import type { TripDetail, Expense } from "@workspace/api-client-react";

const trip = {
  id: 1,
  tripName: "Test Trip",
  categories: [
    { id: 10, categoryName: "Food" },
    { id: 20, categoryName: "Transport" },
  ],
} as unknown as TripDetail;

// An expense whose category was deleted: categoryId present, categoryName null.
const orphanExpense = {
  id: 99,
  tripId: 1,
  categoryId: 55,
  categoryName: null,
  description: "Orphaned lunch",
} as unknown as Expense;

function renderModal(expense: Expense | null) {
  return render(
    <ReassignCategoryModal
      trip={trip}
      expense={expense}
      open={true}
      onOpenChange={() => {}}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ReassignCategoryModal", () => {
  it("does not submit when no category is selected", async () => {
    const user = userEvent.setup();
    renderModal(orphanExpense);

    await user.click(screen.getByTestId("button-save-reassign"));

    expect(mocks.updateFn).not.toHaveBeenCalled();
  });

  it("sends the chosen categoryId for the expense and closes", async () => {
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(
      <ReassignCategoryModal
        trip={trip}
        expense={orphanExpense}
        open={true}
        onOpenChange={onOpenChange}
      />,
    );

    await user.click(screen.getByTestId("select-reassign-category"));
    await user.click(await screen.findByText("Transport"));

    await user.click(screen.getByTestId("button-save-reassign"));

    await waitFor(() => {
      expect(mocks.updateFn).toHaveBeenCalledWith({
        expenseId: 99,
        data: { categoryId: 20 },
      });
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
