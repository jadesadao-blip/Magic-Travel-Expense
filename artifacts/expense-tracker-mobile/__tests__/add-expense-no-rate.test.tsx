/**
 * No-rate pre-submit guard tests for AddExpenseSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * AddExpenseSheet has a pre-submit guard that blocks saving a foreign-currency
 * expense when `liveRate` is null (the live-rate fetch failed or is pending).
 * The guard calls showAlert and returns early so createExpense is never called,
 * preventing a silent 1:1 LAK conversion from corrupting trip totals.
 *
 *   if (currency !== trip.baseCurrency && liveRate === null) {
 *     showAlert(addExpense.noRateTitle, addExpense.noRateDesc(currency));
 *     return;
 *   }
 *
 * Without an automated test this guard could be silently removed during a
 * refactor and the app would start creating bad exchange-rate records
 * undetected.
 *
 * APPROACH: COMPONENT-LEVEL WITH REACT-TEST-RENDERER
 * ─────────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project, but `react-test-renderer` works.  These
 * tests follow the exact pattern established in
 * AddExpenseSheet.invalidation.test.tsx: render the real AddExpenseSheet
 * component, interact with it via testID prop lookups, and assert on mocked
 * boundaries (showAlert, createExpense).
 *
 * The key setup:
 *   - customFetch is mocked to resolve with { rate: null } so liveRate stays
 *     null after the currency is switched to a non-base currency.
 *   - The currency chip (testID `currency-chip-THB`) is pressed to set
 *     currency state to "THB".
 *   - Promises are flushed so the liveRate useEffect settles before submit.
 *   - Submit is pressed (testID `add-expense-submit`).
 *
 * Covered scenarios (create mode)
 *   ✓ showAlert called with noRateTitle when currency switched to THB and liveRate is null
 *   ✓ showAlert body contains the foreign currency code (THB)
 *   ✓ createExpense NOT called when the guard fires
 *   ✓ showAlert NOT called for a LAK expense (no-rate guard doesn't apply)
 *   ✓ createExpense called when currency is LAK (base) — guard does not block
 */

// ── mock variables ────────────────────────────────────────────────────────────

const mockCreateExpense = jest.fn();
const mockUpdateExpense = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  customFetch: jest.fn().mockResolvedValue({ rate: null, fetchedAt: null }),
  useCreateExpense: () => ({ mutateAsync: mockCreateExpense, isPending: false }),
  useUpdateExpense: () => ({ mutateAsync: mockUpdateExpense, isPending: false }),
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

jest.mock("@/utils/alert", () => ({ showAlert: jest.fn(), showConfirm: jest.fn() }));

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

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import { AddExpenseSheet } from "../components/AddExpenseSheet";
import { showAlert } from "../utils/alert";
import { addExpenseLo as addExpense } from "../constants/strings/addExpense";

const mockShowAlert = showAlert as jest.MockedFunction<typeof showAlert>;

// ── fixtures ──────────────────────────────────────────────────────────────────

const TRIP_ID = 42;

const mockTrip = {
  id: TRIP_ID,
  tripName: "Test Trip",
  baseCurrency: "LAK",
  categories: [{ id: 1, categoryName: "ອາຫານ", allocatedAmountLak: 5_000_000, spentAmount: 0 }],
  participants: [],
  exchangeRates: [],
} as unknown as Parameters<typeof AddExpenseSheet>[0]["trip"];

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// react-test-renderer v19 types props as Record<string, unknown> under strict
// mode — cast to any to allow per-property access without per-call casts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProps = Record<string, any>;

function findProps(
  tree: ReturnType<typeof create>,
  query: Record<string, unknown>,
): AnyProps {
  return tree.root.findByProps(query).props as AnyProps;
}

// ── tests — guard fires ───────────────────────────────────────────────────────

