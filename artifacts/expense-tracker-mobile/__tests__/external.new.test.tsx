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
 * Covered
 *   ✓ submitting sends the normalized trip + activities payload
 *   ✓ blank activity rows are dropped; empty planned amount → null
 *   ✓ success invalidates the trips list cache and navigates to the new trip
 *   ✓ a missing trip name blocks the create call (validation)
 *   ✓ destination picker opens modal and selects item (sets Lao label value)
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateTrip = jest.fn().mockResolvedValue({ id: 42 });
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockReplace = jest.fn();
const mockShowAlert = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({ mutateAsync: mockCreateTrip, isPending: false }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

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
  act(() => item.props.onPress());
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripNew", () => {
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
          { name: "Hotel", plannedAmount: 3000000 },
          { name: "Meals", plannedAmount: null },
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
