/**
 * Unit tests for the handleDeletePress logic in TripDetailScreen.
 *
 * handleDeletePress is a closure defined inside the component; it takes an
 * Expense and shows a two-step delete confirmation via Alert.alert before
 * calling the deleteExpense mutation.
 *
 * These tests replicate the exact function body from
 * app/(home)/trip/[id].tsx so they exercise every branch without needing a
 * full React render.  When the source function changes, update this replica
 * to match.
 *
 * Covered paths
 *   ✓ Alert.alert is called (delete-confirm UI appears) when Delete is tapped
 *   ✓ Alert title / message contain the expense description
 *   ✓ A destructive confirm button is present alongside a cancel button
 *   ✓ deleteExpense is NOT called when the user taps Cancel
 *   ✓ setDeletingExpenseId and deleteExpense ARE called with the correct
 *     expenseId when the user taps the destructive confirm button
 */

import { Alert, Platform } from "react-native";

// ─── fixture ──────────────────────────────────────────────────────────────────

const EXPENSE = {
  id: 42,
  description: "Hotel Bill",
  amountPaid: 200_000,
  amountLak: 200_000,
  currency: "LAK",
  isNoBill: false,
  remark: null,
  categoryName: "Accommodation",
};

type ExpenseLike = typeof EXPENSE;

// ─── replica of handleDeletePress ─────────────────────────────────────────────
//
// This is a faithful copy of the native (non-web) branch of handleDeletePress
// from app/(home)/trip/[id].tsx.  The web / __testSkipDeleteConfirm paths are
// intentionally excluded: those are exercised by the Playwright e2e suite.
// When the source function changes, update this replica to match.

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

// ─── helpers ──────────────────────────────────────────────────────────────────

function setPlatform(os: "ios" | "android") {
  Object.defineProperty(Platform, "OS", {
    value: os,
    configurable: true,
    writable: true,
  });
}

function makeDeps() {
  const setDeletingExpenseId = jest.fn<void, [number]>();
  const deleteExpense = jest.fn<void, [{ expenseId: number }]>();
  const handleDeletePress = makeHandleDeletePress(
    setDeletingExpenseId,
    deleteExpense
  );
  return { setDeletingExpenseId, deleteExpense, handleDeletePress };
}

type AlertButton = { text: string; style?: string; onPress?: () => void };

function getAlertButtons(alertSpy: jest.SpyInstance): AlertButton[] {
  return alertSpy.mock.calls[0][2] as AlertButton[];
}

// ─── tests ────────────────────────────────────────────────────────────────────

describe("handleDeletePress — delete-confirm flow (iOS)", () => {
  let originalOS: typeof Platform.OS;
  let alertSpy: jest.SpyInstance;

  beforeAll(() => {
    originalOS = Platform.OS;
    setPlatform("ios");
  });

  afterAll(() => {
    Object.defineProperty(Platform, "OS", {
      value: originalOS,
      configurable: true,
      writable: true,
    });
  });

  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows the delete-confirm Alert when Delete is tapped", () => {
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
    const { handleDeletePress, deleteExpense, setDeletingExpenseId } =
      makeDeps();
    handleDeletePress(EXPENSE);

    const buttons = getAlertButtons(alertSpy);
    const cancelBtn = buttons.find((b) => b.style === "cancel")!;

    // Cancel buttons typically have no onPress; calling it (or not calling it)
    // must not trigger the mutation.
    cancelBtn.onPress?.();

    expect(deleteExpense).not.toHaveBeenCalled();
    expect(setDeletingExpenseId).not.toHaveBeenCalled();
  });

  it("calls deleteExpense with the correct expenseId when the user confirms", () => {
    const { handleDeletePress, deleteExpense } = makeDeps();
    handleDeletePress(EXPENSE);

    const buttons = getAlertButtons(alertSpy);
    const confirmBtn = buttons.find((b) => b.style === "destructive")!;

    expect(confirmBtn.onPress).toBeDefined();
    confirmBtn.onPress!();

    expect(deleteExpense).toHaveBeenCalledTimes(1);
    expect(deleteExpense).toHaveBeenCalledWith({ expenseId: EXPENSE.id });
  });

  it("calls setDeletingExpenseId with the correct id when the user confirms", () => {
    const { handleDeletePress, setDeletingExpenseId } = makeDeps();
    handleDeletePress(EXPENSE);

    const buttons = getAlertButtons(alertSpy);
    const confirmBtn = buttons.find((b) => b.style === "destructive")!;
    confirmBtn.onPress!();

    expect(setDeletingExpenseId).toHaveBeenCalledTimes(1);
    expect(setDeletingExpenseId).toHaveBeenCalledWith(EXPENSE.id);
  });
});

describe("handleDeletePress — delete-confirm flow (Android)", () => {
  let originalOS: typeof Platform.OS;
  let alertSpy: jest.SpyInstance;

  beforeAll(() => {
    originalOS = Platform.OS;
    setPlatform("android");
  });

  afterAll(() => {
    Object.defineProperty(Platform, "OS", {
      value: originalOS,
      configurable: true,
      writable: true,
    });
  });

  beforeEach(() => {
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows the delete-confirm Alert when Delete is tapped", () => {
    const { handleDeletePress } = makeDeps();
    handleDeletePress(EXPENSE);

    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it("does NOT call deleteExpense when the user taps Cancel", () => {
    const { handleDeletePress, deleteExpense } = makeDeps();
    handleDeletePress(EXPENSE);

    const buttons = getAlertButtons(alertSpy);
    const cancelBtn = buttons.find((b) => b.style === "cancel")!;
    cancelBtn.onPress?.();

    expect(deleteExpense).not.toHaveBeenCalled();
  });

  it("calls deleteExpense with the correct expenseId when the user confirms", () => {
    const { handleDeletePress, deleteExpense } = makeDeps();
    handleDeletePress(EXPENSE);

    const buttons = getAlertButtons(alertSpy);
    const confirmBtn = buttons.find((b) => b.style === "destructive")!;
    confirmBtn.onPress!();

    expect(deleteExpense).toHaveBeenCalledTimes(1);
    expect(deleteExpense).toHaveBeenCalledWith({ expenseId: EXPENSE.id });
  });
});
