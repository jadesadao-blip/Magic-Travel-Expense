/**
 * Component tests for ExpenseEntryModal.
 *
 * The data-layer hooks from `@workspace/api-client-react` are mocked so the
 * suite runs offline with no real network calls:
 *
 *  - `useRequestUploadUrl` always resolves to a fake upload target
 *  - `useScanReceipt` is a controllable mutation whose `isPending` flag is
 *    driven by real React state so the "disabled while in flight" behaviour can
 *    be observed exactly as the component sees it
 *  - `useCreateExpense` accepts mutation callbacks so onSuccess/onError paths
 *    can be exercised
 *
 * The global `fetch` (used for the PUT upload) is stubbed to succeed.
 *
 * All tests run under TZ=America/New_York (set via the `test` script in
 * package.json as `TZ=America/New_York vitest run`).  UTC-5 / EST is the
 * timezone that exposes the date-only-string timezone bug:
 *
 *   new Date("2026-01-15") → UTC midnight → local Jan 14 19:00 (UTC-5)
 *   → getDate() returns 14, the WRONG calendar date
 *
 * Covered:
 *  - The scan-failed notice and `button-retry-scan` appear when the scan throws
 *  - Clicking retry with a successful response clears the notice and populates
 *    the form fields from the scan result
 *  - The retry button is disabled while the retry request is pending
 *  - Date field: the calendar day the user picks matches the UTC date sent to
 *    the API (timezone round-trip, runs under TZ=America/New_York)
 */

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

function descriptionText(description: unknown): string {
  if (React.isValidElement(description)) return renderToStaticMarkup(description);
  return String(description);
}

// ---------------------------------------------------------------------------
// Shared mock handles — hoisted so the vi.mock factory below can reference them.
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  scanFn: vi.fn(),
  uploadFn: vi.fn(),
  createFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async () => {
  const ReactMod = await import("react");
  return {
    // useScanReceipt mirrors a react-query mutation: mutateAsync flips a real
    // isPending state so the component re-renders with the in-flight UI.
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
    // Accepts mutation callbacks so the success/error paths can be exercised in
    // tests.  The resolved value is forwarded to onSuccess so that callers can
    // inspect budgetWarning (and any other response fields) in their handler.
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

import ExpenseEntryModal from "./ExpenseEntryModal";
import type { TripDetail } from "@workspace/api-client-react";

const trip = {
  id: 1,
  name: "Test Trip",
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T00:00:00.000Z",
  baseCurrency: "THB",
  exchangeRates: [{ currency: "THB", rate: 600 }],
  categories: [{ id: 10, categoryName: "Food" }],
} as unknown as TripDetail;

function renderModal() {
  return render(
    <ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />,
  );
}

/** Uploads a fake receipt file and waits for the upload+scan flow to settle. */
async function uploadReceipt(user: ReturnType<typeof userEvent.setup>) {
  const file = new File(["receipt"], "receipt.jpg", { type: "image/jpeg" });
  const input = screen.getByTestId("input-receipt-file") as HTMLInputElement;
  await user.upload(input, file);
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

describe("ExpenseEntryModal retry scan", () => {
  it("auto-fills the form when the first scan succeeds", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockResolvedValueOnce({
      amount: 250,
      currency: "thb",
      date: "2026-06-01",
      merchant: "Cafe Vientiane",
    });

    renderModal();
    await uploadReceipt(user);

    await waitFor(() => {
      expect(screen.getByTestId("input-amount")).toHaveValue("250");
    });
    expect(screen.getByTestId("input-description")).toHaveValue("Cafe Vientiane");
    expect(screen.getByTestId("input-date")).toHaveValue("2026-06-01");
    expect(screen.getByTestId("select-currency")).toHaveTextContent("THB");

    expect(screen.queryByTestId("scan-failed-notice")).not.toBeInTheDocument();
    expect(mocks.scanFn).toHaveBeenCalledTimes(1);
  });

  it("shows the retry button in the scan-failed notice when scanning fails", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockRejectedValue(new Error("scan failed"));

    renderModal();
    await uploadReceipt(user);

    const notice = await screen.findByTestId("scan-failed-notice");
    expect(notice).toBeInTheDocument();
    expect(
      within(notice).getByTestId("button-retry-scan"),
    ).toBeInTheDocument();
  });

  it("clears the notice and populates fields when a retry succeeds", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockRejectedValueOnce(new Error("scan failed"));

    renderModal();
    await uploadReceipt(user);

    const retry = await screen.findByTestId("button-retry-scan");

    // Next scan call succeeds with parsed receipt fields.
    mocks.scanFn.mockResolvedValueOnce({
      amount: 250,
      currency: "thb",
      date: "2026-06-01",
      merchant: "Cafe Vientiane",
    });

    await user.click(retry);

    await waitFor(() => {
      expect(screen.queryByTestId("scan-failed-notice")).not.toBeInTheDocument();
    });

    expect(screen.getByTestId("input-amount")).toHaveValue("250");
    expect(screen.getByTestId("input-description")).toHaveValue("Cafe Vientiane");
    expect(screen.getByTestId("input-date")).toHaveValue("2026-06-01");
    expect(mocks.scanFn).toHaveBeenCalledTimes(2);
  });

  it("disables the retry button while the retry request is pending", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockRejectedValueOnce(new Error("scan failed"));

    renderModal();
    await uploadReceipt(user);

    const retry = await screen.findByTestId("button-retry-scan");
    expect(retry).not.toBeDisabled();

    // Make the retry scan hang so we can observe the in-flight state.
    let resolveScan: (value: unknown) => void = () => {};
    mocks.scanFn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveScan = resolve;
        }),
    );

    await user.click(retry);

    await waitFor(() => {
      expect(screen.getByTestId("button-retry-scan")).toBeDisabled();
    });

    resolveScan({ amount: null, currency: null, date: null });

    await waitFor(() => {
      expect(screen.queryByTestId("scan-failed-notice")).not.toBeInTheDocument();
    });
  });
});

