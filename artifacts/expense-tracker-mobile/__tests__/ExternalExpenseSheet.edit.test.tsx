/**
 * Tests for the EDIT path of the external add/edit expense sheet
 * (components/ExternalExpenseSheet.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Editing money is the highest-risk flow in the external tracker: a silent
 * regression here corrupts a trip's planned/actual/remaining totals. The
 * create path is covered elsewhere (ExternalExpenseSheet.create.test.tsx), but
 * the edit submit path was not — so nothing guaranteed that opening the sheet
 * for an existing expense pre-fills its fields and saves an update payload with
 * the correct id, amount, currency/rate and activity association.
 *
 * Covered
 *   ✓ opening the sheet for an existing expense pre-fills every field
 *   ✓ editing amount + currency + activity submits an UPDATE (not a create)
 *     with the correct expense id and payload
 *   ✓ the edited kip total recomputes from the new amount × rate
 *   ✓ saving invalidates the trip + list caches and closes the sheet
 *   ✓ a blank category blocks the update and shows the validation alert
 *   ✓ a blank amount blocks the update and shows the validation alert
 *   ✓ a negative amount blocks the update and shows the validation alert
 *   ✓ a zero exchange rate blocks the update and shows the validation alert
 *   ✓ a negative exchange rate blocks the update and shows the validation alert
 *   ✓ a rejected update mutation surfaces the save-failed alert and keeps the
 *     sheet open (onClose is not called)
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
import { Image, Text } from "react-native";
import { ExternalExpenseSheet } from "../components/ExternalExpenseSheet";
import type {
  ExternalActivity,
  ExternalExchangeRate,
  ExternalExpense,
} from "@workspace/api-client-react";
// The component renders without a LanguageProvider, so it resolves to the Lao
// (default) string tree. Assert against that same source of truth rather than
// hardcoding the literals.
import { external as t } from "@/constants/strings";

// ── fixtures ──────────────────────────────────────────────────────────────────

const exchangeRates: ExternalExchangeRate[] = [
  { currency: "THB", rate: 600 },
  { currency: "USD", rate: 21_000 },
];

const activities: ExternalActivity[] = [
  { id: 101, tripId: 7, name: "Hotel", plannedAmount: 3_000_000, actualLak: 0 },
  { id: 102, tripId: 7, name: "Transport", plannedAmount: 500_000, actualLak: 0 },
];

const existingExpense: ExternalExpense = {
  id: 201,
  tripId: 7,
  activityId: 101,
  activityName: "Hotel",
  category: "Lodging",
  expenseDate: "2026-04-02",
  amountPaid: 5000,
  currency: "THB",
  exchangeRate: 600,
  amountLak: 3_000_000,
  remark: "First night",
  attachments: [],
};

const expenseWithAttachments: ExternalExpense = {
  ...existingExpense,
  attachments: [
    { id: 11, fileType: "image/jpeg", fileUrl: "https://store/receipt-1.jpg" },
    { id: 12, fileType: "image/png", fileUrl: "https://store/receipt-2.png" },
  ],
};

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function renderSheet(expense: ExternalExpense = existingExpense): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ExternalExpenseSheet
        visible
        tripId={7}
        exchangeRates={exchangeRates}
        activities={activities}
        expense={expense}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

function valueOf(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
}

function totalText(tree: ReactTestRenderer): string {
  const node = tree.root.findByProps({ testID: "external-amount-lak" });
  return ([] as unknown[])
    .concat(node.props.children as unknown[])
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

// Walks up from a matching <Text> label to the enclosing pressable that owns
// onPress, then fires it. Used for currency chips and activity chips, neither
// of which expose a testID.
function pressChip(tree: ReactTestRenderer, label: string) {
  const txt = tree.root
    .findAllByType(Text)
    .find((n) => joinChildren(n.props.children) === label);
  if (!txt) throw new Error(`chip not found: ${label}`);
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

// The per-thumbnail remove buttons expose no testID, but they are the only
// Pressables rendered with hitSlop={6} (the close button uses 8, the capture
// buttons none), so we can locate them unambiguously and in render order.
function removeButtons(tree: ReactTestRenderer) {
  return tree.root.findAll(
    (n) => n.props.hitSlop === 6 && typeof n.props.onPress === "function",
  );
}

function thumbnailUris(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAllByType(Image)
    .map((n) => (n.props.source as { uri: string }).uri);
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalExpenseSheet — edit", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("pre-fills every field from the existing expense", () => {
    const tree = renderSheet();

    expect(valueOf(tree, "external-input-category")).toBe("Lodging");
    expect(valueOf(tree, "external-input-date")).toBe("2026-04-02");
    expect(valueOf(tree, "external-input-amount")).toBe("5000");
    expect(valueOf(tree, "external-input-rate")).toBe("600");
    expect(valueOf(tree, "external-input-remark")).toBe("First night");
    // 5000 THB × 600 = 3,000,000 kip
    expect(totalText(tree)).toContain("3,000,000");
  });

  it("submits an UPDATE with the edited amount, currency, rate and activity", async () => {
    const tree = renderSheet();

    // Change activity Hotel → Transport, currency THB → USD (auto-fills rate
    // 21,000 from the trip's exchange rates) and the amount 5000 → 200.
    pressChip(tree, "Transport");
    pressChip(tree, "$ USD");
    typeText(tree, "external-input-amount", "200");

    // 200 USD × 21,000 = 4,200,000 kip recomputes live.
    expect(totalText(tree)).toContain("4,200,000");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense).toHaveBeenCalledWith({
      expenseId: 201,
      data: expect.objectContaining({
        category: "Lodging",
        amountPaid: 200,
        currency: "USD",
        exchangeRate: 21_000,
        activityId: 102,
        remark: "First night",
      }),
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["external-trip", 7] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["external-trips"] });
    expect(mockOnClose).toHaveBeenCalled();
  });

  it("blocks the update and alerts when the category is cleared", async () => {
    const tree = renderSheet();

    typeText(tree, "external-input-category", "");

    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.errorCategory);
    expect(mockUpdateExpense).not.toHaveBeenCalled();
    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("blocks the update and alerts when the amount is cleared", async () => {
    const tree = renderSheet();

    typeText(tree, "external-input-amount", "");

    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.errorAmount);
    expect(mockUpdateExpense).not.toHaveBeenCalled();
    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("blocks the update and alerts for a negative amount", async () => {
    // The amount input strips "-" on change, so a negative can only reach
    // state by pre-filling from a (corrupt) existing expense. Render with one
    // to exercise the `!(paid >= 0)` guard directly.
    const tree = renderSheet({
      ...existingExpense,
      amountPaid: -5,
      currency: "LAK",
      exchangeRate: 1,
    });

    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.errorAmount);
    expect(mockUpdateExpense).not.toHaveBeenCalled();
    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("blocks the update and alerts when the exchange rate is zero", async () => {
    const tree = renderSheet();

    // Existing expense is in THB so the rate field is shown; force it to zero.
    typeText(tree, "external-input-rate", "0");

    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.errorRate);
    expect(mockUpdateExpense).not.toHaveBeenCalled();
    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("blocks the update and alerts for a negative exchange rate", async () => {
    // Like amount, the rate input strips "-"; pre-fill a negative rate to
    // exercise the `!(rate > 0)` guard for negatives (not just zero).
    const tree = renderSheet({ ...existingExpense, exchangeRate: -5 });

    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.errorRate);
    expect(mockUpdateExpense).not.toHaveBeenCalled();
    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it("surfaces the save-failed alert and keeps the sheet open when the update rejects", async () => {
    mockUpdateExpense.mockRejectedValueOnce(new Error("network down"));
    const tree = renderSheet();

    // Submit a valid edit — validation passes, but the mutation fails.
    await pressAsync(tree, "external-save-expense");

    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.saveFailed);
    // A failed save must not invalidate caches or close the sheet.
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();
  });
});

/**
 * Receipt attachments are proof of spend. A regression in the edit path could
 * silently drop or duplicate them. These tests pin the attachment lifecycle:
 * the sheet pre-fills existing receipt thumbnails, lets the user remove some or
 * all of them, and submits an `attachments` payload that mirrors exactly what
 * is still shown — id stripped, down to fileType + fileUrl only.
 */
