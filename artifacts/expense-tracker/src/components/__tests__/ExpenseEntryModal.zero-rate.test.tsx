/**
 * Zero-rate and missing-rate validation tests for ExpenseEntryModal (create flow).
 *
 * Verifies that the UI blocks submitting a non-LAK expense when there is no
 * configured (or zero) exchange rate for the selected currency, BEFORE the
 * request ever reaches the API.
 *
 * Strategy
 * --------
 * - A receipt scan is used to auto-select THB (mirroring the real user path
 *   where the scanner picks up a foreign-currency receipt).
 * - Two "blocking" trip fixtures are tested:
 *     • No-rate trip:   exchangeRates=[] — THB has no entry at all
 *     • Zero-rate trip: exchangeRates=[{currency:"THB",rate:0}] — buildCurrencyRates
 *       skips rate<=0 entries, so THB is still absent from the map
 * - A "rated trip" fixture (rate=130) confirms the positive path.
 * - All external hooks are mocked; createFn is a spy.
 *
 * Covered (create flow)
 *   ✓ Inline no-rate-warning shown for a foreign-currency scan with NO trip rate
 *   ✓ Inline no-rate-warning shown for a foreign-currency scan with trip rate=0
 *     (buildCurrencyRates excludes zero-rate entries, so noRateForCurrency=true)
 *   ✓ createFn NOT called when noRateForCurrency is true (missing rate)
 *   ✓ createFn NOT called when noRateForCurrency is true (zero rate)
 *   ✓ Destructive toast shown on blocked save
 *   ✓ No-rate-warning absent when currency has a positive rate
 *   ✓ createFn IS called when currency has a positive rate
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  scanFn: vi.fn(),
  uploadFn: vi.fn(),
  createFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  return {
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
    useRequestUploadUrl: () => ({
      isPending: false,
      mutateAsync: (vars: unknown) => mocks.uploadFn(vars),
    }),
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

const noRateTrip = {
  id: 10,
  name: "No-Rate Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [],
  categories: [{ id: 10, categoryName: "Food" }],
} as unknown as TripDetail;

const zeroRateTrip = {
  id: 13,
  name: "Zero-Rate Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [{ currency: "THB", rate: 0 }],
  categories: [{ id: 10, categoryName: "Food" }],
} as unknown as TripDetail;

const ratedTrip = {
  id: 11,
  name: "Rated Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "LAK",
  exchangeRates: [{ currency: "THB", rate: 130 }],
  categories: [{ id: 10, categoryName: "Food" }],
} as unknown as TripDetail;

function renderModal(trip: TripDetail) {
  return render(<ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />);
}

async function scanTHBReceipt(user: ReturnType<typeof userEvent.setup>) {
  mocks.scanFn.mockResolvedValueOnce({
    amount: 500,
    currency: "thb",
    date: "2026-06-01",
    merchant: "Bangkok Store",
  });
  const file = new File(["receipt"], "receipt.jpg", { type: "image/jpeg" });
  const input = screen.getByTestId("input-receipt-file") as HTMLInputElement;
  await user.upload(input, file);
  await waitFor(() => {
    expect(screen.getByTestId("input-amount")).toHaveValue("500");
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.uploadFn.mockResolvedValue({
    uploadURL: "https://example.com/upload",
    objectPath: "uploads/u1/receipt.jpg",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true }) as Response),
  );
});

describe("ExpenseEntryModal zero-rate validation — create flow", () => {
  it("shows the inline no-rate-warning when the scanned currency has no trip rate (missing rate)", async () => {
    const user = userEvent.setup();
    renderModal(noRateTrip);
    await scanTHBReceipt(user);

    expect(screen.getByTestId("no-rate-warning")).toBeInTheDocument();
  });

  it("shows the inline no-rate-warning when the trip rate for the scanned currency is zero", async () => {
    const user = userEvent.setup();
    renderModal(zeroRateTrip);
    await scanTHBReceipt(user);

    expect(screen.getByTestId("no-rate-warning")).toBeInTheDocument();
  });

  it("does NOT call the create-expense mutation when there is no rate for the selected currency (missing rate)", async () => {
    const user = userEvent.setup();
    renderModal(noRateTrip);
    await scanTHBReceipt(user);

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).not.toHaveBeenCalled();
  });

  it("does NOT call the create-expense mutation when the trip rate for the selected currency is zero", async () => {
    const user = userEvent.setup();
    renderModal(zeroRateTrip);
    await scanTHBReceipt(user);

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).not.toHaveBeenCalled();
  });

  it("shows a destructive toast when saving is blocked by a missing exchange rate", async () => {
    const user = userEvent.setup();
    renderModal(noRateTrip);
    await scanTHBReceipt(user);

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("shows a destructive toast when saving is blocked by a zero exchange rate", async () => {
    const user = userEvent.setup();
    renderModal(zeroRateTrip);
    await scanTHBReceipt(user);

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("does NOT show the no-rate-warning for a currency with a positive configured rate", async () => {
    const user = userEvent.setup();
    renderModal(ratedTrip);
    await scanTHBReceipt(user);

    expect(screen.queryByTestId("no-rate-warning")).not.toBeInTheDocument();
  });

  it("calls the create-expense mutation when the rate IS configured and positive", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockResolvedValue({});
    renderModal(ratedTrip);
    await scanTHBReceipt(user);

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
    expect(mocks.createFn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currency: "THB",
          amountPaid: 500,
        }),
      }),
    );
  });
});
