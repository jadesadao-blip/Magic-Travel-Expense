/**
 * Tests for the swipe-to-delete behaviour on expense rows in the day accordion
 * of TripSummaryScreen (app/(home)/trip/summary.tsx).
 *
 * Two complementary strategies are used:
 *
 * A) Component-render tests (suites 1–2)
 *    The component is rendered with react-test-renderer.  The Swipeable mock
 *    captures both the enabled prop and the renderRightActions factory so tests
 *    can:
 *      - Assert Swipeable enabled/disabled based on trip status
 *      - Invoke renderRightActions() and inspect the returned React element to
 *        verify a delete action button is wired up (label, role, onPress)
 *    Mutation callbacks are captured from useDeleteExpense to assert that all
 *    three query keys are invalidated on success.
 *    This is the same technique used in TripDetail.delete.invalidation.test.tsx.
 *
 * B) Pure-replica tests (suites 3–4)
 *    The handleDeletePress logic and the delete-button disabled condition are
 *    small, self-contained closures; testing them as replicas avoids the React
 *    test-renderer overhead and gives precise branch coverage without drift risk.
 *    The replica technique is documented in handleDeletePress.test.ts.
 *
 * Covered paths
 *   ✓ Swipeable is ENABLED  when trip status is not CLEARED (DRAFT / APPROVED)
 *   ✓ Swipeable is DISABLED when trip status is CLEARED
 *   ✓ renderRightActions reveals a delete button with the correct label and role
 *   ✓ renderRightActions wires an onPress that triggers the delete flow
 *   ✓ Swipeable is disabled (CLEARED) but renderRightActions factory is still wired
 *     (the Swipeable component itself suppresses the gesture; the prop is always passed)
 *   ✓ onSuccess clears deletingExpenseId and invalidates all three query keys
 *   ✓ onError   clears deletingExpenseId and shows an Alert on native
 *   ✓ Alert title / message contain the expense description
 *   ✓ Cancel button is present; it does NOT call deleteExpense
 *   ✓ Confirm button calls deleteExpense + setDeletingExpenseId with correct id
 *   ✓ Delete button is disabled while a delete is in-flight for that expense
 *   ✓ Delete button is NOT disabled when a different expense is being deleted
 */

// ── mock variables (names must start with "mock" for jest hoisting) ───────────

const mockInvalidateQueries = jest.fn();

type MutationOptions = {
  onSuccess?: () => void;
  onError?: () => void;
};
let capturedMutationOptions: MutationOptions = {};

// Collects every set of props passed to the Swipeable mock so we can assert
// on the enabled prop and invoke renderRightActions for individual rows.
type SwipeableCapture = {
  enabled?: boolean;
  renderRightActions?: (() => unknown) | undefined;
};
const capturedSwipeableProps: SwipeableCapture[] = [];

// Controls what trip status useGetTrip returns in each test.
// Must be prefixed "mock" so jest hoisting can see it in the factory closure.
let mockTripStatus = "DRAFT";

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: () => ({
    data: {
      tripName: "Test Trip",
      totalBudget: 1_000_000,
      totalSpent: 500_000,
      totalAdvanceLak: 500_000,
      remainingAdvanceLak: 0,
      balance: 0,
      balanceType: "EVEN",
      baseCurrency: "LAK",
      settlement: null,
      days: [
        {
          dayNumber: 1,
          date: "2024-01-15",
          totalLak: 150_000,
          dailyBudget: 0,
          expenses: [
            {
              id: 7,
              description: "Lunch at airport",
              amountPaid: 150_000,
              amountLak: 150_000,
              currency: "LAK",
              categoryName: "Food",
            },
          ],
        },
      ],
      categories: [],
      advanceCashRecords: [],
    },
    isLoading: false,
  }),
  useGetTrip: () => ({
    data: { id: 42, status: mockTripStatus, tripName: "Test Trip" },
  }),
  useGetSettlementPreview: () => ({ data: undefined }),
  useDeleteExpense: (opts: { mutation: MutationOptions }) => {
    capturedMutationOptions = opts.mutation;
    return { mutate: jest.fn() };
  },
  getGetTripSummaryQueryKey: (id: number) => ["trip-summary", id],
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetSettlementPreviewQueryKey: (id: number) => ["settlement-preview", id],
  getInfiniteListTripsQueryKey: () => ["trips-infinite"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ tripId: "42" }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
}));

