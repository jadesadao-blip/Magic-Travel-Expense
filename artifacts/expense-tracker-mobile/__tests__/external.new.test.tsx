/**
 * Tests for the external trip creation screen (app/(home)/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * This screen is how an external (activities-based) user starts a trip: they
 * enter the trip name/destination/dates, add one or more planned activities,
 * and submit. On success it must send a normalized payload to
 * useCreateExternalTrip, invalidate the trips list cache, and navigate to the
 * new trip. None of that was covered, so a regression could silently break
 * trip creation or corrupt the activities payload.
 *
 * Covered (submit flow)
 *   ✓ submitting sends the normalized trip + activities payload
 *   ✓ blank activity rows are dropped; empty planned amount → null
 *   ✓ success invalidates the trips list cache and navigates to the new trip
 *   ✓ a missing trip name blocks the create call (validation)
 *   ✓ destination picker opens modal and selects item (sets Lao label value)
 *
 * Covered (activity quick-pick chips)
 *   ✓ named chip fills the default blank row (no extra row added)
 *   ✓ second distinct chip appends a new named row
 *   ✓ re-clicking an existing chip does not add a duplicate row
 *   ✓ ອື່ນໆ chip always appends a fresh blank row
 *   ✓ ອື່ນໆ appends blank even when an empty slot already exists
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateTrip = jest.fn().mockResolvedValue({ id: 42 });
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockReplace = jest.fn();
const mockShowAlert = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => {
  class ApiError extends Error {
    readonly status: number;
    constructor(status: number, message = "API error") {
      super(message);
      Object.setPrototypeOf(this, new.target.prototype);
      this.status = status;
    }
  }
  return {
    useCreateExternalTrip: () => ({ mutateAsync: mockCreateTrip, isPending: false }),
    getListExternalTripsQueryKey: () => ["external-trips"],
    ApiError,
  };
});

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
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

jest.mock("@/utils/date", () => ({
  todayString: () => "2026-04-02",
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
    destructive: "#ef4444",
    input: "#f9fafb",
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
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import ExternalTripNew from "../app/(home)/external/new";
import { externalLo } from "../constants/strings/external";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function renderNew(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripNew />);
  });
  return tree;
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID }).props
    .onChangeText as (v: string) => void;
  act(() => onChangeText(value));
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

/** Select a destination from the picker modal by its Lao label text. */
function selectDestination(tree: ReactTestRenderer, label: string) {
  // Open the picker
  press(tree, "external-destination");
  // Find the TouchableOpacity that matches the label and tap it
  const items = tree.root.findAllByType(
    require("react-native").TouchableOpacity,
  );
  const item = items.find((el) => {
    try {
      return el.findAll((node) => node.props.children === label).length > 0;
    } catch {
      return false;
    }
  });
  if (!item) throw new Error(`Destination item not found: ${label}`);
  act(() => (item.props.onPress as () => void)());
}

// ── chip-test helpers ─────────────────────────────────────────────────────────

// react-test-renderer's findAllByProps does not support RegExp; iterate instead.
function countActivityRows(tree: ReactTestRenderer): number {
  let count = 0;
  while (true) {
    const nodes = tree.root.findAllByProps({
      testID: `external-activity-name-${count}`,
    });
    if (nodes.length === 0) break;
    count++;
  }
  return count;
}

function getRowValue(tree: ReactTestRenderer, i: number): string {
  return tree.root.findByProps({ testID: `external-activity-name-${i}` }).props
    .value as string;
}

function hasRow(tree: ReactTestRenderer, i: number): boolean {
  return (
    tree.root.findAllByProps({ testID: `external-activity-name-${i}` })
      .length > 0
  );
}

