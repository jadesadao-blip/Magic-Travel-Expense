/**
 * Unit tests for the handleLongPressMenu logic in TripDetailScreen.
 *
 * handleLongPressMenu is a closure defined inside the component; it takes an
 * Expense and routes to either ActionSheetIOS (iOS) or Alert.alert (all other
 * platforms) with three options: Cancel / Edit / Delete.
 *
 * These tests replicate the exact function body so they exercise every branch
 * without needing a full React render (which is impractical while
 * @testing-library/react-native does not yet support React 19's test renderer).
 *
 * Covered paths
 *   iOS branch
 *     ✓ ActionSheetIOS fires on long-press; Alert does NOT
 *     ✓ Expense description is passed as the sheet title
 *     ✓ Edit option (buttonIndex 1) calls setEditingExpense with the expense
 *     ✓ Cancel option (buttonIndex 0) does nothing
 *     ✓ Delete option (buttonIndex 2) shows the delete-confirmation Alert
 *   Android / web branch
 *     ✓ Alert.alert fires on long-press; ActionSheetIOS does NOT
 *     ✓ Expense description is used as the Alert title
 *     ✓ Edit button onPress calls setEditingExpense with the expense
 *     ✓ Delete button onPress shows the delete-confirmation Alert
 */

import { ActionSheetIOS, Alert, Platform } from "react-native";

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

// ─── replica of handleLongPressMenu ──────────────────────────────────────────
//
// This is a faithful copy of the function from
// app/(home)/trip/[id].tsx so the tests exercise the same logic without
// requiring a React render.  When the source function changes, update this
// replica to match.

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

function makeHandleLongPressMenu(
  setEditingExpense: (e: ExpenseLike) => void,
  handleDeletePress: (e: ExpenseLike) => void
) {
  return function handleLongPressMenu(expense: ExpenseLike) {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: expense.description,
          options: ["ຍົກເລີກ", "ແກ້ໄຂ", "ລຶບ"],
          cancelButtonIndex: 0,
          destructiveButtonIndex: 2,
        },
        (buttonIndex) => {
          if (buttonIndex === 1) {
            setEditingExpense(expense);
          } else if (buttonIndex === 2) {
            handleDeletePress(expense);
          }
        }
      );
    } else {
      Alert.alert(expense.description, undefined, [
        { text: "ຍົກເລີກ", style: "cancel" },
        { text: "ແກ້ໄຂ", onPress: () => setEditingExpense(expense) },
        {
          text: "ລຶບ",
          style: "destructive",
          onPress: () => handleDeletePress(expense),
        },
      ]);
    }
  };
}

// ─── shared helpers ───────────────────────────────────────────────────────────

function setPlatform(os: "ios" | "android" | "web") {
  Object.defineProperty(Platform, "OS", {
    value: os,
    configurable: true,
    writable: true,
  });
}

function makeDeps() {
  const setEditingExpense = jest.fn<void, [ExpenseLike]>();
  const setDeletingExpenseId = jest.fn<void, [number]>();
  const deleteExpense = jest.fn<void, [{ expenseId: number }]>();
  const handleDeletePress = makeHandleDeletePress(
    setDeletingExpenseId,
    deleteExpense
  );
  const handleLongPressMenu = makeHandleLongPressMenu(
    setEditingExpense,
    handleDeletePress
  );
  return { setEditingExpense, setDeletingExpenseId, deleteExpense, handleLongPressMenu };
}

// ─── tests — iOS (ActionSheetIOS) ─────────────────────────────────────────────

