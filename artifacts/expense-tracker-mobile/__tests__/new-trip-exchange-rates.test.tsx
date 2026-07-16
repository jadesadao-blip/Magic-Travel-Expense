/**
 * Unit tests for the exchange-rate section of the new-trip screen
 * (app/(home)/trip/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The exchange-rate pre-fill logic was added to new.tsx with no automated
 * coverage.  Regressions such as "rate not sent to createTrip" or "UI always
 * showing 0" would ship silently without these tests.
 *
 * Covered
 *   ✓ USD row renders pre-filled with 22 000 when no saved rates exist
 *   ✓ rawRateStrings representation is "22000" (the value shown in the input)
 *   ✓ user can edit the USD rate; updated value is sent to createTrip
 *   ✓ user can remove the USD row; exchangeRates is omitted from the payload
 *   ✓ additional non-USD rate can be added and is included in the payload
 *   ✓ cachedUser.defaultExchangeRates are restored on mount (ensureUsdDefault)
 *   ✓ ensureUsdDefault: cached USD with 0 rate → reset to 22 000
 *   ✓ ensureUsdDefault: cached rates without USD → USD prepended at 22 000
 *   ✓ ensureUsdDefault: cached USD with valid rate → that rate is kept
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockCreateTrip = jest.fn().mockResolvedValue({ id: 99 });
const mockUpdateUser = jest.fn().mockResolvedValue({ id: 1, fullName: "Test User" });
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockSetQueryData = jest.fn();
const mockReplace = jest.fn();
const mockShowAlert = jest.fn();

let mockCachedUser: unknown = undefined;
const mockGetQueryData = jest.fn((_key: unknown) => mockCachedUser);

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useCreateTrip: () => ({ mutateAsync: mockCreateTrip, isPending: false }),
  useListTemplates: () => ({ data: [] }),
  useUpdateCurrentUser: () => ({ mutateAsync: mockUpdateUser }),
  BASE_CURRENCIES: ["LAK", "USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD"],
  EXCHANGE_RATE_CURRENCIES: ["USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD", "MMK"],
  getGetCurrentUserQueryKey: () => ["current-user"],
  getListTripsQueryKey: () => ["trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: mockGetQueryData,
    setQueryData: mockSetQueryData,
    invalidateQueries: mockInvalidateQueries,
  }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    card: "#fff",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    secondary: "#f1f5f9",
    input: "#f9fafb",
    destructive: "#ef4444",
    radius: 8,
    radiusInput: 6,
    radiusCard: 12,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { ActionSheetIOS } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import NewTripScreen from "../app/(home)/trip/new";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function renderNew(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<NewTripScreen />);
  });
  return tree;
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const el = tree.root.findByProps({ testID });
  const onChangeText = el.props.onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

function press(tree: ReactTestRenderer, testID: string) {
  const el = tree.root.findByProps({ testID });
  const onPress = el.props.onPress as () => void;
  act(() => onPress());
}

async function pressAsync(tree: ReactTestRenderer, testID: string) {
  const el = tree.root.findByProps({ testID });
  const onPress = el.props.onPress as () => void;
  await act(async () => {
    onPress();
    await flushPromises();
  });
}

function getRateInputValue(tree: ReactTestRenderer, currency: string): string {
  return tree.root.findByProps({ testID: `rate-input-${currency}` }).props
    .value as string;
}

function hasRateRow(tree: ReactTestRenderer, currency: string): boolean {
  return (
    tree.root.findAllByProps({ testID: `rate-row-${currency}` }).length > 0
  );
}

/** Fill the minimum required fields so the form can submit. */
function fillRequiredFields(tree: ReactTestRenderer) {
  typeText(tree, "new-trip-name", "Test Trip");
  typeText(tree, "new-trip-start-date", "2026-06-01");
  typeText(tree, "new-trip-end-date", "2026-06-07");
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("NewTripScreen — exchange-rate pre-fill (no saved rates)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
  });

  it("renders a USD row pre-filled with 22000 when no cached rates exist", () => {
    const tree = renderNew();

    expect(hasRateRow(tree, "USD")).toBe(true);
    expect(getRateInputValue(tree, "USD")).toBe("22000");
  });

  it("does not render a CNY row by default", () => {
    const tree = renderNew();

    expect(hasRateRow(tree, "CNY")).toBe(false);
  });
});