const chipLabel = (key: string) =>
  externalLo.activitySuggestions.find((s) => s.key === key)!.label;

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripNew — submit flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a trip with the normalized trip + activities payload", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Conference");

    // Select Thailand destination via the picker
    selectDestination(tree, "ໄທ (Thailand)");

    typeText(tree, "external-start-date", "2026-05-01");
    typeText(tree, "external-end-date", "2026-05-04");

    // First activity (pre-existing row 0): has a planned amount.
    typeText(tree, "external-activity-name-0", "Hotel");
    typeText(tree, "external-activity-amount-0", "3000000");

    // Add a second row with no amount → plannedAmount should normalize to null.
    press(tree, "external-add-activity-row");
    typeText(tree, "external-activity-name-1", "Meals");

    // Add a third blank row that must be dropped from the payload.
    press(tree, "external-add-activity-row");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    expect(mockCreateTrip).toHaveBeenCalledWith({
      data: {
        tripName: "Bangkok Conference",
        destination: "ໄທ (Thailand)",
        startDate: "2026-05-01",
        endDate: "2026-05-04",
        activities: [
          { name: "Hotel", plannedAmount: 3000000, dayNumber: null },
          { name: "Meals", plannedAmount: null, dayNumber: null },
        ],
      },
    });
  });

  it("invalidates the trips list cache and navigates to the new trip on success", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Hanoi Workshop");
    typeText(tree, "external-activity-name-0", "Transport");

    await pressAsync(tree, "external-submit-trip");

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["external-trips"],
    });
    expect(mockReplace).toHaveBeenCalledWith("/(home)/external/42");
  });

  it("blocks the create call when the trip name is empty", async () => {
    const tree = renderNew();

    typeText(tree, "external-activity-name-0", "Hotel");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalled();
  });

  it("shows the conflict message when the API returns 409", async () => {
    const { ApiError } = jest.requireMock("@workspace/api-client-react") as {
      ApiError: new (status: number, message?: string) => Error & { status: number };
    };
    mockCreateTrip.mockRejectedValueOnce(new ApiError(409, "Conflict"));

    const tree = renderNew();
    typeText(tree, "external-trip-name", "Duplicate Trip");

    await pressAsync(tree, "external-submit-trip");

    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.errorTitle,
      externalLo.errorConflict,
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows the generic error message for non-409 failures", async () => {
    mockCreateTrip.mockRejectedValueOnce(new Error("Network error"));

    const tree = renderNew();
    typeText(tree, "external-trip-name", "Network Fail Trip");

    await pressAsync(tree, "external-submit-trip");

    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.errorTitle,
      externalLo.errorCreateFailed,
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("opens the destination picker and sets the selected label", () => {
    const tree = renderNew();

    selectDestination(tree, "ກຳປູເຈຍ (Cambodia)");

    // After selection, the pressable should display the selected label
    const destPressable = tree.root.findByProps({ testID: "external-destination" });
    const texts = destPressable.findAllByType(require("react-native").Text);
    const hasLabel = texts.some(
      (t) => t.props.children === "ກຳປູເຈຍ (Cambodia)",
    );
    expect(hasLabel).toBe(true);
  });
});

describe("ExternalTripNew — activity quick-pick chips", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("fills the default blank row when a named chip is pressed — no extra row added", () => {
    const tree = renderNew();

    expect(countActivityRows(tree)).toBe(1);
    expect(getRowValue(tree, 0)).toBe("");

    press(tree, "external-activity-suggestion-transport");

    expect(getRowValue(tree, 0)).toBe(chipLabel("transport"));
    expect(countActivityRows(tree)).toBe(1);
    expect(hasRow(tree, 1)).toBe(false);
  });

  it("appends a new named row when a second distinct chip is pressed on a full form", () => {
    const tree = renderNew();

    press(tree, "external-activity-suggestion-transport");
    press(tree, "external-activity-suggestion-food");

    expect(countActivityRows(tree)).toBe(2);
    expect(getRowValue(tree, 0)).toBe(chipLabel("transport"));
    expect(getRowValue(tree, 1)).toBe(chipLabel("food"));
    expect(hasRow(tree, 2)).toBe(false);
  });

  it("does not add a duplicate row when a chip whose label is already present is pressed again", () => {
    const tree = renderNew();

    press(tree, "external-activity-suggestion-transport");
    press(tree, "external-activity-suggestion-food");

    // Press transport again — label is already in row 0.
    press(tree, "external-activity-suggestion-transport");

    expect(countActivityRows(tree)).toBe(2);
    expect(getRowValue(tree, 0)).toBe(chipLabel("transport"));
    expect(getRowValue(tree, 1)).toBe(chipLabel("food"));
    expect(hasRow(tree, 2)).toBe(false);
  });

  it("appends a fresh blank row when the ອື່ນໆ chip is pressed", () => {
    const tree = renderNew();

    // Fill the initial blank row so there is no empty slot.
    press(tree, "external-activity-suggestion-transport");
    expect(countActivityRows(tree)).toBe(1);

    press(tree, "external-activity-suggestion-other");

    expect(countActivityRows(tree)).toBe(2);
    expect(getRowValue(tree, 0)).toBe(chipLabel("transport"));
    expect(getRowValue(tree, 1)).toBe("");
    expect(hasRow(tree, 2)).toBe(false);
  });

  it("ອື່ນໆ always appends blank even when an empty slot already exists", () => {
    const tree = renderNew();

    // Default state: one empty row.
    expect(countActivityRows(tree)).toBe(1);
    expect(getRowValue(tree, 0)).toBe("");

    press(tree, "external-activity-suggestion-other");

    // A second blank row is appended; the first blank row is NOT consumed.
    expect(countActivityRows(tree)).toBe(2);
    expect(getRowValue(tree, 0)).toBe("");
    expect(getRowValue(tree, 1)).toBe("");
  });
});

