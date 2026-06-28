/**
 * Tests for the external add-expense sheet (components/ExternalExpenseSheet.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * This sheet is how external users log expenses against a trip. It computes the
 * kip-equivalent total from the foreign amount + rate, then creates the expense
 * and invalidates the trip caches. None of it was covered, so a regression
 * could silently break expense entry or the LAK conversion.
 *
 * Covered
 *   ✓ the kip total reflects amount × exchange rate
 *   ✓ saving creates the expense with the typed payload + trip id
 *   ✓ saving invalidates the trip + list caches and closes the sheet
 *   ✓ missing category blocks the create call (validation)
 *   ✓ a create failure alerts and keeps the sheet open (no caches invalidated)
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateExpense = jest.fn().mockResolvedValue({});
const mockUpdateExpense = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockOnClose = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useScanReceipt: () => ({ mutateAsync: jest.fn() }),
  useRequestUploadUrl: () => ({ mutateAsync: jest.fn() }),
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
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: false }),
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

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function renderSheet(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ExternalExpenseSheet
        visible
        tripId={7}
        exchangeRates={[{ currency: "THB", rate: 600 }]}
        activities={[]}
        expense={null}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

function totalText(tree: ReactTestRenderer): string {
  const node = tree.root.findByProps({ testID: "external-amount-lak" });
  const children = node.props.children as unknown[];
  return ([] as unknown[])
    .concat(children)
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join("");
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

async function pressAsync(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  await act(async () => {
    onPress();
    await flushPromises();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalExpenseSheet — create", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("computes the kip total from amount × exchange rate", () => {
    const tree = renderSheet();

    // Selecting THB auto-fills the rate (600) from the trip's exchange rates.
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");

    // 100 × 600 = 60,000 kip
    expect(totalText(tree)).toContain("60,000");
  });

  it("creates the expense with the typed payload and closes the sheet", async () => {
    const tree = renderSheet();

    typeText(tree, "external-input-category", "Taxi");
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    expect(mockCreateExpense).toHaveBeenCalledWith({
      tripId: 7,
      data: expect.objectContaining({
        category: "Taxi",
        amountPaid: 100,
        exchangeRate: 600,
        activityId: null,
      }),
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["external-trip", 7] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["external-trips"] });
    expect(mockOnClose).toHaveBeenCalled();
  });

  it("blocks the create call when the category is empty", async () => {
    const tree = renderSheet();

    typeText(tree, "external-input-amount", "100");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalled();
  });

  it("alerts and keeps the sheet open when the create request fails", async () => {
    mockCreateExpense.mockRejectedValueOnce(new Error("network"));
    const tree = renderSheet();

    typeText(tree, "external-input-category", "Taxi");
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    // The failure surfaces an alert…
    expect(mockShowAlert).toHaveBeenCalled();
    // …and the sheet is NOT optimistically closed and caches stay untouched,
    // so the user keeps their entry and can retry.
    expect(mockOnClose).not.toHaveBeenCalled();
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });
});
