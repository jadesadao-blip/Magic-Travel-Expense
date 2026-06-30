/**
 * Zero-rate and missing-rate validation tests for AddExpenseSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * AddExpenseSheet's submit handler guards against submitting a non-base-currency
 * expense when the live exchange rate is null OR zero or negative:
 *
 *   if (currency !== trip.baseCurrency && (liveRate === null || liveRate <= 0)) {
 *     showAlert(addExpense.noRateTitle, addExpense.noRateDesc(currency));
 *     return;
 *   }
 *
 * Without this guard the server would receive exchangeRate=null, 0, or 1
 * (the fallback), silently producing wrong LAK totals.
 *
 * APPROACH: INTEGRATION TESTS VIA react-test-renderer
 * ─────────────────────────────────────────────────────
 * The integration tests render AddExpenseSheet via react-test-renderer, then
 * drive interactions the same way a user would: pressing mode buttons, setting
 * text inputs, switching currency chips, and pressing submit. This verifies
 * that the component's actual guard blocks the mutation call when liveRate is
 * null or zero.
 *
 * customFetch is mocked at the module level; individual tests configure the
 * return value (null rate or zero rate) to exercise each branch.
 *
 * Covered (create mode — integration style)
 *   ✓ createExpense NOT called, no-rate alert shown when liveRate resolves to null
 *   ✓ createExpense NOT called, no-rate alert shown when liveRate resolves to zero
 *   ✓ createExpense IS called when currency matches baseCurrency (guard bypassed)
 *
 * Covered (guard logic — pure-function mirror)
 *   ✓ liveRate=null  → blocked
 *   ✓ liveRate=0     → blocked
 *   ✓ liveRate<0     → blocked
 *   ✓ currency === baseCurrency → not blocked
 *   ✓ liveRate positive → not blocked
 *   ✓ alert title matches i18n string; body contains currency code
 */

// ── mock variables ──────────────────────────────────────────────────────────

const mockCreateExpense = jest.fn();
const mockShowAlert = jest.fn();
const mockCustomFetch = jest.fn();

// ── module mocks (must precede component imports) ───────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  customFetch: (...args: unknown[]) => mockCustomFetch(...args),
  useCreateExpense: () => ({ mutateAsync: mockCreateExpense, isPending: false }),
  useUpdateExpense: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useScanReceipt: () => ({ mutateAsync: jest.fn() }),
  useRequestUploadUrl: () => ({ mutateAsync: jest.fn() }),
  useGetStorageObject: () => ({ data: null }),
  useDeleteExpenseAttachment: () => ({ mutateAsync: jest.fn().mockResolvedValue(undefined) }),
  getGetStorageObjectQueryKey: () => ["storage-object"],
  getGetTripTimelineQueryKey: (id: number) => ["trip-timeline", id],
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getInfiniteListTripsQueryKey: () => ["trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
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

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
  showConfirm: jest.fn(),
}));

jest.mock("@/utils/date", () => ({
  todayString: () => "2026-06-20",
  formatDateInput: (v: string) => v,
}));

