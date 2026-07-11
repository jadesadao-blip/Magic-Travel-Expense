/**
 * Tests the quiet "live rate is now X" hint in the external expense sheet.
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * When a user manually overrides the exchange rate, or opens an EXISTING expense
 * whose saved historical rate now differs from the trip's current live rate, the
 * conversion is silently out of step with the live rate. The sheet surfaces a
 * subtle, non-blocking note offering a one-tap "use live rate" — but it must NEVER
 * auto-change the value, only offer the option.
 *
 * Covered
 *   ✓ a manual override that differs from the live rate shows the hint + live value
 *   ✓ an EDIT whose saved rate differs from the live rate shows the hint
 *   ✓ the hint is hidden when the entered rate already matches the live rate
 *   ✓ tapping "use live rate" swaps in the live rate (and the hint disappears)
 *   ✓ no hint when there is no live rate for the currency (no-rate warning path)
 */

const mockCreateExpense = jest.fn().mockResolvedValue({});
const mockUpdateExpense = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockOnClose = jest.fn();
const mockRequestUpload = jest.fn();
const mockScanReceipt = jest.fn();

jest.mock("@workspace/api-client-react", () => ({
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
  useScanReceipt: () => ({ mutateAsync: mockScanReceipt }),
  useRequestUploadUrl: () => ({ mutateAsync: mockRequestUpload }),
  useCreateExternalExpense: () => ({ mutateAsync: mockCreateExpense, isPending: false }),
  useUpdateExternalExpense: () => ({ mutateAsync: mockUpdateExpense, isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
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
    secondary: "#f3f4f6",
    input: "#f9fafb",
    radius: 8,
    radiusInput: 6,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import { ExternalExpenseSheet } from "../components/ExternalExpenseSheet";
import type {
  ExternalExchangeRate,
  ExternalExpense,
} from "@workspace/api-client-react";
import { external as t } from "../constants/strings/external";

function renderSheet(
  rates: ExternalExchangeRate[],
  expense: ExternalExpense | null = null,
  baseCurrency = "LAK",
): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ExternalExpenseSheet
        visible
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={rates}
        baseCurrency={baseCurrency}
        expense={expense}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

function joinChildren(children: unknown): string {
  return ([] as unknown[])
    .concat(children as unknown[])
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join("");
}

function inputValue(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID }).props
    .onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

function selectCurrency(tree: ReactTestRenderer, label: string) {
  const txt = tree.root
    .findAllByType(Text)
    .find((n) => joinChildren(n.props.children) === label);
  if (!txt) throw new Error(`currency chip not found: ${label}`);
  let node: typeof txt | null = txt;
  while (node && typeof node.props?.onPress !== "function") {
    node = node.parent as typeof txt | null;
  }
  if (!node) throw new Error(`pressable not found for chip: ${label}`);
  act(() => {
    (node!.props.onPress as () => void)();
  });
}

function queryHint(tree: ReactTestRenderer) {
  return tree.root.findAllByProps({ testID: "external-live-rate" })[0] ?? null;
}

function makeExpense(over: Partial<ExternalExpense>): ExternalExpense {
  const base: ExternalExpense = {
    id: 1,
    tripId: 7,
    activityId: null,
    activityName: null,
    category: "Taxi",
    expenseDate: "2026-06-01",
    amountPaid: 100,
    currency: "THB",
    exchangeRate: 600,
    amountLak: 60000,
    remark: null,
    dayNumber: null,
    timeSlot: null,
    attachments: [],
    recordedBy: null,
    recordedByUser: null,
    paymentMethod: null,
  };
  return { ...base, ...over };
}

describe("ExternalExpenseSheet — live rate hint", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows the hint with the live value after a manual override that differs", () => {
    const tree = renderSheet([{ currency: "THB", rate: 700 }]);
    selectCurrency(tree, "฿ THB");
    // Auto-filled to the live rate; no hint while they match.
    expect(inputValue(tree, "external-input-rate")).toBe("700");
    expect(queryHint(tree)).toBeNull();

    typeText(tree, "external-input-rate", "650");

    const hint = tree.root.findByProps({ testID: "external-live-rate" });
    expect(joinChildren(hint.props.children)).toContain(t.liveRateHint(700));
    expect(tree.root.findByProps({ testID: "external-use-live-rate" })).toBeTruthy();
  });

  it("shows the hint when an edited expense's saved rate differs from the live rate", () => {
    const tree = renderSheet(
      [{ currency: "THB", rate: 700 }],
      makeExpense({ exchangeRate: 600 }),
    );

    expect(inputValue(tree, "external-input-rate")).toBe("600");
    const hint = tree.root.findByProps({ testID: "external-live-rate" });
    expect(joinChildren(hint.props.children)).toContain(t.liveRateHint(700));
  });

  it("hides the hint when the entered rate already matches the live rate", () => {
    const tree = renderSheet(
      [{ currency: "THB", rate: 600 }],
      makeExpense({ exchangeRate: 600 }),
    );

    expect(inputValue(tree, "external-input-rate")).toBe("600");
    expect(queryHint(tree)).toBeNull();
  });

  it("swaps in the live rate when the user taps 'use live rate'", () => {
    const tree = renderSheet([{ currency: "THB", rate: 700 }]);
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-rate", "650");
    expect(inputValue(tree, "external-input-rate")).toBe("650");

    const action = tree.root.findByProps({ testID: "external-use-live-rate" });
    act(() => {
      (action.props.onPress as () => void)();
    });

    expect(inputValue(tree, "external-input-rate")).toBe("700");
    // Once the value matches the live rate, the hint disappears.
    expect(queryHint(tree)).toBeNull();
  });

  it("does NOT show the hint when the currency has no live rate", () => {
    // The picker only offers unrated currencies via the base chip, so make
    // USD the base currency; it has no configured rate.
    const tree = renderSheet([{ currency: "THB", rate: 700 }], null, "USD");
    // USD has no configured rate: the no-rate warning path applies, not the hint.
    selectCurrency(tree, "$ USD");
    expect(tree.root.findByProps({ testID: "external-rate-warning" })).toBeTruthy();
    expect(queryHint(tree)).toBeNull();
  });
});