describe("ExternalTripNew — day-split planning", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("day-split toggle is visible when dates are set (default: today=today)", () => {
    // The mock returns todayString() = "2026-04-02" for both start and end,
    // so hasDates=true and the toggle must already be present on first render.
    const tree = renderNew();

    expect(tree.root.findAllByProps({ testID: "external-split-by-day-toggle" }).length).toBeGreaterThan(0);
  });

  it("pressing the toggle enables split-by-day and shows per-day sections", () => {
    const tree = renderNew();

    // Default state: start = end = "2026-04-02" (1 day). Toggle is visible.
    press(tree, "external-split-by-day-toggle");

    // Day 1 section header must now appear.
    // daySection(1, fmtDateShort("2026-04-02")) = "ມື້ທີ 1 — 02 Apr"
    const texts = tree.root
      .findAllByType(require("react-native").Text)
      .map((n) => n.props.children as unknown)
      .flat(Infinity)
      .filter((c) => typeof c === "string")
      .join(" ");
    expect(texts).toContain("ມື້ທີ 1");
  });

  it("pressing the toggle a second time disables split-by-day and hides day sections", () => {
    const tree = renderNew();

    press(tree, "external-split-by-day-toggle");
    press(tree, "external-split-by-day-toggle");

    // After toggling off, the per-day input (which only exists in split mode)
    // for day-specific add button should be gone.
    expect(tree.root.findAllByProps({ testID: "external-add-activity-row-day1" })).toHaveLength(0);
  });

  it("activities under split-by-day carry dayNumber in the submitted payload", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Split Trip");
    // Set a 2-day trip.
    typeText(tree, "external-start-date", "2026-05-01");
    typeText(tree, "external-end-date", "2026-05-02");

    // Enable split.
    press(tree, "external-split-by-day-toggle");

    // Fill Day 1's activity row (index 0 — the existing blank row becomes day-1 row).
    typeText(tree, "external-activity-name-0", "Hotel");
    typeText(tree, "external-activity-amount-0", "2000000");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    const call = mockCreateTrip.mock.calls[0][0] as {
      data: { activities: Array<{ name: string; dayNumber: number | null }> };
    };
    const hotel = call.data.activities.find((a) => a.name === "Hotel");
    expect(hotel).toBeDefined();
    expect(hotel!.dayNumber).toBe(1);
  });

  it("per-day chip for Day 1 applies to that day and sends correct dayNumber", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Chip Trip");
    typeText(tree, "external-start-date", "2026-05-01");
    typeText(tree, "external-end-date", "2026-05-02");

    press(tree, "external-split-by-day-toggle");

    // Tap the transport chip scoped to Day 1.
    press(tree, "external-activity-suggestion-transport-day1");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    const call = mockCreateTrip.mock.calls[0][0] as {
      data: { activities: Array<{ name: string; dayNumber: number | null }> };
    };
    const transport = call.data.activities.find((a) => a.name === externalLo.activitySuggestions.find((s) => s.key === "transport")!.label);
    expect(transport).toBeDefined();
    expect(transport!.dayNumber).toBe(1);
  });
});