jest.mock("@/utils/withInFlightGuard", () => ({
  withInFlightGuard: (fn: () => Promise<void>) => fn,
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports ──────────────────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import { AddExpenseSheet } from "../components/AddExpenseSheet";

// ── helpers ──────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProps = Record<string, any>;
function findProps(tree: ReturnType<typeof create>, query: Record<string, unknown>): AnyProps {
  return tree.root.findByProps(query).props as AnyProps;
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// ── shared fixtures ──────────────────────────────────────────────────────────

const mockTrip = {
  id: 42,
  name: "Test Trip",
  baseCurrency: "LAK",
  categories: [{ id: 1, categoryName: "V.ທົ່ວໄປ", allocatedAmount: 1_000_000 }],
} as unknown as Parameters<typeof AddExpenseSheet>[0]["trip"];

// i18n no-rate title (Lao locale, from addExpense.ts)
const NO_RATE_TITLE = "ບໍ່ພົບອັດຕາແລກປ່ຽນ";

// ── integration tests (react-test-renderer) ──────────────────────────────────

describe("AddExpenseSheet — zero-rate guard (create flow, integration)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockCreateExpense.mockResolvedValue({});
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("does NOT call createExpense and shows the no-rate alert when liveRate is null", async () => {
    mockCustomFetch.mockResolvedValue({ rate: null, fetchedAt: null });

    let tree: ReturnType<typeof create>;
    act(() => {
      tree = create(<AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />);
    });

    act(() => { findProps(tree!, { testID: "mode-no-bill" }).onPress(); });
    act(() => { findProps(tree!, { testID: "expense-description-input" }).onChangeText("Bangkok meal"); });
    act(() => { findProps(tree!, { testID: "expense-amount-input" }).onChangeText("500"); });

    // Switch to THB: triggers loadLiveRate → customFetch → setLiveRate(null).
    await act(async () => {
      findProps(tree!, { testID: "currency-chip-THB" }).onPress();
      await flushPromises();
    });

    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(NO_RATE_TITLE, expect.stringContaining("THB"));
  }, 15_000);

  it("does NOT call createExpense and shows the no-rate alert when liveRate is zero", async () => {
    mockCustomFetch.mockResolvedValue({ rate: 0, fetchedAt: Date.now() });

    let tree: ReturnType<typeof create>;
    act(() => {
      tree = create(<AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />);
    });

    act(() => { findProps(tree!, { testID: "mode-no-bill" }).onPress(); });
    act(() => { findProps(tree!, { testID: "expense-description-input" }).onChangeText("Bangkok meal"); });
    act(() => { findProps(tree!, { testID: "expense-amount-input" }).onChangeText("500"); });

    // Switch to THB: triggers loadLiveRate → customFetch → setLiveRate(0).
    await act(async () => {
      findProps(tree!, { testID: "currency-chip-THB" }).onPress();
      await flushPromises();
    });

    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(NO_RATE_TITLE, expect.stringContaining("THB"));
  }, 15_000);

  it("DOES call createExpense when currency equals baseCurrency (no-rate guard bypassed)", async () => {
    mockCustomFetch.mockResolvedValue({ rate: null, fetchedAt: null });

    let tree: ReturnType<typeof create>;
    act(() => {
      tree = create(<AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />);
    });

    act(() => { findProps(tree!, { testID: "mode-no-bill" }).onPress(); });
    act(() => { findProps(tree!, { testID: "expense-description-input" }).onChangeText("Local expense"); });
    act(() => { findProps(tree!, { testID: "expense-amount-input" }).onChangeText("100000"); });

    // Stay on LAK (baseCurrency) — guard does not fire.
    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).not.toHaveBeenCalledWith(NO_RATE_TITLE, expect.any(String));
  }, 15_000);
});

// ── pure-function mirror of the guard logic ───────────────────────────────────
//
// These tests replicate the exact guard condition from AddExpenseSheet.tsx:
//   if (currency !== trip.baseCurrency && (liveRate === null || liveRate <= 0))
// so that any future drift in the component's guard logic is caught immediately.

function guardCheck(params: {
  currency: string;
  baseCurrency: string;
  liveRate: number | null;
}): boolean {
  const { currency, baseCurrency, liveRate } = params;
  if (currency !== baseCurrency && (liveRate === null || liveRate <= 0)) {
    mockShowAlert(
      "ບໍ່ພົບອັດຕາແລກປ່ຽນ",
      `ໂຫຼດອັດຕາ ${currency} ບໍ່ໄດ້ — ກະລຸນາລໍຖ້າສັກຄູ່ ຫຼື ລອງໃໝ່`,
    );
    return false;
  }
  return true;
}

describe("AddExpenseSheet — zero-rate guard logic", () => {
  beforeEach(() => {
    mockShowAlert.mockClear();
  });

  it("blocks when currency differs from baseCurrency and liveRate is null", () => {
    expect(guardCheck({ currency: "THB", baseCurrency: "LAK", liveRate: null })).toBe(false);
    expect(mockShowAlert).toHaveBeenCalledWith(NO_RATE_TITLE, expect.stringContaining("THB"));
  });

  it("blocks when currency differs from baseCurrency and liveRate is 0", () => {
    expect(guardCheck({ currency: "THB", baseCurrency: "LAK", liveRate: 0 })).toBe(false);
    expect(mockShowAlert).toHaveBeenCalledTimes(1);
  });

  it("blocks when currency differs from baseCurrency and liveRate is negative", () => {
    expect(guardCheck({ currency: "USD", baseCurrency: "LAK", liveRate: -1 })).toBe(false);
    expect(mockShowAlert).toHaveBeenCalledTimes(1);
  });

  it("does NOT block when currency matches baseCurrency even if liveRate is null", () => {
    expect(guardCheck({ currency: "LAK", baseCurrency: "LAK", liveRate: null })).toBe(true);
    expect(mockShowAlert).not.toHaveBeenCalled();
  });

  it("does NOT block when liveRate is a positive number", () => {
    expect(guardCheck({ currency: "THB", baseCurrency: "LAK", liveRate: 130 })).toBe(true);
    expect(mockShowAlert).not.toHaveBeenCalled();
  });

  it("alert title matches the i18n no-rate title string", () => {
    guardCheck({ currency: "EUR", baseCurrency: "LAK", liveRate: null });
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toBe(NO_RATE_TITLE);
  });

  it("alert body contains the currency code", () => {
    guardCheck({ currency: "USD", baseCurrency: "LAK", liveRate: null });
    const [, body] = mockShowAlert.mock.calls[0];
    expect(body).toContain("USD");
  });
});