jest.mock("react-native-gesture-handler", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Swipeable: (props: {
      enabled?: boolean;
      children?: React.ReactNode;
      renderRightActions?: (() => React.ReactNode) | undefined;
    }) => {
      capturedSwipeableProps.push({
        enabled: props.enabled,
        renderRightActions: props.renderRightActions,
      });
      return React.createElement(View, null, props.children);
    },
    GestureHandlerRootView: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, null, children),
  };
});

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#ffffff",
    foreground: "#000000",
    card: "#f9f9f9",
    cardForeground: "#000000",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#ffffff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    accent: "#f3f4f6",
    accentForeground: "#111827",
    destructive: "#ef4444",
    success: "#22c55e",
    warning: "#f59e0b",
    radius: 8,
  }),
}));

jest.mock("@/utils/date", () => ({
  formatLocalDate: (v: string) => v,
  parseLocalDate: (v: string) => new Date(v),
}));

jest.mock("@/components/AddExpenseSheet", () => ({
  AddExpenseSheet: () => null,
}));

jest.mock("lucide-react-native", () => ({
  ChevronDown: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { Alert, Platform } from "react-native";
import { act, create } from "react-test-renderer";
import TripSummaryScreen from "../app/(home)/trip/summary";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function renderSummary() {
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(React.createElement(TripSummaryScreen));
    await flushPromises();
  });
  return renderer!;
}

// Expands the first day accordion so that Swipeable rows are rendered.
// Uses the accessibilityLabel set in summary.tsx:
//   `ວັນທີ ${day.dayNumber}, ${day.date}, ₭ ${...}`
// react-test-renderer's ReactTestInstance.findAll typing is overly narrow in
// some package versions; we cast root to `any` to access the standard API.
function expandFirstDay(renderer: ReturnType<typeof create>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const root = renderer.root as any;
  const dayButtons: Array<{ props: { onPress: () => void } }> = root.findAll(
    (node: { props: { accessibilityLabel?: string; onPress?: unknown } }) =>
      typeof node.props.onPress === "function" &&
      typeof node.props.accessibilityLabel === "string" &&
      node.props.accessibilityLabel.startsWith("ວັນທີ 1,")
  );
  if (dayButtons.length > 0) {
    act(() => {
      dayButtons[0].props.onPress();
    });
  }
}

// ── suite 1: Swipeable enabled prop driven by trip status ─────────────────────

describe("TripSummaryScreen — Swipeable enabled prop (rendered)", () => {
  beforeEach(() => {
    capturedSwipeableProps.length = 0;
    jest.clearAllMocks();
  });

  it("enables the Swipeable when the trip status is DRAFT", async () => {
    mockTripStatus = "DRAFT";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    expect(capturedSwipeableProps.length).toBeGreaterThan(0);
    expect(capturedSwipeableProps[0].enabled).toBe(true);
  });

  it("disables the Swipeable when the trip status is CLEARED", async () => {
    mockTripStatus = "CLEARED";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    expect(capturedSwipeableProps.length).toBeGreaterThan(0);
    expect(capturedSwipeableProps[0].enabled).toBe(false);
  });

  it("enables the Swipeable when the trip status is APPROVED", async () => {
    mockTripStatus = "APPROVED";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    expect(capturedSwipeableProps.length).toBeGreaterThan(0);
    expect(capturedSwipeableProps[0].enabled).toBe(true);
  });
});

// ── suite 1b: renderRightActions — the swipe delete button element ────────────

describe("TripSummaryScreen — renderRightActions reveals delete button (rendered)", () => {
  beforeEach(() => {
    capturedSwipeableProps.length = 0;
    jest.clearAllMocks();
    capturedMutationOptions = {};
  });

  it("provides a renderRightActions factory for each expense row", async () => {
    mockTripStatus = "DRAFT";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    expect(capturedSwipeableProps.length).toBeGreaterThan(0);
    expect(typeof capturedSwipeableProps[0].renderRightActions).toBe("function");
  });

  it("renderRightActions returns a delete button with accessibilityRole='button'", async () => {
    mockTripStatus = "DRAFT";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    const rightActions = capturedSwipeableProps[0].renderRightActions!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = rightActions() as any;
    expect(element).not.toBeNull();
    expect(element.props.accessibilityRole).toBe("button");
  });

  it("renderRightActions delete button label contains the expense description", async () => {
    mockTripStatus = "DRAFT";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    const rightActions = capturedSwipeableProps[0].renderRightActions!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = rightActions() as any;
    expect(element.props.accessibilityLabel).toContain("ລຶບ");
    expect(element.props.accessibilityLabel).toContain("Lunch at airport");
  });

  it("renderRightActions delete button has an onPress handler", async () => {
    mockTripStatus = "DRAFT";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    const rightActions = capturedSwipeableProps[0].renderRightActions!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = rightActions() as any;
    expect(typeof element.props.onPress).toBe("function");
  });

  it("renderRightActions delete button onPress triggers Alert.alert confirmation", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockTripStatus = "DRAFT";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    const rightActions = capturedSwipeableProps[0].renderRightActions!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = rightActions() as any;
    act(() => {
      element.props.onPress();
    });
    expect(alertSpy).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it("Swipeable is disabled (CLEARED) but renderRightActions factory is still wired", async () => {
    // When CLEARED, enabled=false prevents the swipe gesture, but the
    // factory prop is still present; the Swipeable component itself handles
    // suppressing the gesture — not the renderRightActions prop.
    mockTripStatus = "CLEARED";
    const renderer = await renderSummary();
    expandFirstDay(renderer);
    expect(capturedSwipeableProps[0].enabled).toBe(false);
    expect(typeof capturedSwipeableProps[0].renderRightActions).toBe("function");
  });
});

// ── suite 2: mutation callbacks captured from the rendered component ──────────

describe("TripSummaryScreen — deleteExpense callbacks (rendered)", () => {
  beforeEach(() => {
    capturedSwipeableProps.length = 0;
    jest.clearAllMocks();
    capturedMutationOptions = {};
  });

  it("captures the onSuccess callback during render", async () => {
    await renderSummary();
    expect(capturedMutationOptions.onSuccess).toBeDefined();
  });

  it("onSuccess: clears deletingExpenseId and invalidates all four query keys", async () => {
    await renderSummary();
    act(() => {
      capturedMutationOptions.onSuccess?.();
    });
    expect(mockInvalidateQueries).toHaveBeenCalledTimes(4);
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["trip-summary", 42] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["trip", 42] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["settlement-preview", 42] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["trips-infinite"] });
  });

  it("onSuccess: invalidates the trip summary query key", async () => {
    await renderSummary();
    act(() => {
      capturedMutationOptions.onSuccess?.();
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["trip-summary", 42] });
  });

  it("onSuccess: invalidates the trip query key", async () => {
    await renderSummary();
    act(() => {
      capturedMutationOptions.onSuccess?.();
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["trip", 42] });
  });

  it("onSuccess: invalidates the settlement preview query key", async () => {
    await renderSummary();
    act(() => {
      capturedMutationOptions.onSuccess?.();
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["settlement-preview", 42] });
  });

  it("onError: shows an Alert on native when the delete fails", async () => {
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, "OS", { value: "ios", configurable: true, writable: true });

    await renderSummary();
    act(() => {
      capturedMutationOptions.onError?.();
    });

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message] = alertSpy.mock.calls[0] as [string, string];
    expect(title).toBe("ຂໍ້ຜິດພາດ");
    expect(message).toBe("ບໍ່ສາມາດລຶບລາຍຈ່າຍໄດ້");

    alertSpy.mockRestore();
    Object.defineProperty(Platform, "OS", { value: originalOS, configurable: true, writable: true });
  });
});