describe("handleLongPressMenu — iOS (ActionSheetIOS)", () => {
  let originalOS: typeof Platform.OS;
  let alertSpy: jest.SpyInstance;
  let actionSheetSpy: jest.SpyInstance;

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
    actionSheetSpy = jest
      .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fires ActionSheetIOS — not Alert — when an expense is long-pressed", () => {
    const { handleLongPressMenu } = makeDeps();
    handleLongPressMenu(EXPENSE);

    expect(actionSheetSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it("passes the expense description as the action-sheet title", () => {
    const { handleLongPressMenu } = makeDeps();
    handleLongPressMenu(EXPENSE);

    expect(actionSheetSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: EXPENSE.description }),
      expect.any(Function)
    );
  });

  it("Cancel option (buttonIndex 0) does not call setEditingExpense or delete", () => {
    const { handleLongPressMenu, setEditingExpense, setDeletingExpenseId } =
      makeDeps();
    handleLongPressMenu(EXPENSE);

    const callback = actionSheetSpy.mock.calls[0][1] as (i: number) => void;
    callback(0); // Cancel

    expect(setEditingExpense).not.toHaveBeenCalled();
    expect(setDeletingExpenseId).not.toHaveBeenCalled();
  });

  it("Edit option (buttonIndex 1) calls setEditingExpense with the correct expense", () => {
    const { handleLongPressMenu, setEditingExpense } = makeDeps();
    handleLongPressMenu(EXPENSE);

    const callback = actionSheetSpy.mock.calls[0][1] as (i: number) => void;
    callback(1); // Edit

    expect(setEditingExpense).toHaveBeenCalledTimes(1);
    expect(setEditingExpense).toHaveBeenCalledWith(EXPENSE);
  });

  it("Delete option (buttonIndex 2) shows the delete-confirmation Alert", () => {
    const { handleLongPressMenu } = makeDeps();
    handleLongPressMenu(EXPENSE);

    const callback = actionSheetSpy.mock.calls[0][1] as (i: number) => void;
    callback(2); // Delete

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(
      "ລຶບລາຍຈ່າຍ",
      expect.stringContaining(EXPENSE.description),
      expect.arrayContaining([
        expect.objectContaining({ style: "destructive" }),
      ])
    );
  });
});

// ─── tests — Android / web (Alert) ───────────────────────────────────────────

describe("handleLongPressMenu — Android / web (Alert)", () => {
  let originalOS: typeof Platform.OS;
  let alertSpy: jest.SpyInstance;
  let actionSheetSpy: jest.SpyInstance;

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
    actionSheetSpy = jest
      .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fires Alert — not ActionSheetIOS — when an expense is long-pressed", () => {
    const { handleLongPressMenu } = makeDeps();
    handleLongPressMenu(EXPENSE);

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(actionSheetSpy).not.toHaveBeenCalled();
  });

  it("uses the expense description as the Alert title", () => {
    const { handleLongPressMenu } = makeDeps();
    handleLongPressMenu(EXPENSE);

    expect(alertSpy).toHaveBeenCalledWith(
      EXPENSE.description,
      undefined,
      expect.any(Array)
    );
  });

  it("Edit button onPress calls setEditingExpense with the correct expense", () => {
    const { handleLongPressMenu, setEditingExpense } = makeDeps();
    handleLongPressMenu(EXPENSE);

    const buttons = alertSpy.mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    const editButton = buttons.find((b) => b.text === "ແກ້ໄຂ");

    expect(editButton).toBeDefined();
    editButton!.onPress!();

    expect(setEditingExpense).toHaveBeenCalledTimes(1);
    expect(setEditingExpense).toHaveBeenCalledWith(EXPENSE);
  });

  it("Delete button onPress shows the delete-confirmation Alert", () => {
    const { handleLongPressMenu } = makeDeps();
    handleLongPressMenu(EXPENSE);

    const buttons = alertSpy.mock.calls[0][2] as Array<{
      text: string;
      style?: string;
      onPress?: () => void;
    }>;
    const deleteButton = buttons.find((b) => b.style === "destructive");

    expect(deleteButton).toBeDefined();
    deleteButton!.onPress!();

    // The second Alert call should be the delete-confirmation dialog
    expect(alertSpy).toHaveBeenCalledTimes(2);
    expect(alertSpy).toHaveBeenLastCalledWith(
      "ລຶບລາຍຈ່າຍ",
      expect.stringContaining(EXPENSE.description),
      expect.arrayContaining([
        expect.objectContaining({ style: "destructive" }),
      ])
    );
  });
});
