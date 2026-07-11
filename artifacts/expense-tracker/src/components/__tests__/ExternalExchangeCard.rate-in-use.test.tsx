/**
 * Verifies users actually SEE the "currency in use" warning when a cash
 * exchange edit/delete is blocked by the server.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The server rejects editing/deleting an external-plan cash exchange with a
 * 422 (code EXCHANGE_RATE_IN_USE + currencies list) when the exchange is the
 * only rate source for a currency that already has expenses. The client maps
 * that response to the localized `external.exchangeRateInUse` message; only
 * the server path was covered by automated tests, so a refactor could silently
 * downgrade the warning to a generic error toast without any test failing.
 *
 * Covered
 *   ✓ blocked DELETE → toast shows exchangeRateInUse with the stranded currencies
 *   ✓ blocked EDIT (save) → toast shows exchangeRateInUse with the stranded currencies
 *   ✓ 422 WITHOUT the code on save → falls back to exchangeNoRateFrom (not rate-in-use)
 *   ✓ non-422 delete failure → generic exchangeDeleteFail (not rate-in-use)
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";

// ---------------------------------------------------------------------------
// Stable spies (referenced from the mocks below so tests can assert on them).
// ---------------------------------------------------------------------------

const toastSpy = vi.fn();
const deleteMutateSpy = vi.fn();
const updateMutateSpy = vi.fn();
const createMutateSpy = vi.fn();

/**
 * Mirrors the real ApiError shape (status + parsed error body in `data`).
 * The component does `err instanceof ApiError`, and both this file and the
 * component resolve ApiError through the same mocked module, so instances of
 * this class pass that check. vi.hoisted lifts the definition above the
 * hoisted vi.mock factory that references it.
 */
const { MockApiError } = vi.hoisted(() => {
  class MockApiError extends Error {
    status: number;
    data: unknown;
    constructor(status: number, data: unknown) {
      super(`HTTP ${status}`);
      this.status = status;
      this.data = data;
    }
  }
  return { MockApiError };
});

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("lucide-react", () => ({
  ArrowRight: () => null,
  Pencil: () => null,
  Plus: () => null,
  Trash2: () => null,
  X: () => null,
}));

vi.mock("@/components/ui/input", () => ({
  Input: React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
    (props, ref) => <input ref={ref} {...props} />,
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({ children, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...p}>{children}</label>
  ),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: { external: externalLo } }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock("@workspace/api-client-react", () => ({
  ApiError: MockApiError,
  useCreateExternalExchange: () => ({
    mutateAsync: createMutateSpy,
    isPending: false,
  }),
  useUpdateExternalExchange: () => ({
    mutateAsync: updateMutateSpy,
    isPending: false,
  }),
  useDeleteExternalExchange: () => ({
    mutateAsync: deleteMutateSpy,
    isPending: false,
  }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

import ExternalExchangeCard from "@/components/ExternalExchangeCard";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const EXCHANGE_ID = 7;

/** One recorded USD → THB exchange; THB expenses depend on its derived rate. */
const baseProps = {
  tripId: 42,
  canEdit: true,
  baseCurrency: "USD",
  destination: "Bangkok",
  exchanges: [
    {
      id: EXCHANGE_ID,
      tripId: 42,
      fromCurrency: "USD",
      amountGiven: 100,
      toCurrency: "THB",
      amountReceived: 3600,
      rate: 36,
      exchangeDate: "2026-05-02",
      createdAt: "2026-05-02T08:00:00.000Z",
    },
  ],
  effectiveRates: [
    { currency: "USD", rate: 20_000 },
    { currency: "THB", rate: 555.55 },
  ],
  cashAmounts: [{ currency: "USD", amount: 500 }],
  cashBalances: [
    { currency: "USD", amount: 400 },
    { currency: "THB", amount: 3600 },
  ],
};

function rateInUse422(currencies: string[]): Error {
  return new MockApiError(422, {
    message: "exchange rate in use",
    code: "EXCHANGE_RATE_IN_USE",
    currencies,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ExternalExchangeCard — stranded-currency (EXCHANGE_RATE_IN_USE) warning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the specific stranded-currency message when a delete is blocked", async () => {
    deleteMutateSpy.mockRejectedValueOnce(rateInUse422(["THB"]));

    render(<ExternalExchangeCard {...baseProps} />);
    fireEvent.click(screen.getByTestId(`button-delete-exchange-${EXCHANGE_ID}`));

    await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(1));
    expect(deleteMutateSpy).toHaveBeenCalledWith({ exchangeId: EXCHANGE_ID });
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "destructive",
      title: externalLo.exchangeRateInUse("THB"),
    });
    // The exact localized copy names the currency (regression guard against a
    // generic error toast replacing the specific warning).
    const title = toastSpy.mock.calls[0][0].title as string;
    expect(title).toContain("THB");
    expect(title).not.toBe(externalLo.exchangeDeleteFail);
  });

  it("joins multiple stranded currencies in the delete warning", async () => {
    deleteMutateSpy.mockRejectedValueOnce(rateInUse422(["THB", "VND"]));

    render(<ExternalExchangeCard {...baseProps} />);
    fireEvent.click(screen.getByTestId(`button-delete-exchange-${EXCHANGE_ID}`));

    await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(1));
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "destructive",
      title: externalLo.exchangeRateInUse("THB, VND"),
    });
    expect(toastSpy.mock.calls[0][0].title).toContain("THB, VND");
  });

  it("shows the stranded-currency message when an edit (save) is blocked", async () => {
    updateMutateSpy.mockRejectedValueOnce(rateInUse422(["THB"]));

    render(<ExternalExchangeCard {...baseProps} />);
    // Open the edit form for the recorded exchange (amounts pre-filled, so
    // client-side validation passes and the server mutation runs).
    fireEvent.click(screen.getByTestId(`button-edit-exchange-${EXCHANGE_ID}`));
    fireEvent.click(screen.getByTestId("button-save-exchange"));

    await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(1));
    expect(updateMutateSpy).toHaveBeenCalledWith({
      exchangeId: EXCHANGE_ID,
      data: {
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3600,
      },
    });
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "destructive",
      title: externalLo.exchangeRateInUse("THB"),
    });
  });

  it("falls back to the no-rate message for a 422 WITHOUT the in-use code", async () => {
    updateMutateSpy.mockRejectedValueOnce(
      new MockApiError(422, { message: "no usable rate" }),
    );

    render(<ExternalExchangeCard {...baseProps} />);
    fireEvent.click(screen.getByTestId(`button-edit-exchange-${EXCHANGE_ID}`));
    fireEvent.click(screen.getByTestId("button-save-exchange"));

    await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(1));
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "destructive",
      title: externalLo.exchangeNoRateFrom("USD"),
    });
  });

  it("shows the generic delete failure for a non-422 error", async () => {
    deleteMutateSpy.mockRejectedValueOnce(new MockApiError(500, null));

    render(<ExternalExchangeCard {...baseProps} />);
    fireEvent.click(screen.getByTestId(`button-delete-exchange-${EXCHANGE_ID}`));

    await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(1));
    expect(toastSpy).toHaveBeenCalledWith({
      variant: "destructive",
      title: externalLo.exchangeDeleteFail,
    });
  });
});
