/**
 * Invalidation tests for ExpenseEntryModal (web — create flow).
 *
 * Verifies that queryClient.invalidateQueries is called with the trip
 * summary, timeline, and trip query keys after a successful expense create.
 *
 * Strategy
 * --------
 * - Hoist a shared `invalidateQueries` spy so that every call to
 *   `useQueryClient()` returns the SAME spy instance.  The standard pattern
 *   of `useQueryClient: () => ({ invalidateQueries: vi.fn() })` creates a
 *   fresh spy per call and makes cross-call assertions impossible.
 * - Mock `useCreateExpense` to accept `onSuccess`/`onError` callbacks and
 *   forward the resolved value — identical to the other ExpenseEntryModal
 *   test files so the component's real onSuccess handler runs.
 * - Fill only the minimum required field (amount) and click Save; the
 *   default LAK currency and category satisfy all other guards.
 *
 * Covered
 *   ✓ Create flow → getGetTripSummaryQueryKey(tripId) invalidated
 *   ✓ Create flow → getGetTripTimelineQueryKey(tripId) invalidated
 *   ✓ Create flow → getGetTripQueryKey(tripId) invalidated
 *   ✓ Create flow → getGetDashboardQueryKey() invalidated
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  createFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  return {
    useCreateExpense: (opts?: {
      mutation?: {
        onSuccess?: (data: unknown) => void;
        onError?: (e: unknown) => void;
      };
    }) => ({
      isPending: false,
      mutate: (vars: unknown) => {
        Promise.resolve(mocks.createFn(vars)).then(
          (data) => opts?.mutation?.onSuccess?.(data),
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

import ExpenseEntryModal from "../ExpenseEntryModal";
import type { TripDetail } from "@workspace/api-client-react";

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

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createFn.mockResolvedValue({});
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true }) as Response));
});

describe("ExpenseEntryModal — query invalidation after create", () => {
  it("invalidates the trip summary query key after a successful create", async () => {
    const user = userEvent.setup();
    render(<ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />);

    await user.type(screen.getByTestId("input-amount"), "50000");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip-summary", TRIP_ID],
      });
    });
  });

  it("invalidates the trip timeline query key after a successful create", async () => {
    const user = userEvent.setup();
    render(<ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />);

    await user.type(screen.getByTestId("input-amount"), "50000");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip-timeline", TRIP_ID],
      });
    });
  });

  it("invalidates the trip query key after a successful create", async () => {
    const user = userEvent.setup();
    render(<ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />);

    await user.type(screen.getByTestId("input-amount"), "50000");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["trip", TRIP_ID],
      });
    });
  });

  it("invalidates the dashboard query key after a successful create", async () => {
    const user = userEvent.setup();
    render(<ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />);

    await user.type(screen.getByTestId("input-amount"), "50000");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["dashboard"],
      });
    });
  });

  it("does NOT call invalidateQueries when the create mutation fails", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockRejectedValue({ status: 500, data: { error: "server error" } });

    render(<ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />);

    await user.type(screen.getByTestId("input-amount"), "50000");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(mocks.toastFn).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      );
    });

    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });
});