describe("AddExpenseSheet — no-rate pre-submit guard (guard fires)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateExpense.mockResolvedValue({});
  });

  it("calls showAlert with noRateTitle when currency is switched to THB and liveRate is null", async () => {
    let tree: ReturnType<typeof create>;

    act(() => {
      tree = create(
        <AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />,
      );
    });

    // Enter MANUAL mode so the form fields are visible.
    act(() => {
      findProps(tree!, { testID: "mode-no-bill" }).onPress();
    });

    // Fill the required fields.
    act(() => {
      findProps(tree!, { testID: "expense-description-input" }).onChangeText(
        "Tokyo dinner",
      );
    });
    act(() => {
      findProps(tree!, { testID: "expense-amount-input" }).onChangeText("5000");
    });

    // Switch currency to THB — triggers a liveRate fetch that resolves to null
    // because customFetch is mocked to return { rate: null }.
    act(() => {
      findProps(tree!, { testID: "currency-chip-THB" }).onPress();
    });

    // Flush the liveRate useEffect so the mock customFetch promise settles.
    await act(async () => {
      await flushPromises();
    });

    // Submit — no-rate guard should fire before createExpense is called.
    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toBe(addExpense.noRateTitle);
  });

  it("includes the currency code in the showAlert body when the guard fires", async () => {
    let tree: ReturnType<typeof create>;

    act(() => {
      tree = create(
        <AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />,
      );
    });

    act(() => {
      findProps(tree!, { testID: "mode-no-bill" }).onPress();
    });
    act(() => {
      findProps(tree!, { testID: "expense-description-input" }).onChangeText(
        "Tokyo dinner",
      );
    });
    act(() => {
      findProps(tree!, { testID: "expense-amount-input" }).onChangeText("5000");
    });
    act(() => {
      findProps(tree!, { testID: "currency-chip-THB" }).onPress();
    });
    await act(async () => {
      await flushPromises();
    });
    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [, body] = mockShowAlert.mock.calls[0];
    expect(body).toContain("THB");
  });

  it("does NOT call createExpense when the no-rate guard fires", async () => {
    let tree: ReturnType<typeof create>;

    act(() => {
      tree = create(
        <AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />,
      );
    });

    act(() => {
      findProps(tree!, { testID: "mode-no-bill" }).onPress();
    });
    act(() => {
      findProps(tree!, { testID: "expense-description-input" }).onChangeText(
        "Tokyo dinner",
      );
    });
    act(() => {
      findProps(tree!, { testID: "expense-amount-input" }).onChangeText("5000");
    });
    act(() => {
      findProps(tree!, { testID: "currency-chip-THB" }).onPress();
    });
    await act(async () => {
      await flushPromises();
    });
    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    // Guard returned early — the API mutation must never be called.
    expect(mockCreateExpense).not.toHaveBeenCalled();
  });
});

// ── tests — guard does NOT fire ───────────────────────────────────────────────

describe("AddExpenseSheet — no-rate pre-submit guard (guard does not fire)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateExpense.mockResolvedValue({});
  });

  it("does NOT show a no-rate alert for a LAK expense even when liveRate is null", async () => {
    let tree: ReturnType<typeof create>;

    act(() => {
      tree = create(
        <AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />,
      );
    });

    // Enter MANUAL mode.
    act(() => {
      findProps(tree!, { testID: "mode-no-bill" }).onPress();
    });

    // Fill fields — leave currency at the default LAK (same as baseCurrency).
    act(() => {
      findProps(tree!, { testID: "expense-description-input" }).onChangeText(
        "Local food",
      );
    });
    act(() => {
      findProps(tree!, { testID: "expense-amount-input" }).onChangeText(
        "100000",
      );
    });

    await act(async () => {
      await flushPromises();
    });

    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    // No no-rate alert should have been shown.
    const noRateCalls = mockShowAlert.mock.calls.filter(
      ([title]) => title === addExpense.noRateTitle,
    );
    expect(noRateCalls).toHaveLength(0);
  });

  it("calls createExpense when currency is LAK (base) and liveRate is null", async () => {
    let tree: ReturnType<typeof create>;

    act(() => {
      tree = create(
        <AddExpenseSheet visible={true} trip={mockTrip} onClose={jest.fn()} />,
      );
    });

    act(() => {
      findProps(tree!, { testID: "mode-no-bill" }).onPress();
    });
    act(() => {
      findProps(tree!, { testID: "expense-description-input" }).onChangeText(
        "Local food",
      );
    });
    act(() => {
      findProps(tree!, { testID: "expense-amount-input" }).onChangeText(
        "100000",
      );
    });
    await act(async () => {
      await flushPromises();
    });
    await act(async () => {
      findProps(tree!, { testID: "add-expense-submit" }).onPress();
      await flushPromises();
    });

    // Currency is LAK — guard must not block and createExpense must be called.
    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
  });
});
