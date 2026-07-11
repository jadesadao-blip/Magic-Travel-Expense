/**
 * Tests for the external trip creation screen (app/(home)/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The create screen is intentionally minimal: an external user enters the trip
 * name/destination/dates and the money they're bringing (budget currency + rate
 * + total cash), then submits. Activity/expense planning happens AFTER creation
 * on the trip detail page, so there are NO activity rows here. On success the
 * screen must send a normalized payload to useCreateExternalTrip, invalidate the
 * trips list cache, and navigate to the new trip.
 *
 * Covered (submit flow)
 *   ✓ submitting sends the normalized trip payload (no activities key)
 *   ✓ success invalidates the trips list cache and navigates to the new trip
 *   ✓ a missing trip name blocks the create call (validation)
 *   ✓ a 409 shows the conflict message; other failures show the generic error
 *   ✓ destination picker opens modal and selects item (sets Lao label value)
 *
 * Covered (foreign rate gate)
 *   ✓ foreign currency + total cash but blank rate → submission blocked
 *   ✓ foreign currency + valid rate → total cash converted to kip, rate seeded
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

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripNew — submit flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("creates a trip with the normalized trip payload (no activities)", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Conference");

    // Select Thailand destination via the picker
    selectDestination(tree, "ໄທ (Thailand)");

    typeText(tree, "external-start-date", "2026-05-01");
    typeText(tree, "external-end-date", "2026-05-04");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    expect(mockCreateTrip).toHaveBeenCalledWith({
      data: {
        tripName: "Bangkok Conference",
        destination: "ໄທ (Thailand)",
        startDate: "2026-05-01",
        endDate: "2026-05-04",
      },
    });
    // Planning moved to the detail page — the create payload must not carry it.
    const payload = mockCreateTrip.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(payload.data.activities).toBeUndefined();
  });

  it("invalidates the trips list cache and navigates to the new trip on success", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Hanoi Workshop");

    await pressAsync(tree, "external-submit-trip");

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["external-trips"],
    });
    expect(mockReplace).toHaveBeenCalledWith("/(home)/external/42");
  });

  it("blocks the create call when the trip name is empty", async () => {
    const tree = renderNew();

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

describe("ExternalTripNew — foreign rate gate", () => {
  // WHY THIS EXISTS
  // ───────────────
  // The external plan converts the "total cash brought" figure into kip using
  // the editable foreign rate. If that rate is blank/zero, the conversion would
  // silently drop the value, so submission must be blocked with the errorRate
  // alert. The web form has the same guard + test; this mirrors it so a future
  // edit can't quietly re-break the mobile path and lose a traveler's cash.
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("blocks submission when a foreign rate is blank but total cash is entered", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Cash Trip");

    // Select a foreign currency (pre-fills the rate from the default table)...
    press(tree, "external-budget-currency-USD");
    // ...then clear the rate, leaving it invalid.
    typeText(tree, "external-budget-rate", "");

    typeText(tree, "external-total-cash", "500");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(
      externalLo.errorTitle,
      externalLo.errorRate,
    );
  });

  it("submits the per-currency cash row when a valid foreign rate is entered", async () => {
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Bangkok Valid Rate Trip");

    // Select a foreign currency, then set a positive rate (1 USD = 21,000 kip).
    press(tree, "external-budget-currency-USD");
    typeText(tree, "external-budget-rate", "21000");

    // Total cash brought (500 USD).
    typeText(tree, "external-total-cash", "500");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    expect(mockCreateTrip).toHaveBeenCalledWith({
      data: {
        tripName: "Bangkok Valid Rate Trip",
        destination: null,
        startDate: "2026-04-02",
        endDate: "2026-04-02",
        baseCurrency: "USD",
        // The typed amount is sent per currency; the server derives the kip
        // total (500 USD × 21,000 = 10,500,000 kip) from the submitted rate.
        cashAmounts: [{ currency: "USD", amount: 500 }],
        exchangeRates: [{ currency: "USD", rate: 21000 }],
      },
    });
  });

  it("keeps LAK amounts unmultiplied and omits baseCurrency/exchangeRates", async () => {
    // WHY THIS EXISTS
    // ───────────────
    // The complementary case to the foreign-rate happy path: when the traveler
    // keeps the default LAK currency there is no conversion (rate = 1), so the
    // amounts must pass through untouched and the payload must NOT carry a
    // baseCurrency or exchangeRates. A future edit that always attached a rate,
    // or applied a multiplier to LAK plans, would silently corrupt kip figures
    // — this test fails loudly if that happens.
    const tree = renderNew();

    typeText(tree, "external-trip-name", "Vientiane Kip Trip");

    // Leave the currency at its LAK default — no foreign rate field is shown.
    // Total cash brought, entered directly in kip.
    typeText(tree, "external-total-cash", "2500000");

    await pressAsync(tree, "external-submit-trip");

    expect(mockCreateTrip).toHaveBeenCalledTimes(1);
    // Raw kip figure submitted as a LAK cash row (no × rate), and no
    // currency/rate keys.
    expect(mockCreateTrip).toHaveBeenCalledWith({
      data: {
        tripName: "Vientiane Kip Trip",
        destination: null,
        startDate: "2026-04-02",
        endDate: "2026-04-02",
        cashAmounts: [{ currency: "LAK", amount: 2_500_000 }],
      },
    });

    const payload = mockCreateTrip.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(payload.data.baseCurrency).toBeUndefined();
    expect(payload.data.exchangeRates).toBeUndefined();
  });
});