describe("ExternalExpenseSheet — edit attachments", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("pre-fills receipt thumbnails from the existing expense", () => {
    const tree = renderSheet(expenseWithAttachments);

    // Both stored receipts render as thumbnails, previewing the saved file URL.
    expect(thumbnailUris(tree)).toEqual([
      "https://store/receipt-1.jpg",
      "https://store/receipt-2.png",
    ]);
    expect(removeButtons(tree)).toHaveLength(2);
  });

  it("keeps every attachment when none are removed", async () => {
    const tree = renderSheet(expenseWithAttachments);

    await pressAsync(tree, "external-save-expense");

    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense).toHaveBeenCalledWith({
      expenseId: 201,
      data: expect.objectContaining({
        attachments: [
          { fileType: "image/jpeg", fileUrl: "https://store/receipt-1.jpg" },
          { fileType: "image/png", fileUrl: "https://store/receipt-2.png" },
        ],
      }),
    });
  });

  it("drops only the removed attachment, keeping the rest", async () => {
    const tree = renderSheet(expenseWithAttachments);

    // Remove the first receipt; the second must survive.
    act(() => {
      (removeButtons(tree)[0].props.onPress as () => void)();
    });

    expect(thumbnailUris(tree)).toEqual(["https://store/receipt-2.png"]);

    await pressAsync(tree, "external-save-expense");

    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense).toHaveBeenCalledWith({
      expenseId: 201,
      data: expect.objectContaining({
        attachments: [
          { fileType: "image/png", fileUrl: "https://store/receipt-2.png" },
        ],
      }),
    });
  });

  it("submits an empty array when all attachments are cleared", async () => {
    const tree = renderSheet(expenseWithAttachments);

    // Removing the first shifts the second into index 0, so removing index 0
    // twice clears both.
    act(() => {
      (removeButtons(tree)[0].props.onPress as () => void)();
    });
    act(() => {
      (removeButtons(tree)[0].props.onPress as () => void)();
    });

    expect(thumbnailUris(tree)).toEqual([]);
    expect(removeButtons(tree)).toHaveLength(0);

    await pressAsync(tree, "external-save-expense");

    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense).toHaveBeenCalledWith({
      expenseId: 201,
      data: expect.objectContaining({ attachments: [] }),
    });
  });
});