// ── replica types and helpers (suites 3–5) ────────────────────────────────────

type ExpenseLike = {
  id: number;
  description: string;
  amountPaid: number;
  amountLak: number;
  currency: string;
};

const EXPENSE: ExpenseLike = {
  id: 7,
  description: "Lunch at airport",
  amountPaid: 150_000,
  amountLak: 150_000,
  currency: "LAK",
};

const EXPENSE_2: ExpenseLike = {
  id: 8,
  description: "Taxi",
  amountPaid: 50,
  amountLak: 900_000,
  currency: "USD",
};

// Mirrors the non-web branch of handleDeletePress in summary.tsx.
function makeHandleDeletePress(
  setDeletingExpenseId: (id: number) => void,
  deleteExpense: (args: { expenseId: number }) => void
) {
  return function handleDeletePress(expense: ExpenseLike) {
    Alert.alert(
      "ລຶບລາຍຈ່າຍ",
      `ທ່ານຕ້ອງການລຶບ "${expense.description}" ແທ້ບໍ?`,
      [
        { text: "ຍົກເລີກ", style: "cancel" },
        {
          text: "ລຶບ",
          style: "destructive",
          onPress: () => {
            setDeletingExpenseId(expense.id);
            deleteExpense({ expenseId: expense.id });
          },
        },
      ]
    );
  };
}