describe("ExpenseEntryModal save validation", () => {
  it("calls the create-expense mutation even when description is empty (description is optional)", async () => {
    const user = userEvent.setup();

    renderModal();

    // Provide a valid amount but leave the description blank — should still submit.
    await user.type(screen.getByTestId("input-amount"), "100");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
  });

  it("auto-fills the description from picked travellers for a flight category and saves", async () => {
    const user = userEvent.setup();
    const flightTrip = {
      id: 2,
      name: "Flight Trip",
      startDate: "2026-01-01T00:00:00.000Z",
      endDate: "2026-12-31T00:00:00.000Z",
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 600 }],
      categories: [{ id: 20, categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ" }],
      participants: [
        { userId: 1, userName: "Mr Phou", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: 2, userName: "Ms Noy", role: "EMPLOYEE", accommodationRate: 0 },
      ],
    } as unknown as TripDetail;

    render(<ExpenseEntryModal trip={flightTrip} open={true} onOpenChange={() => {}} />);

    // Select everyone via the "record everyone" toggle, then enter an amount.
    await user.click(screen.getByTestId("people-select-all"));
    await user.type(screen.getByTestId("input-amount"), "500");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
    expect(mocks.createFn).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 2,
        data: expect.objectContaining({
          description: "ຄ່າປີ້ຍົນໄປ-ກັບ — Mr Phou, Ms Noy",
          amountPaid: 500,
        }),
      }),
    );
    // Flight/visa expenses now send the picked travellers as roomOccupants with
    // an EQUAL split so the server can attribute each traveller's share to their
    // own per-person budget row (per-person actual fix). The accommodation-only
    // roomType field must still NOT leak into a flight payload.
    const payload = mocks.createFn.mock.calls[0][0].data;
    expect(payload.roomType).toBeUndefined();
    expect(payload.roomOccupants).toEqual([
      { userId: 1, userName: "Mr Phou" },
      { userId: 2, userName: "Ms Noy" },
    ]);
    expect(payload.splitMethod).toBe("EQUAL");
  });

  it("sends a CUSTOM split with per-person details when manual amounts are entered", async () => {
    const user = userEvent.setup();
    const flightTrip = {
      id: 7,
      name: "Flight Trip",
      startDate: "2026-01-01T00:00:00.000Z",
      endDate: "2026-12-31T00:00:00.000Z",
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 600 }],
      categories: [{ id: 70, categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ" }],
      participants: [
        { userId: 1, userName: "Mr Phou", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: 2, userName: "Ms Noy", role: "EMPLOYEE", accommodationRate: 0 },
      ],
    } as unknown as TripDetail;

    render(<ExpenseEntryModal trip={flightTrip} open={true} onOpenChange={() => {}} />);

    await user.click(screen.getByTestId("people-select-all"));
    await user.type(screen.getByTestId("input-amount"), "500");

    // Switch to custom split and type per-person amounts summing to the total.
    await user.click(screen.getByTestId("split-method-custom"));
    await user.type(screen.getByTestId("split-amount-Mr Phou"), "300");
    await user.type(screen.getByTestId("split-amount-Ms Noy"), "200");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
    const payload = mocks.createFn.mock.calls[0][0].data;
    expect(payload.splitMethod).toBe("CUSTOM");
    // Default currency in the modal is the trip base currency (THB, rate 600),
    // so each share is converted to LAK with that rate.
    expect(payload.splitDetails).toEqual([
      { userId: 1, userName: "Mr Phou", allocatedRate: 0.6, allocatedAmountLak: 180000 },
      { userId: 2, userName: "Ms Noy", allocatedRate: 0.4, allocatedAmountLak: 120000 },
    ]);
  });

  it("blocks saving a CUSTOM split whose amounts do not sum to the total", async () => {
    const user = userEvent.setup();
    const flightTrip = {
      id: 8,
      name: "Flight Trip",
      startDate: "2026-01-01T00:00:00.000Z",
      endDate: "2026-12-31T00:00:00.000Z",
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 600 }],
      categories: [{ id: 80, categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ" }],
      participants: [
        { userId: 1, userName: "Mr Phou", role: "EMPLOYEE", accommodationRate: 0 },
        { userId: 2, userName: "Ms Noy", role: "EMPLOYEE", accommodationRate: 0 },
      ],
    } as unknown as TripDetail;

    render(<ExpenseEntryModal trip={flightTrip} open={true} onOpenChange={() => {}} />);

    await user.click(screen.getByTestId("people-select-all"));
    await user.type(screen.getByTestId("input-amount"), "500");
    await user.click(screen.getByTestId("split-method-custom"));
    await user.type(screen.getByTestId("split-amount-Mr Phou"), "300");
    await user.type(screen.getByTestId("split-amount-Ms Noy"), "100");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).not.toHaveBeenCalled();
  });

  it("blocks a flight expense when no traveller is picked and no description is typed", async () => {
    const user = userEvent.setup();
    const flightTrip = {
      id: 3,
      name: "Flight Trip",
      startDate: "2026-01-01T00:00:00.000Z",
      endDate: "2026-12-31T00:00:00.000Z",
      baseCurrency: "THB",
      exchangeRates: [{ currency: "THB", rate: 600 }],
      categories: [{ id: 30, categoryName: "ຄ່າປີ້ຍົນໄປ-ກັບ" }],
      participants: [{ userId: 1, userName: "Mr Phou", role: "EMPLOYEE", accommodationRate: 0 }],
    } as unknown as TripDetail;

    render(<ExpenseEntryModal trip={flightTrip} open={true} onOpenChange={() => {}} />);

    await user.type(screen.getByTestId("input-amount"), "500");
    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).not.toHaveBeenCalled();
  });

  it("does not call the create-expense mutation when the amount is missing", async () => {
    const user = userEvent.setup();

    renderModal();

    // Provide a valid description but leave the amount blank.
    await user.type(screen.getByTestId("input-description"), "Lunch");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).not.toHaveBeenCalled();
  });

  it("does not call the create-expense mutation for a zero amount", async () => {
    const user = userEvent.setup();

    renderModal();

    await user.type(screen.getByTestId("input-description"), "Lunch");
    await user.type(screen.getByTestId("input-amount"), "0");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).not.toHaveBeenCalled();
  });

  it("hides the remark field in 'no bill' mode (only content/description is kept)", async () => {
    const user = userEvent.setup();

    renderModal();

    // Remark is available in scan mode...
    expect(screen.getByTestId("input-remark")).toBeInTheDocument();

    // ...but the no-bill tab drops the separate remark field entirely.
    await user.click(screen.getByTestId("tab-nobill"));

    expect(screen.queryByTestId("input-remark")).not.toBeInTheDocument();
  });

  it("calls the create-expense mutation in 'no bill' mode without a remark", async () => {
    const user = userEvent.setup();

    renderModal();

    await user.click(screen.getByTestId("tab-nobill"));
    await user.type(screen.getByTestId("input-description"), "Tip");
    await user.type(screen.getByTestId("input-amount"), "50");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
  });

  it("calls the create-expense mutation with the correct payload for a valid scan-mode expense", async () => {
    const user = userEvent.setup();

    renderModal();

    // Leading/trailing spaces to verify description is trimmed.
    await user.type(screen.getByTestId("input-description"), "  Lunch  ");
    await user.type(screen.getByTestId("input-amount"), "100");

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
    expect(mocks.createFn).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 1,
        data: expect.objectContaining({
          description: "Lunch",
          amountPaid: 100,
          currency: "THB",
          exchangeRate: 600,
          isNoBill: false,
        }),
      }),
    );
  });

  it("calls onOpenChange(false) after a successful save", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(
      <ExpenseEntryModal trip={trip} open={true} onOpenChange={onOpenChange} />,
    );

    await user.type(screen.getByTestId("input-description"), "Lunch");
    await user.type(screen.getByTestId("input-amount"), "100");

    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });
});

