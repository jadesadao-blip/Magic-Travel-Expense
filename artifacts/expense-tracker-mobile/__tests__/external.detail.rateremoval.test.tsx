/**
 * Tests for the guarded exchange-rate REMOVAL flow on the external trip detail
 * screen (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Removing an exchange rate that existing expenses still reference can leave the
 * trip in a confusing state (those expenses can no longer be edited cleanly).
 * The rate editor must therefore CONFIRM before removing a currency that one or
 * more recorded expenses use, while keeping removal of an unused currency
 * frictionless.
 *
 * Strategy
 * --------
 * We render the detail screen (react-test-renderer, same pattern as the sibling
 * rate tests) with trip data that contains foreign-currency expenses. showConfirm
 * is mocked so the test controls whether the user accepts or cancels. We then
 * press the per-currency remove button and assert:
 *   - a referenced currency triggers showConfirm; accepting removes it, cancelling
 *     keeps it
 *   - an unused currency is removed immediately, with no confirm prompt
 *
 * Covered
 *   ✓ removing a referenced rate prompts confirmation
 *   ✓ confirming the prompt removes the rate
 *   ✓ cancelling the prompt keeps the rate
 *   ✓ removing an unused rate skips the prompt (frictionless)
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockUpdateTrip = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();

// showMenu is controllable per-test via `menuChoice`:
//   "remove"  → the destructive "Remove anyway" button's onPress fires
//   "cancel"  → no onPress fires (user tapped Keep / dismissed)
// This replaces the old showConfirm pattern now that the removal flow uses a
// 3-button menu (Keep / Re-map / Remove anyway).
type MenuChoice = "remove" | "cancel";
let menuChoice: MenuChoice = "remove";
const mockShowMenu = jest.fn(
  (
    _title: string,
    _message: string | undefined,
    buttons: Array<{ text: string; style?: string; onPress?: () => void }>,
  ) => {
    if (menuChoice === "remove") {
      const destructive = buttons.find((b) => b.style === "destructive");
      destructive?.onPress?.();
    }
    // "cancel" → do nothing (no onPress call)
  },
);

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
        baseCurrency: "LAK",
        permission: "OWNER",
        isOwner: true,
        exchangeRates: [
          { currency: "USD", rate: 20_000 },
          { currency: "THB", rate: 580 },
        ],
      },
      activities: [],
      // Two USD expenses reference the USD rate; no THB expenses exist.
      expenses: [
        {
          id: 1,
          tripId: 7,
          activityId: null,
          activityName: null,
          category: "Meals",
          expenseDate: "2026-04-02",
          amountPaid: 50,
          currency: "USD",
          exchangeRate: 20_000,
          amountLak: 1_000_000,
          remark: null,
          attachments: [],
        },
        {
          id: 2,
          tripId: 7,
          activityId: null,
          activityName: null,
          category: "Taxi",
          expenseDate: "2026-04-03",
          amountPaid: 10,
          currency: "USD",
          exchangeRate: 20_000,
          amountLak: 200_000,
          remark: null,
          attachments: [],
        },
      ],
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
  showMenu: (...args: unknown[]) =>
    (mockShowMenu as (...a: unknown[]) => void)(...args),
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

function rateInputExists(tree: ReactTestRenderer, currency: string): boolean {
  return (
    tree.root.findAllByProps({
      testID: `external-rate-input-${currency}`,
    }).length > 0
  );
}

// ── tests ──────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — guarded rate removal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    menuChoice = "remove";
    mockUpdateTrip.mockResolvedValue({});
  });

  it("prompts for confirmation when removing a rate referenced by expenses", () => {
    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // USD is referenced by two expenses → removal must show the menu first
    press(tree, "external-remove-rate-USD");

    expect(mockShowMenu).toHaveBeenCalledTimes(1);
    const [title] = mockShowMenu.mock.calls[0];
    expect(String(title)).toContain("USD");
    expect(String(title)).toContain("2");
  });

  it("removes the rate when 'Remove anyway' is chosen", () => {
    menuChoice = "remove";
    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    expect(rateInputExists(tree, "USD")).toBe(true);

    press(tree, "external-remove-rate-USD");

    // Destructive button pressed → USD rate row is gone from the editor
    expect(rateInputExists(tree, "USD")).toBe(false);
  });

  it("keeps the rate when the menu is cancelled", () => {
    menuChoice = "cancel";
    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    expect(rateInputExists(tree, "USD")).toBe(true);

    press(tree, "external-remove-rate-USD");

    // Cancelled → USD rate row remains
    expect(mockShowMenu).toHaveBeenCalledTimes(1);
    expect(rateInputExists(tree, "USD")).toBe(true);
  });

  it("removes an unused rate immediately without prompting", () => {
    const tree = renderDetail();
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    expect(rateInputExists(tree, "THB")).toBe(true);

    // THB is not referenced by any expense → frictionless removal
    press(tree, "external-remove-rate-THB");

    expect(mockShowMenu).not.toHaveBeenCalled();
    expect(rateInputExists(tree, "THB")).toBe(false);
  });
});
