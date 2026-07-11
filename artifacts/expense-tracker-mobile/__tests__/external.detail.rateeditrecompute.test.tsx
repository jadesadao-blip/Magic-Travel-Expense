/**
 * Regression test for the "derive foreign display from the stored rate" contract
 * on the External plan detail screen (artifacts/expense-tracker-mobile/app/(home)/external/[id].tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * Every amount on an External plan is stored in LAK (kip). When the plan's base
 * currency is foreign (e.g. USD), the screen shows the foreign figure by dividing
 * the stored kip value by the base-currency rate:
 *
 *     foreignShown = storedLak / baseRate
 *
 * The base rate is therefore a *display lens*, not a stored amount. If a traveler
 * edits that rate mid-trip (after budgets/cash were entered), the foreign figures
 * they see MUST shift, while the underlying kip totals — the source of truth —
 * stay exactly the same. That is the intended, correct behavior.
 *
 * The sibling external.detail.ratesave.test.tsx asserts the SAVE payload, and
 * external.detail.basecurrency.test.tsx asserts a FIXED-rate display, but nothing
 * asserted what the user sees AFTER a base-rate edit. A future refactor could
 * silently break this contract (e.g. by storing the foreign amount instead of
 * deriving it). This test pins it down.
 *
 * Strategy
 * --------
 * `useGetExternalTrip` is backed by a mutable store. Saving the edited rate writes
 * it into the store (mimicking the server persist) and the mocked invalidateQueries
 * bumps a render so the screen re-reads fresh trip data. We then read the header
 * planned total and assert the foreign figure recomputes while the kip line holds.
 */

// bumpRender is set by the mocked hook so a save can force a re-read.
let mockBumpRender: (() => void) | null = null;

// Mutable store: USD-base plan. plannedTotal is FIXED; baseRate is the lens.
const mockStore = { baseRate: 16_500 };

const mockUpdateTrip = jest.fn(
  async ({ data }: { data: { exchangeRates: Array<{ currency: string; rate: number }> } }) => {
    const usd = data.exchangeRates.find((r) => r.currency === "USD");
    if (usd) mockStore.baseRate = usd.rate;
    return {};
  },
);

const mockInvalidateQueries = jest.fn(async () => {
  mockBumpRender?.();
});

function mockCurrentTripData() {
  return {
    trip: {
      id: 7,
      tripName: "Bangkok Plan",
      destination: "Bangkok",
      startDate: "2026-04-01",
      endDate: "2026-04-05",
      baseCurrency: "USD",
      exchangeRates: [{ currency: "USD", rate: mockStore.baseRate }],
      totalCash: 33_000_000,
      permission: "OWNER",
      isOwner: true,
    },
    activities: [],
    expenses: [],
    summary: {
      // 52,800,000 kip stays constant regardless of the display rate.
      plannedTotal: 52_800_000,
      actualTotal: 0,
      byActivity: [],
      byCategory: [],
      currencyTotals: [],
    },
  };
}

jest.mock("@workspace/api-client-react", () => {
  const react = require("react");
  return {
  useCreateExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useDeleteExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  ApiError: class MockApiError extends Error {},
    useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
    getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
    useGetExternalTrip: () => {
      const [, force] = react.useState(0);
      mockBumpRender = () => force((n: number) => n + 1);
      return {
        data: mockCurrentTripData(),
        isLoading: false,
        isError: false,
        refetch: jest.fn(),
      };
    },
    useCreateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
    useUpdateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
    useDeleteExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
    useDeleteExternalExpense: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
    useUpdateExternalTrip: () => ({ mutateAsync: mockUpdateTrip, isPending: false }),
    useRemapExternalCurrency: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
    useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
    getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
    getListExternalTripsQueryKey: () => ["external-trips"],
  };
});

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

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
  showConfirm: (_t: string, _m: string | undefined, onConfirm: () => void) => onConfirm(),
  showMenu: jest.fn(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: () => null,
}));

jest.mock("@/components/ExternalShareSheet", () => ({
  ExternalShareSheet: () => null,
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
    muted: "#f3f4f6",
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

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import ExternalTripDetail from "../app/(home)/external/[id]";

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

describe("ExternalTripDetail — foreign display recomputes when the base rate is edited", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBumpRender = null;
    mockStore.baseRate = 16_500;
    mockUpdateTrip.mockImplementation(async ({ data }) => {
      const usd = data.exchangeRates.find((r: { currency: string }) => r.currency === "USD");
      if (usd) mockStore.baseRate = usd.rate;
      return {};
    });
  });

  it("recomputes the foreign header total from the new rate while the kip total stays fixed", async () => {
    const tree = renderDetail();

    // Baseline: 52,800,000 / 16,500 = 3,200 USD, kip line shows the stored total.
    expect(textOf(tree, "external-planned-total")).toContain("USD");
    expect(textOf(tree, "external-planned-total")).toContain("3,200");
    expect(textOf(tree, "external-planned-total-kip")).toContain("52,800,000");

    // Traveler edits the USD base rate 16,500 → 13,200 mid-trip.
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    typeText(tree, "external-rate-input-USD", "13200");
    await pressAsync(tree, "external-edit-plan-save");

    expect(mockUpdateTrip).toHaveBeenCalled();
    expect(mockInvalidateQueries).toHaveBeenCalled();

    // Foreign figure recomputes: 52,800,000 / 13,200 = 4,000 USD ...
    expect(textOf(tree, "external-planned-total")).toContain("4,000");
    // ... and is no longer the old 3,200 figure.
    expect(textOf(tree, "external-planned-total")).not.toContain("3,200");

    // The kip total — the stored source of truth — is unchanged.
    expect(textOf(tree, "external-planned-total-kip")).toContain("52,800,000");
  });

  it("keeps the stored kip totals identical before and after the rate edit", async () => {
    const tree = renderDetail();

    const kipBefore = textOf(tree, "external-planned-total-kip");

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    typeText(tree, "external-rate-input-USD", "10000");
    await pressAsync(tree, "external-edit-plan-save");

    // 52,800,000 / 10,000 = 5,280 USD
    expect(textOf(tree, "external-planned-total")).toContain("5,280");

    const kipAfter = textOf(tree, "external-planned-total-kip");
    expect(kipAfter).toBe(kipBefore);
  });
});