describe("ExpenseEntryModal scan-to-save", () => {
  it("blocks save and shows a no-rate warning when the scanned currency is unknown to the trip", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockResolvedValueOnce({
      amount: 150,
      currency: "usd",
      date: "2026-06-01",
      merchant: "US Store",
    });

    renderModal();
    await uploadReceipt(user);

    await waitFor(() => {
      expect(screen.getByTestId("input-amount")).toHaveValue("150");
    });

    // Inline warning should be visible before the user even tries to save.
    expect(screen.getByTestId("no-rate-warning")).toBeInTheDocument();

    await user.click(screen.getByTestId("button-save-expense"));

    // Save is blocked — no API call should be made.
    expect(mocks.createFn).not.toHaveBeenCalled();

    // A destructive toast should explain why.
    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("keeps the trip-default currency when the scanner returns a null currency", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockResolvedValueOnce({
      amount: 300,
      currency: null,
      date: "2026-06-02",
      merchant: "Night Market",
    });

    renderModal();
    await uploadReceipt(user);

    await waitFor(() => {
      expect(screen.getByTestId("input-amount")).toHaveValue("300");
    });

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
    expect(mocks.createFn).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 1,
        data: expect.objectContaining({
          description: "Night Market",
          amountPaid: 300,
          currency: "THB",
          exchangeRate: 600,
        }),
      }),
    );
  });

  it("saves the auto-filled expense with the attachment after a successful scan", async () => {
    const user = userEvent.setup();
    mocks.scanFn.mockResolvedValueOnce({
      amount: 250,
      currency: "thb",
      date: "2026-06-01",
      merchant: "Cafe Vientiane",
    });

    renderModal();
    await uploadReceipt(user);

    // Wait for the form to be populated by the scan result.
    await waitFor(() => {
      expect(screen.getByTestId("input-amount")).toHaveValue("250");
    });

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);
    expect(mocks.createFn).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 1,
        data: expect.objectContaining({
          description: "Cafe Vientiane",
          amountPaid: 250,
          currency: "THB",
          expenseDate: new Date("2026-06-01").toISOString(),
          isNoBill: false,
          attachments: [
            { fileType: "image/jpeg", fileUrl: "uploads/u1/receipt.jpg" },
          ],
        }),
      }),
    );
  });
});