describe("NewTripScreen — exchange-rate editing", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
  });

  it("sends the edited USD rate to createTrip", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    typeText(tree, "rate-input-USD", "25000");

    await pressAsync(tree, "new-trip-submit");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    expect(mockCreateTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          exchangeRates: [{ currency: "USD", rate: 25000 }],
        }),
      }),
    );
  });

  it("omits exchangeRates from the payload when the USD row is removed", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    press(tree, "rate-remove-USD");

    expect(hasRateRow(tree, "USD")).toBe(false);

    await pressAsync(tree, "new-trip-submit");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    const callArg = mockCreateTrip.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(callArg.data.exchangeRates).toBeUndefined();
  });

  it("includes additional non-USD rates added by the user in the payload", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    press(tree, "add-rate-btn");

    const nextCurrency = "CNY";
    expect(hasRateRow(tree, nextCurrency)).toBe(true);

    typeText(tree, `rate-input-${nextCurrency}`, "3100");

    await pressAsync(tree, "new-trip-submit");

    expect(mockCreateTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          exchangeRates: expect.arrayContaining([
            { currency: "USD", rate: 22000 },
            { currency: nextCurrency, rate: 3100 },
          ]),
        }),
      }),
    );
  });

  it("only sends rates with rate > 0 — a cleared input is excluded", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    typeText(tree, "rate-input-USD", "");

    await pressAsync(tree, "new-trip-submit");

    const callArg = mockCreateTrip.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(callArg.data.exchangeRates).toBeUndefined();
  });
});

describe("NewTripScreen — rate input validation (non-numeric rejection)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
  });

  it("strips alphabetic characters and keeps only the numeric portion", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "22abc");

    expect(getRateInputValue(tree, "USD")).toBe("22");
  });

  it("shows an inline error when non-numeric characters are stripped", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "22abc");

    const errorEl = tree.root.findAllByProps({ testID: "rate-error-USD" });
    expect(errorEl.length).toBeGreaterThan(0);
    expect(errorEl[0].props.children).toBeTruthy();
  });

  it("leaves the field empty (not a previous valid value) when only non-numeric chars are typed", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "abc");

    expect(getRateInputValue(tree, "USD")).toBe("");
  });

  it("shows an error for pure-alphabetic input", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "abc");

    const errorEl = tree.root.findAllByProps({ testID: "rate-error-USD" });
    expect(errorEl.length).toBeGreaterThan(0);
  });

  it("clears the error when the user corrects to valid numeric input", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "22abc");
    expect(tree.root.findAllByProps({ testID: "rate-error-USD" }).length).toBeGreaterThan(0);

    typeText(tree, "rate-input-USD", "22000");
    expect(tree.root.findAllByProps({ testID: "rate-error-USD" }).length).toBe(0);
  });

  it("does not show an error for a valid decimal input", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "22000.50");

    expect(tree.root.findAllByProps({ testID: "rate-error-USD" }).length).toBe(0);
    expect(getRateInputValue(tree, "USD")).toBe("22000.50");
  });

  it("does not show an error for comma-separated values like 22,000", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "22,000");

    expect(tree.root.findAllByProps({ testID: "rate-error-USD" }).length).toBe(0);
    expect(getRateInputValue(tree, "USD")).toBe("22,000");
  });

  it("stripped value is submitted — not the raw text with invalid chars", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    typeText(tree, "rate-input-USD", "25abc");

    await pressAsync(tree, "new-trip-submit");

    expect(mockCreateTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          exchangeRates: [{ currency: "USD", rate: 25 }],
        }),
      }),
    );
  });
});

describe("NewTripScreen — per-currency default rate on currency switch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
    (globalThis as unknown as Record<string, unknown>).__testPlatform = "ios";
  });

  afterEach(() => {
    delete (globalThis as unknown as Record<string, unknown>).__testPlatform;
  });

  /** Open row `currency`'s picker and choose `target` via the iOS action sheet. */
  function switchCurrency(tree: ReactTestRenderer, currency: string, target: string) {
    const spy = jest
      .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
      .mockImplementation((opts, callback) => {
        const idx = (opts.options as string[]).indexOf(target);
        expect(idx).toBeGreaterThanOrEqual(0);
        act(() => callback(idx));
      });
    // The rate row contains two buttons: the currency badge (first) and the
    // remove button (which has a testID of its own) — press the badge.
    const buttons = tree.root
      .findByProps({ testID: `rate-row-${currency}` })
      .findAllByProps({ accessibilityRole: "button" })
      .filter((el) => el.props.testID !== `rate-remove-${currency}`);
    act(() => (buttons[0].props.onPress as () => void)());
    spy.mockRestore();
  }

  it("prefills the THB fallback (not the USD rate) when switching USD → THB", () => {
    const tree = renderNew();
    expect(getRateInputValue(tree, "USD")).toBe("22000");

    switchCurrency(tree, "USD", "THB");

    expect(hasRateRow(tree, "THB")).toBe(true);
    expect(getRateInputValue(tree, "THB")).toBe("620");
  });

  it("prefills each currency's own fallback when switching through several", () => {
    const tree = renderNew();

    switchCurrency(tree, "USD", "JPY");
    expect(getRateInputValue(tree, "JPY")).toBe("145");

    switchCurrency(tree, "JPY", "EUR");
    expect(getRateInputValue(tree, "EUR")).toBe("24000");
  });

  it("clears the field when switching to a currency with no known fallback", () => {
    const tree = renderNew();

    switchCurrency(tree, "USD", "MMK");

    expect(getRateInputValue(tree, "MMK")).toBe("");
  });

  it("preserves a hand-typed rate when switching currency", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "25000");
    switchCurrency(tree, "USD", "THB");

    expect(getRateInputValue(tree, "THB")).toBe("25000");
  });

  it("prefills the new currency's fallback when the field was manually cleared", () => {
    const tree = renderNew();

    typeText(tree, "rate-input-USD", "");
    switchCurrency(tree, "USD", "THB");

    expect(getRateInputValue(tree, "THB")).toBe("620");
  });

  it("empty-seeded added row picks up the new currency's fallback on switch", () => {
    const tree = renderNew();

    press(tree, "add-rate-btn");
    // add-rate seeds the next currency (CNY) with an empty input.
    expect(getRateInputValue(tree, "CNY")).toBe("");

    switchCurrency(tree, "CNY", "KRW");

    expect(getRateInputValue(tree, "KRW")).toBe("16");
  });
});

