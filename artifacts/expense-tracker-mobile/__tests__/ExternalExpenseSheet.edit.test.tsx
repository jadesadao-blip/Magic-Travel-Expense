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
const mockScanReceipt = jest.fn();
const mockRequestUpload = jest.fn();
const mockRequestCameraPermissions = jest.fn();
const mockLaunchCamera = jest.fn();
const mockLaunchImageLibrary = jest.fn();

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
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (path: string) => ["storage-object", path],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: (...a: unknown[]) => mockRequestCameraPermissions(...a),
  launchCameraAsync: (...a: unknown[]) => mockLaunchCamera(...a),
  launchImageLibraryAsync: (...a: unknown[]) => mockLaunchImageLibrary(...a),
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
  dayNumber: null,
  timeSlot: null,
  attachments: [],
  recordedBy: null,
  recordedByUser: null,
  paymentMethod: null,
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
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={exchangeRates}
        baseCurrency="LAK"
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

// Reads the `disabled` prop off the Save button — false means the sheet has
// settled out of any busy (uploading/scanning/saving) state.
function saveDisabled(tree: ReactTestRenderer): boolean {
  return Boolean(
    tree.root.findByProps({ testID: "external-save-expense" }).props.disabled,
  );
}

// ── tests ─────────────────────────────────────────────────────────────────────

/** Sets up fetch so the file-read leg and the PUT leg both succeed. */
function mockFetchOk() {
  (globalThis as { fetch: unknown }).fetch = jest
    .fn()
    .mockResolvedValueOnce({ blob: async () => ({ size: 512 }) })
    .mockResolvedValueOnce({ ok: true });
}