describe("ExpenseEntryModal date field — timezone round-trip (TZ=America/New_York)", () => {
  /**
   * The expense date is stored as a YYYY-MM-DD string in component state and
   * serialised with `new Date(expenseDate).toISOString()` before being sent to
   * the API.  Because bare date-only strings are parsed as UTC midnight by the
   * JS spec, the UTC calendar date in the ISO payload always matches the digits
   * the user typed — even under UTC-5 (EST), where local-midnight would be
   * the previous calendar day.
   *
   * These tests act as regression guards: if the serialisation ever changed to
   * extract local date components incorrectly, the UTC date in the payload
   * would no longer match the picker value and these tests would fail.
   */
  it("sends January 15 to the API when the user picks 2026-01-15 (UTC-5 regression guard)", async () => {
    const user = userEvent.setup();
    renderModal();

    // Simulate the user picking January 15 in the date input.
    // Under UTC-5 (EST), local midnight Jan 15 is Jan 14 19:00 UTC — so any
    // code that naively calls getDate() on a local Date would see Jan 14.
    const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-01-15" } });
    expect(dateInput.value).toBe("2026-01-15");

    await user.type(screen.getByTestId("input-amount"), "200");
    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);

    const sentDate: string = mocks.createFn.mock.calls[0][0].data.expenseDate;
    // Extract the UTC calendar components from the serialised ISO string and
    // verify they match the day the user selected — not the previous day.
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

      const { unmount } = render(
        <ExpenseEntryModal trip={trip} open={true} onOpenChange={() => {}} />,
      );

      const dateInput = screen.getByTestId("input-date") as HTMLInputElement;
      fireEvent.change(dateInput, { target: { value: input } });
      expect(dateInput.value).toBe(input);

      await user.type(screen.getByTestId("input-amount"), "100");
      await user.click(screen.getByTestId("button-save-expense"));

      expect(mocks.createFn).toHaveBeenCalledTimes(1);

      const sentDate: string = mocks.createFn.mock.calls[0][0].data.expenseDate;
      const parsed = new Date(sentDate);
      expect(parsed.getUTCFullYear()).toBe(y);
      expect(parsed.getUTCMonth()).toBe(m);
      expect(parsed.getUTCDate()).toBe(d);

      unmount();
    }
  });

  it("date input reflects the value from a successful receipt scan without shifting the day", async () => {
    const user = userEvent.setup();

    // The scanner returns a bare date string — the form should display the same
    // calendar day in the input and send it correctly to the API.
    mocks.scanFn.mockResolvedValueOnce({
      amount: 75,
      currency: null,
      date: "2026-01-15",
      merchant: null,
    });

    renderModal();
    await uploadReceipt(user);

    // After the scan, the date input must show the scanned date unchanged.
    await waitFor(() => {
      expect(screen.getByTestId("input-date")).toHaveValue("2026-01-15");
    });

    await user.click(screen.getByTestId("button-save-expense"));

    expect(mocks.createFn).toHaveBeenCalledTimes(1);

    const sentDate: string = mocks.createFn.mock.calls[0][0].data.expenseDate;
    const d = new Date(sentDate);
    expect(d.getUTCFullYear()).toBe(2026);
    expect(d.getUTCMonth()).toBe(0);
    expect(d.getUTCDate()).toBe(15);
  });
});