describe("NewTripScreen — ensureUsdDefault from cachedUser.defaultExchangeRates", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("restores saved rates that include a valid USD entry", () => {
    mockCachedUser = {
      defaultExchangeRates: [{ currency: "USD", rate: 23500 }],
    };

    const tree = renderNew();

    expect(hasRateRow(tree, "USD")).toBe(true);
    expect(getRateInputValue(tree, "USD")).toBe("23500");
  });

  it("prepends USD at 22000 when saved rates contain no USD entry", () => {
    mockCachedUser = {
      defaultExchangeRates: [{ currency: "THB", rate: 650 }],
    };

    const tree = renderNew();

    expect(hasRateRow(tree, "USD")).toBe(true);
    expect(getRateInputValue(tree, "USD")).toBe("22000");
    expect(hasRateRow(tree, "THB")).toBe(true);
    expect(getRateInputValue(tree, "THB")).toBe("650");
  });

  it("resets USD to 22000 when the saved USD entry has a rate of 0", () => {
    mockCachedUser = {
      defaultExchangeRates: [{ currency: "USD", rate: 0 }],
    };

    const tree = renderNew();

    expect(hasRateRow(tree, "USD")).toBe(true);
    expect(getRateInputValue(tree, "USD")).toBe("22000");
  });

  it("falls back to the default USD 22000 when defaultExchangeRates is absent", () => {
    mockCachedUser = { fullName: "Test User" };

    const tree = renderNew();

    expect(hasRateRow(tree, "USD")).toBe(true);
    expect(getRateInputValue(tree, "USD")).toBe("22000");
  });

  it("sends saved rates (with ensureUsdDefault) when submitting", async () => {
    mockCachedUser = {
      defaultExchangeRates: [
        { currency: "USD", rate: 21000 },
        { currency: "THB", rate: 620 },
      ],
    };

    const tree = renderNew();
    fillRequiredFields(tree);

    await pressAsync(tree, "new-trip-submit");

    expect(mockCreateTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          exchangeRates: expect.arrayContaining([
            { currency: "USD", rate: 21000 },
            { currency: "THB", rate: 620 },
          ]),
        }),
      }),
    );
  });
});

describe("NewTripScreen — exchange rates persisted to user profile after trip creation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
  });

  it("calls updateUser with the valid exchange rates after createTrip succeeds", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    typeText(tree, "rate-input-USD", "24000");

    await pressAsync(tree, "new-trip-submit");

    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { defaultExchangeRates: [{ currency: "USD", rate: 24000 }] },
    });
  });

  it("writes the updateUser response into the query cache so subsequent opens pick it up", async () => {
    const updatedUser = {
      id: 1,
      fullName: "Test User",
      defaultExchangeRates: [{ currency: "USD", rate: 24000 }],
    };
    mockUpdateUser.mockResolvedValueOnce(updatedUser);

    const tree = renderNew();
    fillRequiredFields(tree);

    await pressAsync(tree, "new-trip-submit");

    expect(mockSetQueryData).toHaveBeenCalledWith(
      ["current-user"],
      updatedUser,
    );
  });

  it("does not call updateUser when all exchange rate rows are removed", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    press(tree, "rate-remove-USD");

    await pressAsync(tree, "new-trip-submit");

    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("does not call updateUser when rate inputs are all cleared to 0", async () => {
    const tree = renderNew();
    fillRequiredFields(tree);

    typeText(tree, "rate-input-USD", "");

    await pressAsync(tree, "new-trip-submit");

    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("still navigates to the new trip even if updateUser throws", async () => {
    mockUpdateUser.mockRejectedValueOnce(new Error("network error"));

    const tree = renderNew();
    fillRequiredFields(tree);

    await pressAsync(tree, "new-trip-submit");

    expect(mockReplace).toHaveBeenCalledWith("/(home)/trip/99");
    expect(mockShowAlert).not.toHaveBeenCalled();
  });
});