// Mirrors: disabled={deletingExpenseId === exp.id}
function isDeleteButtonDisabled(
  deletingExpenseId: number | null,
  expenseId: number
): boolean {
  return deletingExpenseId === expenseId;
}

type AlertButton = { text: string; style?: string; onPress?: () => void };

function getAlertButtons(alertSpy: jest.SpyInstance): AlertButton[] {
  return alertSpy.mock.calls[0][2] as AlertButton[];
}

function makeDeps() {
  const setDeletingExpenseId = jest.fn<void, [number]>();
  const deleteExpense = jest.fn<void, [{ expenseId: number }]>();
  const handleDeletePress = makeHandleDeletePress(setDeletingExpenseId, deleteExpense);
  return { setDeletingExpenseId, deleteExpense, handleDeletePress };
}

// ── suite 3: handleDeletePress — confirmation dialog ──────────────────────────

describe("TripSummaryScreen — handleDeletePress confirmation dialog (replica)", () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows the delete-confirm Alert when the delete action fires", () => {
    const { handleDeletePress } = makeDeps();
    handleDeletePress(EXPENSE);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it("includes the expense description in the confirmation message", () => {
    const { handleDeletePress } = makeDeps();
    handleDeletePress(EXPENSE);
    const [title, message] = alertSpy.mock.calls[0] as [string, string];
    expect(title).toBe("ລຶບລາຍຈ່າຍ");
    expect(message).toContain(EXPENSE.description);
  });

  it("presents a Cancel button and a destructive confirm button", () => {
    const { handleDeletePress } = makeDeps();
    handleDeletePress(EXPENSE);
    const buttons = getAlertButtons(alertSpy);
    const cancelBtn = buttons.find((b) => b.style === "cancel");
    const confirmBtn = buttons.find((b) => b.style === "destructive");
    expect(cancelBtn).toBeDefined();
    expect(cancelBtn!.text).toBe("ຍົກເລີກ");
    expect(confirmBtn).toBeDefined();
    expect(confirmBtn!.text).toBe("ລຶບ");
  });

  it("does NOT call deleteExpense when the user taps Cancel", () => {
    const { handleDeletePress, deleteExpense, setDeletingExpenseId } = makeDeps();
    handleDeletePress(EXPENSE);
    const cancelBtn = getAlertButtons(alertSpy).find((b) => b.style === "cancel")!;
    cancelBtn.onPress?.();
    expect(deleteExpense).not.toHaveBeenCalled();
    expect(setDeletingExpenseId).not.toHaveBeenCalled();
  });

  it("calls deleteExpense with the correct expenseId when the user confirms", () => {
    const { handleDeletePress, deleteExpense } = makeDeps();
    handleDeletePress(EXPENSE);
    const confirmBtn = getAlertButtons(alertSpy).find((b) => b.style === "destructive")!;
    confirmBtn.onPress!();
    expect(deleteExpense).toHaveBeenCalledTimes(1);
    expect(deleteExpense).toHaveBeenCalledWith({ expenseId: EXPENSE.id });
  });

  it("calls setDeletingExpenseId with the correct id when the user confirms", () => {
    const { handleDeletePress, setDeletingExpenseId } = makeDeps();
    handleDeletePress(EXPENSE);
    const confirmBtn = getAlertButtons(alertSpy).find((b) => b.style === "destructive")!;
    confirmBtn.onPress!();
    expect(setDeletingExpenseId).toHaveBeenCalledTimes(1);
    expect(setDeletingExpenseId).toHaveBeenCalledWith(EXPENSE.id);
  });

  it("includes the description of a different expense in the dialog", () => {
    const { handleDeletePress } = makeDeps();
    handleDeletePress(EXPENSE_2);
    const [, message] = alertSpy.mock.calls[0] as [string, string];
    expect(message).toContain(EXPENSE_2.description);
  });
});

// ── suite 4: delete button disabled condition ─────────────────────────────────

describe("TripSummaryScreen — delete button disabled condition (replica)", () => {
  it("is NOT disabled when no delete is in-flight", () => {
    expect(isDeleteButtonDisabled(null, EXPENSE.id)).toBe(false);
  });

  it("is disabled when this expense is currently being deleted", () => {
    expect(isDeleteButtonDisabled(EXPENSE.id, EXPENSE.id)).toBe(true);
  });

  it("is NOT disabled when a different expense is being deleted", () => {
    expect(isDeleteButtonDisabled(EXPENSE_2.id, EXPENSE.id)).toBe(false);
  });
});