describe("ExpenseEntryModal — budget warning toast", () => {
  /**
   * When the create-expense API returns a `budgetWarning` object the component
   * must fire a second, destructive toast (in addition to the success toast) so
   * the user sees the overage immediately.  When the field is absent no warning
   * toast should appear.
   */

  it("fires a destructive budget-warning toast when the response contains budgetWarning", async () => {
    const user = userEvent.setup();
    mocks.createFn.mockResolvedValue({
      budgetWarning: {
        categoryName: "Food",
        allocatedLak: 1_000_000,
        actualLak: 1_200_000,
        overagePercent: 20,
      },
    });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
    mocks.createFn.mockResolvedValue({
      budgetWarning: {
        categoryName: "Transport",
        allocatedLak: 500_000,
        actualLak: 750_000,
        overagePercent: 50,
      },
    });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
    mocks.createFn.mockResolvedValue({});

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
    mocks.createFn.mockResolvedValue({ budgetWarning: null });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
    mocks.createFn.mockResolvedValue({
      budgetWarning: {
        categoryName: null,
        allocatedLak: 1_000_000,
        actualLak: 1_300_000,
        overagePercent: 30,
      },
    });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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
    mocks.createFn.mockResolvedValue({
      budgetWarning: {
        allocatedLak: 800_000,
        actualLak: 900_000,
        overagePercent: 12,
      },
    });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "100");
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

  it("shows budget-warning toast with overagePercent=100 for a zero-allocation category", async () => {
    // The API returns overagePercent=100 when the category has allocatedLak=0
    // (any spend is 100% over a zero budget).  The toast must still render
    // correctly — the percentage must be shown as "100%" and the title must
    // name the category.
    const user = userEvent.setup();
    mocks.createFn.mockResolvedValue({
      budgetWarning: {
        categoryName: "Miscellaneous",
        allocatedLak: 0,
        actualLak: 50_000,
        overagePercent: 100,
      },
    });

    renderModal();
    await user.type(screen.getByTestId("input-amount"), "50");
    await user.click(screen.getByTestId("button-save-expense"));

    await waitFor(() => {
      const calls = mocks.toastFn.mock.calls.map((c: unknown[]) => c[0] as Record<string, unknown>);
      const warning = calls.find(
        (c) => c.variant === "destructive" && String(c.title).includes("ເກີນງົບ"),
      );
      expect(warning).toBeDefined();
      expect(String(warning!.title)).toContain("Miscellaneous");
      expect(descriptionText(warning!.description)).toContain("100%");
      expect(warning!.duration).toBe(Infinity);
    });
  });
});
