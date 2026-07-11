/**
 * Regression test for rate propagation on the external trip detail screen
 * (app/(home)/external/[id].tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * When the user edits exchange rates in the rate modal and saves, the new
 * rates must flow straight into the expense form (ExternalExpenseSheet) via
 * `exchangeRates={trip.exchangeRates}` — without requiring a manual reload.
 * The save handler invalidates the trip query, the refetched trip data carries
 * the new rates, and the re-render must pass those refreshed rates down as
 * props. Nothing verified this end-to-end, so a regression could leave the
 * expense form converting foreign currency at the stale rate.
 *
 * Strategy
 * --------
 * `useGetExternalTrip` is backed by a mutable store. The `updateTrip` mutation
 * spy writes the saved exchangeRates into that store (mimicking the server
 * persisting them + the query refetch returning fresh data). After the save
 * triggers a re-render, the FAB opens the expense sheet and we assert the
 * latest props handed to ExternalExpenseSheet carry the just-saved rates.
 */

// ── mutable trip store (simulates server + query cache) ─────────────────────────

const tripStore: {
  exchangeRates: Array<{ currency: string; rate: number }>;
} = {
  exchangeRates: [
    { currency: "USD", rate: 20_000 },
    { currency: "THB", rate: 580 },
  ],
};

const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockExpenseSheetProps: Array<Record<string, unknown>> = [];

// updateTrip writes the new rates into the store, mimicking the server persist
// + the subsequent query refetch returning fresh trip data.
const mockUpdateTrip = jest.fn(
  async ({ data }: { data: { exchangeRates: typeof tripStore.exchangeRates } }) => {
    tripStore.exchangeRates = data.exchangeRates;
    return {};
  },
);

// ── module mocks ────────────────────────────────────────────────────────────────

jest.mock("@workspace/api-client-react", () => ({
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
  useGetExternalTrip: () => ({
    data: {
      trip: {
        id: 7,
        tripName: "Bangkok Trip",
        destination: "Bangkok",
        startDate: "2026-04-01",
        endDate: "2026-04-05",
        baseCurrency: "LAK",
        permission: "OWNER",
        isOwner: true,
        // Read from the mutable store so a re-render reflects saved rates.
        exchangeRates: tripStore.exchangeRates,
      },
      activities: [],
      expenses: [],
      summary: {
        plannedTotal: 5_000_000,
        actualTotal: 3_000_000,
        byActivity: [],
        byCategory: [],
        currencyTotals: [],
      },
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
  useCreateExternalActivity: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({
    mutateAsync: mockUpdateTrip,
    isPending: false,
  }),
  useRemapExternalCurrency: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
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

// ── imports (after mocks) ───────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ─────────────────────────────────────────────────────────────────────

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

function latestSheetProps(): Record<string, unknown> {
  return mockExpenseSheetProps[mockExpenseSheetProps.length - 1];
}

// ── tests ───────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — saved rates propagate to the expense sheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExpenseSheetProps.length = 0;
    tripStore.exchangeRates = [
      { currency: "USD", rate: 20_000 },
      { currency: "THB", rate: 580 },
    ];
  });

  it("passes the edited rate to ExternalExpenseSheet after a save, with no reload", async () => {
    const tree = renderDetail();

    // Before any edit, the sheet receives the original USD rate.
    expect(latestSheetProps().exchangeRates).toEqual([
      { currency: "USD", rate: 20_000 },
      { currency: "THB", rate: 580 },
    ]);

    // Open the rate editor and bump USD 20,000 → 21,500.
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    typeText(tree, "external-rate-input-USD", "21500");
    await pressAsync(tree, "external-edit-plan-save");

    // Open the expense sheet (same render the user would do after saving).
    press(tree, "external-add-expense");

    // The sheet must now receive the refreshed rate — not the stale 20,000.
    const sheetRates = latestSheetProps().exchangeRates as Array<{
      currency: string;
      rate: number;
    }>;
    const usd = sheetRates.find((r) => r.currency === "USD");
    expect(usd?.rate).toBe(21_500);
    expect(latestSheetProps().visible).toBe(true);
  });

  it("passes a newly added currency rate to the expense sheet after a save", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    typeText(tree, "external-new-rate-currency", "EUR");
    typeText(tree, "external-new-rate-value", "22000");
    press(tree, "external-add-rate");
    await pressAsync(tree, "external-edit-plan-save");

    press(tree, "external-add-expense");

    const sheetRates = latestSheetProps().exchangeRates as Array<{
      currency: string;
      rate: number;
    }>;
    expect(sheetRates).toEqual(
      expect.arrayContaining([{ currency: "EUR", rate: 22_000 }]),
    );
  });

  it("drops a removed currency from the rates handed to the expense sheet", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    press(tree, "external-remove-rate-THB");
    await pressAsync(tree, "external-edit-plan-save");

    press(tree, "external-add-expense");

    const sheetRates = latestSheetProps().exchangeRates as Array<{
      currency: string;
      rate: number;
    }>;
    const currencies = sheetRates.map((r) => r.currency);
    expect(currencies).toContain("USD");
    expect(currencies).not.toContain("THB");
  });
});
