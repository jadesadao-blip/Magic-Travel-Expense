/**
 * Tests for the external trip detail screen (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The detail screen is the heart of the external flow: it shows the
 * planned/actual/remaining summary and lets the user add, edit and delete
 * activities, delete expenses, and open the add-expense sheet. None of this
 * was covered, so a regression could silently break activity/expense CRUD.
 *
 * Strategy
 * --------
 * The mutation hooks expose `mutateAsync` spies we assert against.
 * `showConfirm` is mocked to immediately invoke its confirm callback so the
 * destructive paths run.  The ExternalExpenseSheet is stubbed so we can assert
 * the props the detail screen passes it (visible / which expense).
 *
 * Covered
 *   ✓ renders planned / actual / remaining summary numbers
 *   ✓ adding an activity calls createActivity with the trip id + payload
 *   ✓ editing an activity calls updateActivity with the new name/amount
 *   ✓ deleting an activity calls deleteActivity (after confirm)
 *   ✓ deleting an expense calls deleteExpense (after confirm)
 *   ✓ the FAB opens the expense sheet for a NEW expense (expense=null)
 *   ✓ tapping edit on an expense opens the sheet with that expense
 *   ✓ shows a loading indicator while the trip query is fetching
 *   ✓ shows a visible error state (not a blank screen) when the trip query fails
 *   ✓ an add-activity failure alerts and keeps the typed input (no wrong state)
 *   ✓ an edit-activity failure alerts and stays in edit mode (no wrong state)
 *   ✓ a delete-activity failure surfaces an alert
 *   ✓ a delete-expense failure surfaces an alert
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateActivity = jest.fn().mockResolvedValue({});
const mockUpdateActivity = jest.fn().mockResolvedValue({});
const mockDeleteActivity = jest.fn().mockResolvedValue({});
const mockDeleteExpense = jest.fn().mockResolvedValue({});
const mockRefetchTrip = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockExpenseSheetProps: Array<Record<string, unknown>> = [];

// Controls the trip query result so loading / error states can be exercised.
let mockTripIsLoading = false;
let mockTripIsError = false;

// ── module mocks (must precede any component import) ──────────────────────────

const mockTripData = {
  trip: {
    id: 7,
    tripName: "Phuket Retreat",
    destination: "Phuket",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    baseCurrency: "LAK",
    exchangeRates: [{ currency: "THB", rate: 600 }],
  },
  activities: [
    { id: 101, tripId: 7, name: "Hotel", plannedAmount: 3_000_000, actualLak: 2_500_000 },
    { id: 102, tripId: 7, name: "Meals", plannedAmount: null, actualLak: 800_000 },
  ],
  expenses: [
    {
      id: 201,
      tripId: 7,
      activityId: 101,
      activityName: "Hotel",
      category: "Lodging",
      expenseDate: "2026-04-02",
      amountPaid: 5000,
      currency: "THB",
      exchangeRate: 600,
      amountLak: 3_000_000,
      remark: null,
      attachments: [],
    },
  ],
  summary: {
    plannedTotal: 3_000_000,
    actualTotal: 3_300_000,
    byActivity: [],
    byCategory: [],
    currencyTotals: [],
  },
};

jest.mock("@workspace/api-client-react", () => ({
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
  useGetExternalTrip: () => ({
    data: mockTripIsLoading || mockTripIsError ? undefined : mockTripData,
    isLoading: mockTripIsLoading,
    isError: mockTripIsError,
    refetch: mockRefetchTrip,
  }),
  useCreateExternalActivity: () => ({ mutateAsync: mockCreateActivity, isPending: false }),
  useUpdateExternalActivity: () => ({ mutateAsync: mockUpdateActivity }),
  useDeleteExternalActivity: () => ({ mutateAsync: mockDeleteActivity }),
  useDeleteExternalExpense: () => ({ mutateAsync: mockDeleteExpense }),
  useUpdateExternalTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useRemapExternalCurrency: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "7" }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// showConfirm immediately runs the confirm callback so destructive paths fire.
jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
  showConfirm: (
    _title: string,
    _message: string | undefined,
    onConfirm: () => void,
  ) => onConfirm(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: (props: Record<string, unknown>) => {
    mockExpenseSheetProps.push(props);
    return null;
  },
}));

jest.mock("@/utils/date", () => ({
  parseLocalDate: (v: string) => new Date(`${v}T00:00:00`),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    card: "#fff",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    mutedForeground: "#9ca3af",
    destructive: "#ef4444",
    input: "#f9fafb",
    radius: 8,
    radiusCard: 12,
    radiusInput: 6,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { ActivityIndicator, Text } from "react-native";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function renderDetail(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripDetail />);
  });
  return tree;
}

function press(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  act(() => onPress());
}

async function pressAsync(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  await act(async () => {
    onPress();
    await flushPromises();
  });
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID }).props
    .onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

function textOf(tree: ReactTestRenderer, testID: string): string {
  return tree.root
    .findByProps({ testID })
    .findAllByType(Text)
    .map((n) => n.props.children as unknown)
    .concat([tree.root.findByProps({ testID }).props.children as unknown])
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join(" ");
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExpenseSheetProps.length = 0;
    mockTripIsLoading = false;
    mockTripIsError = false;
    mockCreateActivity.mockResolvedValue({});
    mockUpdateActivity.mockResolvedValue({});
    mockDeleteActivity.mockResolvedValue({});
    mockDeleteExpense.mockResolvedValue({});
  });

  it("renders planned, actual and remaining summary numbers", () => {
    const tree = renderDetail();

    expect(textOf(tree, "external-planned-total")).toContain("₭3,000,000");
    expect(textOf(tree, "external-actual-total")).toContain("₭3,300,000");
    // remaining = planned - actual = -300,000 (over budget)
    expect(textOf(tree, "external-remaining-total")).toContain("₭-300,000");
  });

  it("adds an activity with the trip id and entered name/amount", async () => {
    const tree = renderDetail();

    typeText(tree, "external-new-activity-name", "Transport");
    typeText(tree, "external-new-activity-amount", "450000");

    await pressAsync(tree, "external-add-activity");

    expect(mockCreateActivity).toHaveBeenCalledWith({
      tripId: 7,
      data: { name: "Transport", plannedAmount: 450000 },
    });
    expect(mockInvalidateQueries).toHaveBeenCalled();
  });

  it("edits an activity and saves the new name + amount", async () => {
    const tree = renderDetail();

    // Enter edit mode for the "Hotel" activity (id 101).
    press(tree, "external-edit-activity-101");

    typeText(tree, "external-edit-activity-name-101", "Hotel + Resort");
    typeText(tree, "external-edit-activity-amount-101", "3500000");

    await pressAsync(tree, "external-save-activity-101");

    expect(mockUpdateActivity).toHaveBeenCalledWith({
      activityId: 101,
      data: { name: "Hotel + Resort", plannedAmount: 3500000, dayNumber: null },
    });
  });

  it("deletes an activity after confirmation", async () => {
    const tree = renderDetail();

    await pressAsync(tree, "external-delete-activity-102");

    expect(mockDeleteActivity).toHaveBeenCalledWith({ activityId: 102 });
  });

  it("deletes an expense after confirmation", async () => {
    const tree = renderDetail();

    await pressAsync(tree, "external-delete-expense-201");

    expect(mockDeleteExpense).toHaveBeenCalledWith({ expenseId: 201 });
  });

  it("opens the expense sheet for a NEW expense via the FAB", () => {
    const tree = renderDetail();

    press(tree, "external-add-expense");

    const last = mockExpenseSheetProps[mockExpenseSheetProps.length - 1];
    expect(last.visible).toBe(true);
    expect(last.expense).toBeNull();
    expect(last.tripId).toBe(7);
  });

  it("opens the expense sheet for an EXISTING expense when edit is tapped", () => {
    const tree = renderDetail();

    press(tree, "external-edit-expense-201");

    const last = mockExpenseSheetProps[mockExpenseSheetProps.length - 1];
    expect(last.visible).toBe(true);
    expect((last.expense as { id: number }).id).toBe(201);
  });

  // ── loading / error states ──────────────────────────────────────────────────

  it("shows a loading indicator while the trip query is fetching", () => {
    mockTripIsLoading = true;
    const tree = renderDetail();

    // ActivityIndicator is rendered and the summary is NOT (no blank crash).
    expect(tree.root.findByType(ActivityIndicator)).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: "external-planned-total" })).toHaveLength(0);
  });

  it("shows a visible error state (not a blank screen) when the trip query fails", () => {
    mockTripIsError = true;
    const tree = renderDetail();

    // A human-readable "not found / error" message is shown instead of the summary.
    const text = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");
    expect(text).toContain("ບໍ່ພົບການເດີນທາງ");
    expect(tree.root.findAllByProps({ testID: "external-planned-total" })).toHaveLength(0);
  });

  it("offers a retry that refetches the trip when the query fails", async () => {
    mockTripIsError = true;
    const tree = renderDetail();

    // The retry affordance is present in the error state…
    expect(tree.root.findByProps({ testID: "external-detail-retry" })).toBeTruthy();
    // …and tapping it refetches the trip query instead of dead-ending.
    await pressAsync(tree, "external-detail-retry");
    expect(mockRefetchTrip).toHaveBeenCalled();
  });

  // ── mutation failures must alert and not leave a wrong UI state ───────────────

  it("alerts and keeps the typed input when adding an activity fails", async () => {
    mockCreateActivity.mockRejectedValueOnce(new Error("network"));
    const tree = renderDetail();

    typeText(tree, "external-new-activity-name", "Transport");
    await pressAsync(tree, "external-add-activity");

    // The failure surfaces an alert…
    expect(mockShowAlert).toHaveBeenCalled();
    // …and the caches are NOT optimistically invalidated…
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
    // …and the typed name is preserved (input not wrongly cleared) so the user can retry.
    expect(
      tree.root.findByProps({ testID: "external-new-activity-name" }).props.value,
    ).toBe("Transport");
  });

  it("alerts and stays in edit mode when saving an activity edit fails", async () => {
    mockUpdateActivity.mockRejectedValueOnce(new Error("network"));
    const tree = renderDetail();

    press(tree, "external-edit-activity-101");
    typeText(tree, "external-edit-activity-name-101", "Hotel + Resort");
    await pressAsync(tree, "external-save-activity-101");

    expect(mockShowAlert).toHaveBeenCalled();
    // The row is still in edit mode (save button present), not collapsed into a wrong state.
    expect(tree.root.findByProps({ testID: "external-save-activity-101" })).toBeTruthy();
  });

  it("alerts when deleting an activity fails", async () => {
    mockDeleteActivity.mockRejectedValueOnce(new Error("network"));
    const tree = renderDetail();

    await pressAsync(tree, "external-delete-activity-102");

    expect(mockDeleteActivity).toHaveBeenCalledWith({ activityId: 102 });
    expect(mockShowAlert).toHaveBeenCalled();
  });

  it("alerts when deleting an expense fails", async () => {
    mockDeleteExpense.mockRejectedValueOnce(new Error("network"));
    const tree = renderDetail();

    await pressAsync(tree, "external-delete-expense-201");

    expect(mockDeleteExpense).toHaveBeenCalledWith({ expenseId: 201 });
    expect(mockShowAlert).toHaveBeenCalled();
  });

  it("reflects an edited expense in the planned/actual/remaining summary", () => {
    // Simulate the trip cache after an expense edit lowered the actual total
    // (e.g. the 3,000,000-kip lodging expense was reduced to 2,000,000). The
    // server returns the recomputed summary; the screen must surface it so the
    // remaining figure flips from over-budget to in-budget.
    mockTripData.summary.actualTotal = 2_300_000;
    mockTripData.expenses[0].amountPaid = 3000;
    mockTripData.expenses[0].amountLak = 2_000_000;

    const tree = renderDetail();

    expect(textOf(tree, "external-planned-total")).toContain("₭3,000,000");
    expect(textOf(tree, "external-actual-total")).toContain("₭2,300,000");
    // remaining = planned - actual = +700,000 (now within budget)
    expect(textOf(tree, "external-remaining-total")).toContain("₭700,000");
  });
});

describe("ExternalTripDetail — day-split activities", () => {
  // Save and restore the parts of mockTripData we mutate in this suite.
  const originalActivities = mockTripData.activities;
  const originalExpenses = mockTripData.expenses;
  const originalSummary = { ...mockTripData.summary };

  beforeEach(() => {
    jest.clearAllMocks();
    mockExpenseSheetProps.length = 0;
    mockTripIsLoading = false;
    mockTripIsError = false;
    mockCreateActivity.mockResolvedValue({});
    mockUpdateActivity.mockResolvedValue({});
    mockDeleteActivity.mockResolvedValue({});
    mockDeleteExpense.mockResolvedValue({});
  });

  afterEach(() => {
    // Restore any mutations this suite made so other suites are not affected.
    mockTripData.activities = originalActivities;
    mockTripData.expenses = originalExpenses;
    mockTripData.summary.plannedTotal = originalSummary.plannedTotal;
    mockTripData.summary.actualTotal = originalSummary.actualTotal;
  });

  it("renders day-split section headers when activities carry a dayNumber", () => {
    mockTripData.activities = [
      { id: 301, tripId: 7, name: "Hotel", plannedAmount: 3_000_000, actualLak: 1_500_000, dayNumber: 1 },
      { id: 302, tripId: 7, name: "Boat Tour", plannedAmount: 600_000, actualLak: 300_000, dayNumber: 2 },
    ] as unknown as typeof mockTripData.activities;
    mockTripData.expenses = [];

    const tree = renderDetail();

    const texts = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");

    // daySection(1, ...) = "ມື້ທີ 1 — ..."  daySection(2, ...) = "ມື້ທີ 2 — ..."
    expect(texts).toContain("ມື້ທີ 1");
    expect(texts).toContain("ມື້ທີ 2");
  });

  it("renders the activity name under its correct day-number section", () => {
    mockTripData.activities = [
      { id: 301, tripId: 7, name: "Day1Hotel", plannedAmount: 3_000_000, actualLak: 1_500_000, dayNumber: 1 },
      { id: 302, tripId: 7, name: "Day2Tour", plannedAmount: 600_000, actualLak: 300_000, dayNumber: 2 },
    ] as unknown as typeof mockTripData.activities;
    mockTripData.expenses = [];

    const tree = renderDetail();

    // Activity rows for both IDs must appear in the tree.
    expect(tree.root.findAllByProps({ testID: "external-activity-301" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "external-activity-302" }).length).toBeGreaterThan(0);

    // Verify the activity names appear in the rendered text.
    const texts = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");
    expect(texts).toContain("Day1Hotel");
    expect(texts).toContain("Day2Tour");
  });

  it("activities without dayNumber render in the general (non-day-split) flat list", () => {
    // No dayNumber on any activity → hasDaySplit=false → flat list rendered.
    mockTripData.activities = [
      { id: 101, tripId: 7, name: "Hotel", plannedAmount: 3_000_000, actualLak: 2_500_000 },
      { id: 102, tripId: 7, name: "Meals", plannedAmount: null, actualLak: 800_000 },
    ] as unknown as typeof mockTripData.activities;
    mockTripData.expenses = [];

    const tree = renderDetail();

    // Both activity rows must exist.
    expect(tree.root.findAllByProps({ testID: "external-activity-101" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "external-activity-102" }).length).toBeGreaterThan(0);

    // No day-section headers expected.
    const texts = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");
    expect(texts).not.toMatch(/ມື້ທີ 1 —/);
  });

  it("expenses are grouped by day when they fall within the trip date range", () => {
    mockTripData.activities = [
      { id: 501, tripId: 7, name: "Hotel", plannedAmount: 5_000_000, actualLak: 2_500_000, dayNumber: 1 },
    ] as unknown as typeof mockTripData.activities;
    mockTripData.expenses = [
      {
        id: 601,
        tripId: 7,
        activityId: 501,
        activityName: "Hotel",
        category: "Lodging",
        expenseDate: "2026-04-01",
        amountPaid: 2_000_000,
        currency: "LAK",
        exchangeRate: 1,
        amountLak: 2_000_000,
        remark: null,
        attachments: [],
      },
      {
        id: 602,
        tripId: 7,
        activityId: 501,
        activityName: "Hotel",
        category: "Food",
        expenseDate: "2026-04-02",
        amountPaid: 500_000,
        currency: "LAK",
        exchangeRate: 1,
        amountLak: 500_000,
        remark: null,
        attachments: [],
      },
    ] as unknown as typeof mockTripData.expenses;
    mockTripData.summary = { plannedTotal: 5_000_000, actualTotal: 2_500_000, byActivity: [], byCategory: [], currencyTotals: [] };

    const tree = renderDetail();

    // Both expense rows must be present.
    expect(tree.root.findAllByProps({ testID: "external-expense-601" }).length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "external-expense-602" }).length).toBeGreaterThan(0);

    const texts = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");

    // Day-group headers: "ມື້ທີ 1 · ..." and "ມື້ທີ 2 · ..."
    expect(texts).toContain("ມື້ທີ 1");
    expect(texts).toContain("ມື້ທີ 2");

    // Subtotals: "ລວມ: ₭2,000,000" and "ລວມ: ₭500,000"
    expect(texts).toContain("ລວມ: ₭2,000,000");
    expect(texts).toContain("ລວມ: ₭500,000");
  });

  it("expense outside the trip date range lands in the Other group", () => {
    mockTripData.activities = [] as unknown as typeof mockTripData.activities;
    mockTripData.expenses = [
      {
        id: 603,
        tripId: 7,
        activityId: null,
        activityName: null,
        category: "Pre-trip Taxi",
        expenseDate: "2026-03-28",
        amountPaid: 300_000,
        currency: "LAK",
        exchangeRate: 1,
        amountLak: 300_000,
        remark: null,
        attachments: [],
      },
    ] as unknown as typeof mockTripData.expenses;
    mockTripData.summary = { plannedTotal: 0, actualTotal: 300_000, byActivity: [], byCategory: [], currencyTotals: [] };

    const tree = renderDetail();

    expect(tree.root.findAllByProps({ testID: "external-expense-603" }).length).toBeGreaterThan(0);

    const texts = tree.root
      .findAllByType(Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");

    // otherGroup = "ອື່ນໆ"
    expect(texts).toContain("ອື່ນໆ");
  });
});
