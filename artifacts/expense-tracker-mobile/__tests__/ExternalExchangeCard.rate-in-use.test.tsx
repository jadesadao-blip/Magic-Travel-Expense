/**
 * Verifies mobile users actually SEE the "currency in use" warning when a
 * cash exchange edit/delete is blocked by the server.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The server rejects editing/deleting an external-plan cash exchange with a
 * 422 (code EXCHANGE_RATE_IN_USE + currencies list) when the exchange is the
 * only rate source for a currency that already has expenses. The mobile
 * ExternalExchangeCard maps that to the localized `exchangeRateInUse` alert;
 * without UI coverage a refactor could silently downgrade the warning to the
 * generic delete/save failure message.
 *
 * Covered
 *   ✓ blocked DELETE → showAlert with exchangeRateInUse + stranded currencies
 *   ✓ blocked EDIT (save) → showAlert with exchangeRateInUse + stranded currencies
 *   ✓ 422 WITHOUT the code on save → falls back to exchangeNoRateFrom
 *   ✓ non-422 delete failure → generic exchangeDeleteFail
 *
 * Strategy
 * --------
 * - showConfirm is mocked to capture the onConfirm callback so tests drive the
 *   delete confirmation deterministically.
 * - ApiError is redefined in the api-client-react mock; the component and this
 *   file resolve it through the same mocked module so `instanceof` passes.
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockShowAlert = jest.fn();
const mockShowConfirm = jest.fn();
const mockDeleteExchange = jest.fn();
const mockUpdateExchange = jest.fn();
const mockCreateExchange = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => {
  class ApiError extends Error {
    status: number;
    data: unknown;
    constructor(status: number, data: unknown) {
      super(`HTTP ${status}`);
      this.status = status;
      this.data = data;
    }
  }
  return {
    ApiError,
    useCreateExternalExchange: () => ({
      mutateAsync: mockCreateExchange,
      isPending: false,
    }),
    useUpdateExternalExchange: () => ({
      mutateAsync: mockUpdateExchange,
      isPending: false,
    }),
    useDeleteExternalExchange: () => ({
      mutateAsync: mockDeleteExchange,
      isPending: false,
    }),
    getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
    getListExternalTripsQueryKey: () => ["external-trips"],
  };
});

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
  showConfirm: (...args: unknown[]) => mockShowConfirm(...args),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#ffffff",
    foreground: "#000000",
    card: "#ffffff",
    cardForeground: "#000000",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#ffffff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    accent: "#f3f4f6",
    accentForeground: "#111827",
    destructive: "#ef4444",
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

jest.mock("@/i18n", () => {
  const { externalLo } = jest.requireActual("../constants/strings/external");
  return { useI18n: () => ({ t: { external: externalLo } }) };
});

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { ExternalExchangeCard } from "../components/ExternalExchangeCard";
import { externalLo } from "../constants/strings/external";
import { ApiError } from "@workspace/api-client-react";

// ── helpers / fixtures ────────────────────────────────────────────────────────

async function flushPromises() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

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
} as unknown as Parameters<typeof ExternalExchangeCard>[0];

function rateInUse422(currencies: string[]) {
  return new (ApiError as unknown as new (
    status: number,
    data: unknown,
  ) => Error)(422, {
    message: "exchange rate in use",
    code: "EXCHANGE_RATE_IN_USE",
    currencies,
  });
}

function renderCard(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalExchangeCard {...baseProps} />);
  });
  return tree;
}

function pressHandler(tree: ReactTestRenderer, testID: string): () => void {
  const { props } = tree.root.findAllByProps({ testID })[0];
  return (props as { onPress: () => void }).onPress;
}

function press(tree: ReactTestRenderer, testID: string) {
  act(() => {
    pressHandler(tree, testID)();
  });
}

/** Taps delete, then runs the captured showConfirm onConfirm callback. */
async function deleteAndConfirm(tree: ReactTestRenderer) {
  press(tree, `external-delete-exchange-${EXCHANGE_ID}`);
  expect(mockShowConfirm).toHaveBeenCalledTimes(1);
  const onConfirm = mockShowConfirm.mock.calls[0][2] as () => Promise<void>;
  await act(async () => {
    await onConfirm();
    await flushPromises();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalExchangeCard (mobile) — stranded-currency warning", () => {
  let tree: ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      tree?.unmount();
    });
    tree = null;
  });

  it("shows the specific stranded-currency alert when a delete is blocked", async () => {
    mockDeleteExchange.mockRejectedValueOnce(rateInUse422(["THB"]));

    tree = renderCard();
    await deleteAndConfirm(tree);

    expect(mockDeleteExchange).toHaveBeenCalledWith({
      exchangeId: EXCHANGE_ID,
    });
    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.exchangeRateInUse("THB"),
    );
    const message = mockShowAlert.mock.calls[0][0] as string;
    expect(message).toContain("THB");
    expect(message).not.toBe(externalLo.exchangeDeleteFail);
  });

  it("joins multiple stranded currencies in the delete alert", async () => {
    mockDeleteExchange.mockRejectedValueOnce(rateInUse422(["THB", "VND"]));

    tree = renderCard();
    await deleteAndConfirm(tree);

    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.exchangeRateInUse("THB, VND"),
    );
    expect(mockShowAlert.mock.calls[0][0]).toContain("THB, VND");
  });

  it("shows the stranded-currency alert when an edit (save) is blocked", async () => {
    mockUpdateExchange.mockRejectedValueOnce(rateInUse422(["THB"]));

    tree = renderCard();
    // Open the edit form (amounts pre-filled from the recorded exchange, so
    // client-side validation passes and the server mutation runs).
    press(tree, `external-edit-exchange-${EXCHANGE_ID}`);
    await act(async () => {
      pressHandler(tree!, "external-save-exchange")();
      await flushPromises();
    });

    expect(mockUpdateExchange).toHaveBeenCalledWith({
      exchangeId: EXCHANGE_ID,
      data: {
        fromCurrency: "USD",
        amountGiven: 100,
        toCurrency: "THB",
        amountReceived: 3600,
      },
    });
    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.exchangeRateInUse("THB"),
    );
  });

  it("falls back to the no-rate alert for a 422 WITHOUT the in-use code", async () => {
    mockUpdateExchange.mockRejectedValueOnce(
      new (ApiError as unknown as new (
        status: number,
        data: unknown,
      ) => Error)(422, { message: "no usable rate" }),
    );

    tree = renderCard();
    press(tree, `external-edit-exchange-${EXCHANGE_ID}`);
    await act(async () => {
      pressHandler(tree!, "external-save-exchange")();
      await flushPromises();
    });

    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.exchangeNoRateFrom("USD"),
    );
  });

  it("shows the generic delete failure for a non-422 error", async () => {
    mockDeleteExchange.mockRejectedValueOnce(
      new (ApiError as unknown as new (
        status: number,
        data: unknown,
      ) => Error)(500, null),
    );

    tree = renderCard();
    await deleteAndConfirm(tree);

    expect(mockShowAlert).toHaveBeenCalledWith(externalLo.exchangeDeleteFail);
  });
});