describe("ExternalExpenseSheet — edit", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequestCameraPermissions.mockResolvedValue({ granted: true });
    mockLaunchCamera.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://new-receipt.jpg", mimeType: "image/jpeg" }],
    });
    mockLaunchImageLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://gallery-pick.jpg", mimeType: "image/jpeg" }],
    });
    mockRequestUpload.mockResolvedValue({
      uploadURL: "https://storage/put",
      objectPath: "obj/new-upload.jpg",
    });
    mockScanReceipt.mockResolvedValue({});
  });

  it("pre-fills every field from the existing expense", () => {
    const tree = renderSheet();

    expect(valueOf(tree, "external-input-category")).toBe("Lodging");
    expect(valueOf(tree, "external-input-amount")).toBe("5,000");
    expect(valueOf(tree, "external-input-rate")).toBe("600");
    // 5000 THB × 600 = 3,000,000 kip
    expect(totalText(tree)).toContain("3,000,000");
  });

  it("submits an UPDATE with the edited amount, currency and rate", async () => {
    const tree = renderSheet();

    // Change currency THB → USD (auto-fills rate 21,000 from the trip's
    // exchange rates) and the amount 5000 → 200.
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
        activityId: null,
        // The Description field is seeded from the saved remark in edit mode
        // and submitted back, so editing other fields preserves it.
        remark: "First night",
        dayNumber: 1,
        timeSlot: null,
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

  it("warns and blocks the update when the expense's currency rate was removed", async () => {
    // The expense is in THB, but the trip's rate list no longer carries THB
    // (the owner removed it). Opening it for edit must surface the inline
    // warning and block save until a real rate is re-entered — never keep the
    // now-unvalidated saved rate or fall back to a silent 1:1.
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ExternalExpenseSheet
          visible
          tripId={7}
          tripStartDate="2026-01-01"
          tripEndDate="2026-01-05"
          exchangeRates={[{ currency: "USD", rate: 21_000 }]}
          baseCurrency="LAK"
          expense={existingExpense}
          onClose={mockOnClose}
        />,
      );
    });

    // The inline warning is shown on open.
    expect(
      tree.root.findByProps({ testID: "external-rate-warning" }),
    ).toBeTruthy();

    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.noRateWarning("THB"));
    expect(mockUpdateExpense).not.toHaveBeenCalled();
    expect(mockOnClose).not.toHaveBeenCalled();

    // Re-entering a rate by hand clears the warning and lets the update through.
    typeText(tree, "external-input-rate", "650");
    expect(
      tree.root.findAllByProps({ testID: "external-rate-warning" }),
    ).toHaveLength(0);

    await pressAsync(tree, "external-save-expense");

    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense).toHaveBeenCalledWith({
      expenseId: 201,
      data: expect.objectContaining({ currency: "THB", exchangeRate: 650 }),
    });
  });

  it("clears the warning and updates the rate when the user switches to a currency that has a valid rate", async () => {
    // The expense is in THB, but the trip no longer carries a THB rate → the
    // warning is shown on open (same setup as the test above).
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ExternalExpenseSheet
          visible
          tripId={7}
          tripStartDate="2026-01-01"
          tripEndDate="2026-01-05"
          exchangeRates={[{ currency: "USD", rate: 21_000 }]}
          baseCurrency="LAK"
          expense={existingExpense}
          onClose={mockOnClose}
        />,
      );
    });

    // Confirm the warning is present before we act.
    expect(
      tree.root.findByProps({ testID: "external-rate-warning" }),
    ).toBeTruthy();

    // Switch to USD — it has a valid rate in the trip's exchange-rate list.
    pressChip(tree, "$ USD");

    // The warning must be gone immediately.
    expect(
      tree.root.findAllByProps({ testID: "external-rate-warning" }),
    ).toHaveLength(0);

    // The rate field must show the USD rate (21 000).
    expect(valueOf(tree, "external-input-rate")).toBe("21000");

    // Save must succeed (no validation alert, mutation called once, sheet closes).
    await pressAsync(tree, "external-save-expense");

    expect(mockShowAlert).not.toHaveBeenCalled();
    expect(mockUpdateExpense).toHaveBeenCalledTimes(1);
    expect(mockUpdateExpense).toHaveBeenCalledWith({
      expenseId: 201,
      data: expect.objectContaining({ currency: "USD", exchangeRate: 21_000 }),
    });
    expect(mockOnClose).toHaveBeenCalled();
  });

  it("does not warn when editing an expense whose currency rate still exists", () => {
    // existingExpense is THB and the default exchangeRates fixture carries THB,
    // so no warning should appear on open.
    const tree = renderSheet();

    expect(
      tree.root.findAllByProps({ testID: "external-rate-warning" }),
    ).toHaveLength(0);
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

  // ── scan-guard tests (wasEmpty) ─────────────────────────────────────────────
  //
  // uploadAsset evaluates `wasEmpty = attachments.length === 0` BEFORE
  // appending the new file. In edit mode the attachment list is pre-seeded
  // with the expense's existing receipts, so wasEmpty is false and runScan
  // is intentionally skipped — preventing OCR from overwriting fields the
  // user has already reviewed and potentially edited. When an edited expense
  // has no prior attachments wasEmpty is true and scan fires normally.

  it("suppresses auto-scan when the expense already has attachments (wasEmpty guard)", async () => {
    // expenseWithAttachments has 2 existing receipts, so attachments.length
    // will be 2 when uploadAsset runs → wasEmpty = false → scan skipped.
    mockFetchOk();
    mockScanReceipt.mockResolvedValue({ amount: 9999, currency: "usd" });

    const tree = renderSheet(expenseWithAttachments);

    await pressAsync(tree, "external-scan-receipt");

    // The upload completed (a third thumbnail was appended)…
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    // …but the scan step must have been entirely skipped.
    expect(mockScanReceipt).not.toHaveBeenCalled();
    // The form fields must be unchanged (not overwritten by the would-be scan).
    expect(valueOf(tree, "external-input-amount")).toBe("5,000");
    expect(valueOf(tree, "external-input-rate")).toBe("600");
  });

  it("fires auto-scan when the expense has no prior attachments (wasEmpty guard)", async () => {
    // existingExpense has attachments:[] so wasEmpty = true after the first
    // upload, which triggers runScan just as the create flow does.
    mockFetchOk();
    mockScanReceipt.mockResolvedValue({ amount: 200, currency: "thb", date: "2026-03-25" });

    const tree = renderSheet(existingExpense);

    await pressAsync(tree, "external-scan-receipt");

    // Both upload and scan must have been called…
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    expect(mockScanReceipt).toHaveBeenCalledTimes(1);
    // …but the seeded (saved) amount is never clobbered by the scan — in edit
    // mode the amount field is already filled, so the prefill guard keeps it.
    expect(valueOf(tree, "external-input-amount")).toBe("5,000");
    // THB has a configured trip rate (600), so the rate stays derived.
    expect(valueOf(tree, "external-input-rate")).toBe("600");
  });

  // ── gallery scan-guard tests ────────────────────────────────────────────────
  //
  // openGallery always passes doScan=false to uploadAsset, so scanReceipt must
  // never be called regardless of wasEmpty. These two tests lock that contract:
  // a refactor that accidentally flips gallery to doScan=true would break them.

  it("never calls scanReceipt on gallery upload when the expense already has attachments", async () => {
    // expenseWithAttachments has 2 existing receipts → wasEmpty=false.
    // Even if doScan were somehow true, wasEmpty would suppress it; but the
    // real guarantee is doScan=false, so we assert scan stays silent in
    // the has-attachments case too.
    mockFetchOk();

    const tree = renderSheet(expenseWithAttachments);

    await pressAsync(tree, "external-attach-file");

    // The upload completed successfully…
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    // …but scanReceipt must never have been called.
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("never calls scanReceipt on gallery upload when the expense has no prior attachments", async () => {
    // existingExpense has attachments:[] → wasEmpty=true after the upload,
    // which would trigger runScan on the camera path. For gallery (doScan=false)
    // scan must be skipped even though wasEmpty is true.
    mockFetchOk();

    const tree = renderSheet(existingExpense);

    await pressAsync(tree, "external-attach-file");

    // The upload completed successfully…
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    // …but scanReceipt must never have been called, regardless of wasEmpty.
    expect(mockScanReceipt).not.toHaveBeenCalled();
    // Form fields must be unchanged (no phantom scan overwrote them).
    expect(valueOf(tree, "external-input-amount")).toBe("5,000");
    expect(valueOf(tree, "external-input-rate")).toBe("600");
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

/**
 * Receipt upload and scan failures must never fail silently in edit mode.
 * These tests verify that:
 *   • a failed upload shows the uploadFailed alert and does NOT add to the
 *     pre-existing attachment list
 *   • a failed scan shows the scanFailed alert and leaves the pre-filled
 *     form fields (category, amount, date) exactly as they were
 *   • attempting to attach a file when the sheet already holds MAX_ATTACHMENTS
 *     shows the maxAttachments alert and never reaches the upload-URL request
 */
describe("ExternalExpenseSheet — edit receipt upload/scan failures", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Sensible defaults for each test; individual tests override as needed.
    mockRequestCameraPermissions.mockResolvedValue({ granted: true });
    mockLaunchCamera.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://receipt.jpg", mimeType: "image/jpeg" }],
    });
    mockLaunchImageLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://gallery.jpg", mimeType: "image/jpeg" }],
    });
    mockRequestUpload.mockResolvedValue({
      uploadURL: "https://storage/put",
      objectPath: "obj/uploaded.jpg",
    });
    mockScanReceipt.mockResolvedValue({});
  });

  // Mocks global fetch so uploadAsset can read the local file and PUT to the
  // signed URL without hitting the network.
  function mockFetchOk() {
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockResolvedValueOnce({ blob: async () => ({ size: 512 }) })
      .mockResolvedValueOnce({ ok: true });
  }

  it("shows uploadFailed alert and does not add an attachment when the upload rejects", async () => {
    // Make the very first fetch (reading the local file) reject so uploadAsset
    // falls straight into its catch block before touching the attachment list.
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockRejectedValue(new Error("network"));

    // existingExpense has no attachments; confirm none appear after the failure.
    const tree = renderSheet(existingExpense);

    await pressAsync(tree, "external-attach-file");

    // The failure surfaces the upload-failed alert…
    expect(mockShowAlert).toHaveBeenCalledWith(t.uploadFailed);
    // …no upload URL is ever requested…
    expect(mockRequestUpload).not.toHaveBeenCalled();
    // …the attachment list remains empty (no phantom attachment added)…
    expect(thumbnailUris(tree)).toHaveLength(0);
    expect(removeButtons(tree)).toHaveLength(0);
    // …and the busy/uploading state is cleared so Save is usable again.
    expect(saveDisabled(tree)).toBe(false);
  });

  it("shows scanFailed alert and leaves pre-filled fields untouched when the scan rejects", async () => {
    // Upload succeeds (camera path scans the first attachment automatically)
    // but the scan request rejects, exercising runScan's catch + finally.
    mockFetchOk();
    mockScanReceipt.mockRejectedValueOnce(new Error("scan boom"));

    // existingExpense pre-fills: category="Lodging", amount=5000, date="2026-04-02"
    const tree = renderSheet(existingExpense);

    await pressAsync(tree, "external-scan-receipt");

    // The upload went through and the scan was attempted…
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    expect(mockScanReceipt).toHaveBeenCalledTimes(1);
    // …the failure surfaces the scan-failed alert…
    expect(mockShowAlert).toHaveBeenCalledWith(t.scanFailed);
    // …but the pre-filled fields are NOT overwritten by scan results…
    expect(valueOf(tree, "external-input-category")).toBe("Lodging");
    expect(valueOf(tree, "external-input-amount")).toBe("5,000");
    // …and the scanning state is cleared so Save is usable again.
    expect(saveDisabled(tree)).toBe(false);
  });

  it("shows maxAttachments alert and never requests an upload when already at the limit", async () => {
    // Build an expense already at the MAX_ATTACHMENTS (5) ceiling.
    const atLimit: ExternalExpense = {
      ...existingExpense,
      attachments: Array.from({ length: 5 }, (_, i) => ({
        id: 100 + i,
        fileType: "image/jpeg",
        fileUrl: `https://store/receipt-${i}.jpg`,
      })),
    };
    const tree = renderSheet(atLimit);

    await pressAsync(tree, "external-attach-file");

    expect(mockShowAlert).toHaveBeenCalledWith(t.maxAttachments(5));
    // The guard fires before any upload work starts.
    expect(mockRequestUpload).not.toHaveBeenCalled();
    expect(mockScanReceipt).not.toHaveBeenCalled();
    // Attachment count stays at 5; nothing was added or removed.
    expect(thumbnailUris(tree)).toHaveLength(5);
  });
});