describe("ExternalTripNew — foreign rate gate", () => {
  // WHY THIS EXISTS
  // ───────────────
  // The external plan converts any entered amount (an activity budget OR the
  // "total cash brought" figure) into kip using the editable foreign rate. If
  // that rate is blank/zero, the conversion would silently drop the value, so
  // submission must be blocked with the errorRate alert. The web form has the
  // same guard + test; this mirrors it so a future edit can't quietly re-break
  // the mobile path and lose a traveler's cash figure.
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("blocks submission when a foreign rate is blank but total cash is entered (cash-only plan)", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Cash Trip");

    // Select a foreign currency (pre-fills the rate from the default table)...
    press(tree, "external-budget-currency-USD");
    // ...then clear the rate, leaving it invalid.
    typeText(tree, "external-budget-rate", "");

    // Only total cash is entered (no activity budgets).
    typeText(tree, "external-total-cash", "500");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.errorTitle,
      externalLo.errorRate,
    );
  });

  it("blocks submission when a foreign rate is blank but an activity budget is entered", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Budget Trip");

    // Select a foreign currency, then clear the pre-filled rate.
    press(tree, "external-budget-currency-USD");
    typeText(tree, "external-budget-rate", "");

    // An activity budget is entered (name + planned amount) but no total cash.
    typeText(tree, "external-activity-name-0", "Hotel");
    typeText(tree, "external-activity-amount-0", "300");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.errorTitle,
      externalLo.errorRate,
    );
  });

  it("multiplies total cash and activity budgets to kip when a valid foreign rate is entered", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Valid Rate Trip");

    // Select a foreign currency, then set a positive rate (1 USD = 21,000 kip).
    press(tree, "external-budget-currency-USD");
    typeText(tree, "external-budget-rate", "21000");

    // Total cash brought (500 USD) and one activity budget (300 USD).
    typeText(tree, "external-total-cash", "500");
    typeText(tree, "external-activity-name-0", "Hotel");
    typeText(tree, "external-activity-amount-0", "300");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    expect(mockCreateTrip).toHaveBeenCalledWith({
      data: {
        tripName: "Bangkok Valid Rate Trip",
        destination: null,
        startDate: "2026-04-02",
        endDate: "2026-04-02",
        baseCurrency: "USD",
        activities: [
          // 300 USD × 21,000 = 6,300,000 kip
          { name: "Hotel", plannedAmount: 6_300_000, dayNumber: null },
        ],
        // 500 USD × 21,000 = 10,500,000 kip
        totalCash: 10_500_000,
        exchangeRates: [{ currency: "USD", rate: 21000 }],
      },
    });
  });
});

describe("ExternalTripNew — day-split long trips (>7 days)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders all 10 per-day add buttons for a 10-day trip", () => {
    const tree = renderNew();

    // Set a 10-day trip (2026-04-02 → 2026-04-11 inclusive = 10 days).
    typeText(tree, "external-start-date", "2026-04-02");
    typeText(tree, "external-end-date", "2026-04-11");

    // Enable split-by-day.
    press(tree, "external-split-by-day-toggle");

    // Every day from 1 to 10 must have its own per-day "add activity" button.
    // Use > 0 because Pressable propagates testID to internal fiber nodes.
    for (let day = 1; day <= 10; day++) {
      expect(
        tree.root.findAllByProps({ testID: `external-add-activity-row-day${day}` }).length,
      ).toBeGreaterThan(0);
    }
  });

  it("adding an activity to Day 10 sends dayNumber=10 in the submitted payload", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "10-Day Conference");
    // 10-day trip: Apr 2 → Apr 11 inclusive.
    typeText(tree, "external-start-date", "2026-04-02");
    typeText(tree, "external-end-date", "2026-04-11");

    // Enable split-by-day — existing blank row gets dayNumber=1.
    press(tree, "external-split-by-day-toggle");

    // Add a fresh row under Day 10.
    press(tree, "external-add-activity-row-day10");

    // The new row is appended at index 1 (index 0 belongs to the day-1 blank row).
    typeText(tree, "external-activity-name-1", "Gala Dinner");
    typeText(tree, "external-activity-amount-1", "4000000");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    const call = mockCreateTrip.mock.calls[0][0] as {
      data: { activities: Array<{ name: string; dayNumber: number | null }> };
    };
    const gala = call.data.activities.find((a) => a.name === "Gala Dinner");
    expect(gala).toBeDefined();
    expect(gala!.dayNumber).toBe(10);
  });
});
