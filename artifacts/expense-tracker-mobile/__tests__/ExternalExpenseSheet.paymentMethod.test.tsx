/**
 * Tests for the Cash vs Credit-card payment choice in the external add-expense
 * sheet (components/ExternalExpenseSheet.tsx), mirroring the web
 * ExternalExpenseModal behavior.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Plans with a credit card let travelers record card spending. Card charges
 * always settle in the plan's base currency, so picking Credit must lock the
 * currency selection to it — otherwise a card expense could be recorded in the
 * wrong currency and corrupt the trip totals. Plans WITHOUT a card must keep
 * the pinned form shape (no payment chips, no paymentMethod in the payload).
 *
 * Covered
 *   ✓ no payment chips when the plan has no credit card
 *   ✓ the payload omits paymentMethod when the plan has no credit card
 *   ✓ chips render when the plan has a card; Cash is the default
 *   ✓ saving with Cash selected sends paymentMethod: "CASH"
 *   ✓ picking Credit locks the currency to the plan's base currency
 *     (picker replaced by the locked read-only value) and applies its rate
 *   ✓ the kip total reflects the base-currency rate after the credit lock
 *   ✓ saving with Credit sends paymentMethod: "CREDIT_CARD" + base currency
 *   ✓ switching back to Cash restores the currency picker
 *   ✓ edit mode seeds Credit + locked currency from a CREDIT_CARD expense
 *   ✓ edit mode treats a legacy null paymentMethod as Cash (picker usable)
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateExpense = jest.fn().mockResolvedValue({});
const mockUpdateExpense = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockOnClose = jest.fn();
const mockRequestUpload = jest.fn();
const mockScanReceipt = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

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

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import { ExternalExpenseSheet } from "../components/ExternalExpenseSheet";
import type {
  ExternalExchangeRate,
  ExternalExpense,
} from "@workspace/api-client-react";

// ── fixtures ──────────────────────────────────────────────────────────────────

// A foreign-base plan: base USD with a configured rate, plus a THB rate, so
// the credit lock has a real rate to apply and Cash mode has a picker to show.
const exchangeRates: ExternalExchangeRate[] = [
  { currency: "USD", rate: 21_000 },
  { currency: "THB", rate: 600 },
];

const creditExpense: ExternalExpense = {
  id: 301,
  tripId: 7,
  activityId: null,
  activityName: null,
  category: "Lodging",
  expenseDate: "2026-01-02",
  amountPaid: 40,
  currency: "USD",
  exchangeRate: 21_000,
  amountLak: 840_000,
  remark: null,
  dayNumber: 2,
  timeSlot: null,
  attachments: [],
  recordedBy: null,
  recordedByUser: null,
  paymentMethod: "CREDIT_CARD",
};

const legacyCashExpense: ExternalExpense = {
  ...creditExpense,
  id: 302,
  paymentMethod: null,
};

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function renderSheet(opts?: {
  hasCreditCard?: boolean;
  expense?: ExternalExpense | null;
  baseCurrency?: string;
}): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ExternalExpenseSheet
        visible
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={exchangeRates}
        baseCurrency={opts?.baseCurrency ?? "USD"}
        hasCreditCard={opts?.hasCreditCard}
        expense={opts?.expense ?? null}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

function has(tree: ReactTestRenderer, testID: string): boolean {
  return tree.root.findAllByProps({ testID }).length > 0;
}

function joinChildren(children: unknown): string {
  return ([] as unknown[])
    .concat(children as unknown[])
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join("");
}

// Selects a currency chip by its visible "<symbol> <code>" label by walking up
// from the matching <Text> to the enclosing pressable that owns onPress.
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

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID }).props
    .onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

function inputValue(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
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

function totalText(tree: ReactTestRenderer): string {
  const node = tree.root.findByProps({ testID: "external-amount-lak" });
  return joinChildren(node.props.children);
}

// Reads the visible text inside the locked read-only currency row. The row's
// props.children are React elements (not strings), so the string content must
// be collected from the rendered <Text> nodes within it.
function lockedCurrencyText(tree: ReactTestRenderer): string {
  const locked = tree.root.findByProps({ testID: "external-currency-locked" });
  return locked
    .findAllByType(Text)
    .map((n) => joinChildren(n.props.children))
    .join("");
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalExpenseSheet — payment method (Cash vs Credit card)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders no payment chips when the plan has no credit card", () => {
    const tree = renderSheet({ hasCreditCard: false });

    expect(has(tree, "chip-pay-cash")).toBe(false);
    expect(has(tree, "chip-pay-credit")).toBe(false);
    // The currency picker stays a picker (never the locked read-only value).
    expect(has(tree, "external-currency-locked")).toBe(false);
  });

  it("omits paymentMethod from the payload when the plan has no credit card", async () => {
    const tree = renderSheet({ hasCreditCard: false });

    typeText(tree, "external-input-category", "Taxi");
    typeText(tree, "external-input-amount", "10");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    const payload = mockCreateExpense.mock.calls[0][0].data;
    expect("paymentMethod" in payload).toBe(false);
  });

  it("shows the chips with Cash as the default when the plan has a card", async () => {
    const tree = renderSheet({ hasCreditCard: true });

    expect(has(tree, "chip-pay-cash")).toBe(true);
    expect(has(tree, "chip-pay-credit")).toBe(true);
    // Cash is the default, so the currency picker is still interactive.
    expect(has(tree, "external-currency-locked")).toBe(false);

    typeText(tree, "external-input-category", "Taxi");
    typeText(tree, "external-input-amount", "10");
    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    expect(mockCreateExpense.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ paymentMethod: "CASH" }),
    );
  });

  it("locks the currency to the plan's base currency when Credit is picked", () => {
    const tree = renderSheet({ hasCreditCard: true });

    // Move off the base currency first (Cash mode allows any offered currency).
    selectCurrency(tree, "฿ THB");
    expect(inputValue(tree, "external-input-rate")).toBe("600");

    press(tree, "chip-pay-credit");

    // The picker is replaced by the locked read-only base-currency value…
    expect(lockedCurrencyText(tree)).toContain("USD");
    // …and the base currency's configured rate is re-applied.
    expect(inputValue(tree, "external-input-rate")).toBe("21000");
  });

  it("reflects the base-currency rate in the kip total after the credit lock", () => {
    const tree = renderSheet({ hasCreditCard: true });

    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "10");
    // THB: 10 × 600 = 6,000 kip
    expect(totalText(tree)).toContain("6,000");

    press(tree, "chip-pay-credit");

    // Locked back to USD: 10 × 21,000 = 210,000 kip
    expect(totalText(tree)).toContain("210,000");
  });

  it("saves a credit expense with paymentMethod CREDIT_CARD in the base currency", async () => {
    const tree = renderSheet({ hasCreditCard: true });

    selectCurrency(tree, "฿ THB");
    press(tree, "chip-pay-credit");

    typeText(tree, "external-input-category", "Hotel");
    typeText(tree, "external-input-amount", "40");
    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    expect(mockCreateExpense.mock.calls[0][0].data).toEqual(
      expect.objectContaining({
        paymentMethod: "CREDIT_CARD",
        currency: "USD",
        exchangeRate: 21_000,
        amountPaid: 40,
      }),
    );
  });

  it("restores the currency picker when switching back to Cash", () => {
    const tree = renderSheet({ hasCreditCard: true });

    press(tree, "chip-pay-credit");
    expect(has(tree, "external-currency-locked")).toBe(true);

    press(tree, "chip-pay-cash");
    expect(has(tree, "external-currency-locked")).toBe(false);

    // The picker is fully usable again — switching to THB re-applies its rate.
    selectCurrency(tree, "฿ THB");
    expect(inputValue(tree, "external-input-rate")).toBe("600");
  });

  it("seeds Credit + the locked currency when editing a CREDIT_CARD expense", async () => {
    const tree = renderSheet({ hasCreditCard: true, expense: creditExpense });

    // The saved payment method locks the currency straight away…
    expect(lockedCurrencyText(tree)).toContain("USD");

    // …and saving keeps CREDIT_CARD without the user touching the chips.
    await pressAsync(tree, "external-save-expense");
    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ paymentMethod: "CREDIT_CARD", currency: "USD" }),
    );
  });

  it("treats a legacy null paymentMethod as Cash when editing", async () => {
    const tree = renderSheet({ hasCreditCard: true, expense: legacyCashExpense });

    // Legacy expenses count as Cash: the picker is interactive, not locked.
    expect(has(tree, "external-currency-locked")).toBe(false);

    await pressAsync(tree, "external-save-expense");
    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ paymentMethod: "CASH" }),
    );
  });
});
