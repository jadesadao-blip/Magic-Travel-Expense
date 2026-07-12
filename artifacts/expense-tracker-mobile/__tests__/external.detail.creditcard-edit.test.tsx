/**
 * Tests for the credit-card limit rows in the edit-plan modal on the external
 * trip detail screen (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The edit-plan modal mirrors the web dialog's credit-card contract:
 *   - a "I have a credit card" toggle seeded from trip.creditCardAmounts
 *   - per-currency limit rows shown only while the toggle is on
 *   - saving sends `creditCardAmounts` ONLY when the toggle or a row changed
 *   - unchecking the toggle (or blanking every row) sends [] — the server's
 *     signal to clear the stored card
 * A regression here silently wipes or resurrects a plan's card, so each
 * branch of that contract is pinned down.
 *
 * Covered
 *   ✓ toggle + rows are seeded from the stored per-currency breakdown
 *   ✓ enabling the toggle and entering a limit sends the new rows
 *   ✓ unchecking the toggle sends creditCardAmounts: []
 *   ✓ blanking every row (toggle still on) sends creditCardAmounts: []
 *   ✓ an untouched save does not send creditCardAmounts at all
 *   ✓ a non-positive limit blocks the save with an alert
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockUpdateTrip = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();

// Mutable per-test trip fields (read lazily inside the useGetExternalTrip mock)
let mockCreditCardAmounts: { currency: string; amount: number }[] | null = null;
let mockTotalCredit: number | null = null;

// ── module mocks ───────────────────────────────────────────────────────────────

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
        baseCurrency: "USD",
        permission: "OWNER",
        isOwner: true,
        exchangeRates: [{ currency: "USD", rate: 20_000 }],
        effectiveRates: [{ currency: "USD", rate: 20_000 }],
        totalCash: 6_000_000,
        cashAmounts: [{ currency: "USD", amount: 300 }],
        creditCardAmounts: mockCreditCardAmounts,
        totalCredit: mockTotalCredit,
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

// ── imports (after mocks) ──────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ────────────────────────────────────────────────────────────────────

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

function openEditPlan(tree: ReactTestRenderer) {
  press(tree, "external-edit-btn");
  press(tree, "external-chooser-edit-plan");
}

function limitInputs(tree: ReactTestRenderer, testID: string) {
  return tree.root.findAllByProps({ testID });
}

// ── tests ──────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — edit-plan credit-card limit flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateTrip.mockResolvedValue({});
    mockCreditCardAmounts = null;
    mockTotalCredit = null;
  });

  it("seeds the toggle off and hides the limit rows when the plan has no card", () => {
    const tree = renderDetail();
    openEditPlan(tree);

    // Toggle exists but the base-currency limit input is not rendered
    expect(
      tree.root.findAllByProps({ testID: "external-edit-credit-card-toggle" })
        .length,
    ).toBeGreaterThan(0);
    expect(limitInputs(tree, "external-edit-credit-limit")).toHaveLength(0);
  });

  it("seeds the toggle on and the rows from the stored breakdown", () => {
    mockCreditCardAmounts = [{ currency: "USD", amount: 500 }];
    mockTotalCredit = 500 * 20_000;

    const tree = renderDetail();
    openEditPlan(tree);

    const input = tree.root.findByProps({
      testID: "external-edit-credit-limit",
    });
    expect(input.props.value).toBe("500");
  });

  it("enabling the toggle and entering a limit sends the new rows", async () => {
    const tree = renderDetail();
    openEditPlan(tree);

    press(tree, "external-edit-credit-card-toggle");
    typeText(tree, "external-edit-credit-limit", "750");

    await pressAsync(tree, "external-edit-plan-save");

    expect(mockUpdateTrip).toHaveBeenCalledWith({
      tripId: 7,
      data: {
        creditCardAmounts: [{ currency: "USD", amount: 750 }],
      },
    });
    expect(mockInvalidateQueries).toHaveBeenCalled();
  });

  it("unchecking the toggle sends creditCardAmounts: [] (the clear signal)", async () => {
    mockCreditCardAmounts = [{ currency: "USD", amount: 500 }];
    mockTotalCredit = 500 * 20_000;

    const tree = renderDetail();
    openEditPlan(tree);

    press(tree, "external-edit-credit-card-toggle");

    await pressAsync(tree, "external-edit-plan-save");

    expect(mockUpdateTrip).toHaveBeenCalledWith({
      tripId: 7,
      data: { creditCardAmounts: [] },
    });
  });

  it("blanking every row while the toggle stays on also sends []", async () => {
    mockCreditCardAmounts = [{ currency: "USD", amount: 500 }];
    mockTotalCredit = 500 * 20_000;

    const tree = renderDetail();
    openEditPlan(tree);

    typeText(tree, "external-edit-credit-limit", "");

    await pressAsync(tree, "external-edit-plan-save");

    expect(mockUpdateTrip).toHaveBeenCalledWith({
      tripId: 7,
      data: { creditCardAmounts: [] },
    });
  });

  it("an untouched save closes the modal without calling updateTrip", async () => {
    mockCreditCardAmounts = [{ currency: "USD", amount: 500 }];
    mockTotalCredit = 500 * 20_000;

    const tree = renderDetail();
    openEditPlan(tree);

    await pressAsync(tree, "external-edit-plan-save");

    // Nothing changed → diff-only payload is empty → no mutation at all
    expect(mockUpdateTrip).not.toHaveBeenCalled();
    expect(
      tree.root.findAllByProps({ testID: "external-edit-plan-save" }),
    ).toHaveLength(0);
  });

  it("a non-positive limit blocks the save with an alert", async () => {
    const tree = renderDetail();
    openEditPlan(tree);

    press(tree, "external-edit-credit-card-toggle");
    typeText(tree, "external-edit-credit-limit", "0");

    await pressAsync(tree, "external-edit-plan-save");

    expect(mockShowAlert).toHaveBeenCalled();
    expect(mockUpdateTrip).not.toHaveBeenCalled();
  });
});
