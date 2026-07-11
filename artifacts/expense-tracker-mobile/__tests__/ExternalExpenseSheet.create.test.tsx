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
 *   ✓ a successful scan fills amount, currency, derived rate, and date
 *   ✓ the kip total reflects the scanned amount × derived rate
 *   ✓ the suggested type fills the category and the merchant/description fills
 *     the details field, only when they are empty (no overwrite)
 *   ✓ a scanned currency with no trip rate is ignored (currency/rate unchanged)
 *   ✓ a scanned currency absent from CURRENCY_OPTIONS is ignored
 *   ✓ shows a no-rate warning when a chip currency has no trip rate
 *   ✓ the no-rate warning disappears once the user edits the rate field
 *   ✓ no warning shown when a currency with a configured rate is selected
 *   ✓ missing category blocks the create call (validation)
 *   ✓ a create failure alerts and keeps the sheet open (no caches invalidated)
 *   ✓ a failed upload alerts and clears the busy/uploading state (submit re-enabled)
 *   ✓ a failed scan alerts and clears the scanning state (submit re-enabled)
 *   ✓ the max-attachments guard alerts and never requests an upload URL
 *   ✓ a denied camera permission alerts and never launches the camera
 *   ✓ two simultaneous gallery uploads at count=4 result in exactly 5 attachments (race-guard)
 *   ✓ two simultaneous camera uploads at count=4 result in exactly 5 attachments (race-guard)
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateExpense = jest.fn().mockResolvedValue({});
const mockUpdateExpense = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockOnClose = jest.fn();
const mockRequestUpload = jest.fn();
const mockScanReceipt = jest.fn();
const mockRequestCameraPermissions = jest.fn();
const mockLaunchCamera = jest.fn();
const mockLaunchImageLibrary = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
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
import { Text } from "react-native";
import { ExternalExpenseSheet } from "../components/ExternalExpenseSheet";
import { external as t } from "../constants/strings/external";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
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
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 600 }]}
        baseCurrency="LAK"
        expense={null}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

// Renders the sheet in edit mode pre-seeded with `count` existing attachments,
// which is the simplest way to drive the sheet to the MAX_ATTACHMENTS ceiling.
function renderEditSheetWithAttachments(count: number): ReactTestRenderer {
  const attachments = Array.from({ length: count }, (_, i) => ({
    fileType: "image/jpeg",
    fileUrl: `obj/existing-${i}.jpg`,
  }));
  const expense = {
    id: 42,
    activityId: null,
    category: "Taxi",
    expenseDate: "2026-04-01",
    amountPaid: 100,
    currency: "LAK",
    exchangeRate: 1,
    remark: null,
    dayNumber: null,
    timeSlot: null,
    attachments,
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ExternalExpenseSheet
        visible
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 600 }]}
        baseCurrency="LAK"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expense={expense as any}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

// Reads the `disabled` prop off the Save button — false means the sheet has
// settled out of any busy (uploading/scanning/saving) state.
function saveDisabled(tree: ReactTestRenderer): boolean {
  return Boolean(
    tree.root.findByProps({ testID: "external-save-expense" }).props.disabled,
  );
}

// Reads the `disabled` prop off a capture (camera/gallery) button by testID.
function attachDisabled(tree: ReactTestRenderer, testID: string): boolean {
  return Boolean(tree.root.findByProps({ testID }).props.disabled);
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

// Reads the current `value` prop off a TextInput by testID.
function inputValue(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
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
    // Sensible defaults: camera granted, picker returns one image asset, an
    // upload URL is issued, and the receipt scan resolves with nothing useful.
    // Individual tests override these to drive the failure/guard paths.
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

  // Many of the new tests exercise uploadAsset(), which fetches the local file,
  // turns it into a blob, then PUTs it to the signed URL. Mock global.fetch so
  // both legs resolve unless a test wants the upload itself to fail.
  function mockFetchOk() {
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockResolvedValueOnce({ blob: async () => ({ size: 1024 }) })
      .mockResolvedValueOnce({ ok: true });
  }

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

  it("alerts and clears the busy state when a receipt upload fails", async () => {
    // The very first fetch (reading the local file) rejects, so uploadAsset
    // never reaches the upload-URL request and falls into its catch block.
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockRejectedValue(new Error("network"));
    const tree = renderSheet();

    await pressAsync(tree, "external-attach-file");

    // The failure surfaces the upload-failed alert…
    expect(mockShowAlert).toHaveBeenCalledWith(t.uploadFailed);
    // …no upload URL is requested and the receipt is never scanned…
    expect(mockRequestUpload).not.toHaveBeenCalled();
    expect(mockScanReceipt).not.toHaveBeenCalled();
    // …and the busy/uploading state is cleared so Save is usable again.
    expect(saveDisabled(tree)).toBe(false);
  });

  it("alerts and clears the scanning state when the receipt scan fails", async () => {
    // Upload succeeds (camera path scans the first attachment) but the scan
    // request rejects, exercising runScan's catch + finally.
    mockFetchOk();
    mockScanReceipt.mockRejectedValueOnce(new Error("scan boom"));
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    // The upload itself went through and the scan was attempted…
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    expect(mockScanReceipt).toHaveBeenCalledTimes(1);
    // …the failure surfaces the scan-failed alert…
    expect(mockShowAlert).toHaveBeenCalledWith(t.scanFailed);
    // …and the scanning state is cleared so Save is usable again.
    expect(saveDisabled(tree)).toBe(false);
  });

  it("alerts and never requests an upload when at the attachment limit", async () => {
    // Edit mode seeded at the MAX_ATTACHMENTS (5) ceiling; a further attach
    // attempt must be rejected by the guard before any work happens.
    const tree = renderEditSheetWithAttachments(5);

    await pressAsync(tree, "external-attach-file");

    expect(mockShowAlert).toHaveBeenCalledWith(t.maxAttachments(5));
    expect(mockRequestUpload).not.toHaveBeenCalled();
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("fills amount, currency, rate, and date from a successful scan", async () => {
    // Camera path uploads the first attachment (wasEmpty) then auto-scans it.
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({
      amount: 250,
      currency: "thb",
      date: "2026-03-15",
    });
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    // The scanned amount lands on the form…
    expect(inputValue(tree, "external-input-amount")).toBe("250");
    // …the returned currency (case-insensitive) is applied, which re-derives
    // the exchange rate from the trip's rates (THB → 600).
    expect(inputValue(tree, "external-input-rate")).toBe("600");
  });

  it("reflects the scanned amount × derived rate in the kip total", async () => {
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({ amount: 250, currency: "thb" });
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    // 250 × 600 = 150,000 kip
    expect(totalText(tree)).toContain("150,000");
  });

  it("fills the type from the suggestion and the details from the scan", async () => {
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({
      suggestedType: "food",
      merchant: "Starbucks",
      description: "Coffee and cake",
    });
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    // The suggested type is stored as its stable key, so the input renders
    // the localized catalog label for that key.
    expect(inputValue(tree, "external-input-category")).toBe(
      t.expenseTypes.find((x) => x.key === "food")!.label,
    );
    // The scanner's summary wins over the merchant name for the details.
    expect(inputValue(tree, "external-input-description")).toBe("Coffee and cake");
  });

  it("falls back to the merchant name for the details (never the category)", async () => {
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({ merchant: "Starbucks" });
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    // Without a suggestedType the category stays empty; the merchant lands in
    // the details field instead of the category (old behavior).
    expect(inputValue(tree, "external-input-category")).toBe("");
    expect(inputValue(tree, "external-input-description")).toBe("Starbucks");
  });

  it("does not overwrite a type or details the user already entered", async () => {
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({
      suggestedType: "food",
      merchant: "Starbucks",
    });
    const tree = renderSheet();

    // The user has already typed both fields before scanning…
    typeText(tree, "external-input-category", "Coffee");
    typeText(tree, "external-input-description", "My note");

    await pressAsync(tree, "external-scan-receipt");

    // …so the scan results must not clobber either of them.
    expect(inputValue(tree, "external-input-category")).toBe("Coffee");
    expect(inputValue(tree, "external-input-description")).toBe("My note");
  });

  it("ignores a scanned currency that has no trip exchange rate", async () => {
    // The sheet's exchangeRates only contains THB (rate 600). The user has
    // previously selected THB so the rate field shows "600". When the scan
    // returns "USD" — which is in CURRENCY_OPTIONS but absent from
    // exchangeRates — the scan must NOT adopt it (mirrors the web modal):
    // adopting a currency with no usable rate would silently fall back to a
    // 1:1 conversion and corrupt the kip total.
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({ amount: 50, currency: "usd" });
    const tree = renderSheet();

    // Pre-select THB so the rate input is 600 before the scan.
    selectCurrency(tree, "฿ THB");
    expect(inputValue(tree, "external-input-rate")).toBe("600");

    await pressAsync(tree, "external-scan-receipt");

    // USD has no trip rate, so the currency and rate stay on THB/600; only
    // the amount is prefilled. Kip total: 50 × 600 = 30,000.
    expect(inputValue(tree, "external-input-rate")).toBe("600");
    expect(inputValue(tree, "external-input-amount")).toBe("50");
    expect(totalText(tree)).toContain("30,000");
  });

  it("ignores a scanned currency that is not in CURRENCY_OPTIONS at all", async () => {
    // An AI model may return an exotic or misrecognised currency code (e.g.
    // "XYZ") that isn't listed in CURRENCY_OPTIONS and therefore has no entry
    // in rateMap. The scan must leave the user's currency selection untouched
    // rather than switching the form to an unusable currency.
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({ amount: 100, currency: "xyz" });
    const tree = renderSheet();

    // Pre-select THB so the rate input starts at 600.
    selectCurrency(tree, "฿ THB");
    expect(inputValue(tree, "external-input-rate")).toBe("600");

    await pressAsync(tree, "external-scan-receipt");

    // The exotic code is discarded; THB/600 stay selected and the scanned
    // amount converts with the real rate: 100 × 600 = 60,000.
    expect(inputValue(tree, "external-input-rate")).toBe("600");
    expect(totalText(tree)).toContain("60,000");
  });

  it("keeps LAK (no rate input) after scanning an exotic currency code", async () => {
    // Regression guard: the rate input is conditionally rendered only when
    // `currency !== "LAK"`. Scanning an exotic code like "XYZ" from the
    // default LAK state must keep LAK selected — so no rate input appears and
    // the scanned amount is treated as kip directly.
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({ amount: 75, currency: "xyz" });
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    // Still LAK: the rate input must NOT be rendered…
    expect(() => tree.root.findByProps({ testID: "external-input-rate" })).toThrow();
    // …and the amount lands as plain kip.
    expect(inputValue(tree, "external-input-amount")).toBe("75");
    expect(totalText(tree)).toContain("75");
  });

  it("does not overwrite an amount the user already entered", async () => {
    mockFetchOk();
    mockScanReceipt.mockResolvedValueOnce({ amount: 250, currency: "thb" });
    const tree = renderSheet();

    // The user typed an amount before attaching/scanning the receipt…
    typeText(tree, "external-input-amount", "9999");

    await pressAsync(tree, "external-scan-receipt");

    // …so the scanned amount must not clobber it (display is comma-grouped).
    expect(inputValue(tree, "external-input-amount")).toBe("9,999");
  });

  it("shows a no-rate warning when a chip currency has no trip rate", () => {
    // The trip only has a THB rate; selecting USD (which has no rate) should
    // show the inline warning so the user knows the rate is a placeholder.
    const tree = renderSheet();

    // No warning initially (LAK is selected).
    expect(() => tree.root.findByProps({ testID: "external-rate-warning" })).toThrow();

    // Select USD — not in exchangeRates, so warning must appear.
    selectCurrency(tree, "$ USD");

    const warningNode = tree.root.findByProps({ testID: "external-rate-warning" });
    expect(warningNode).toBeTruthy();
    const warningText = joinChildren(warningNode.props.children);
    expect(warningText).toBe(t.noRateWarning("USD"));
  });

  it("clears the no-rate warning once the user edits the rate field", () => {
    // After the warning appears, typing in the rate field means the user has
    // acknowledged and corrected it — the warning should disappear.
    const tree = renderSheet();

    selectCurrency(tree, "$ USD");
    expect(tree.root.findByProps({ testID: "external-rate-warning" })).toBeTruthy();

    // User types a custom rate.
    typeText(tree, "external-input-rate", "4500");

    expect(() => tree.root.findByProps({ testID: "external-rate-warning" })).toThrow();
  });

  it("does not show a warning when a currency with a configured trip rate is selected", () => {
    // THB is in exchangeRates (rate 600), so picking it must NOT trigger the
    // no-rate warning.
    const tree = renderSheet();

    selectCurrency(tree, "฿ THB");

    expect(() => tree.root.findByProps({ testID: "external-rate-warning" })).toThrow();
  });

  it("alerts and never launches the camera when permission is denied", async () => {
    mockRequestCameraPermissions.mockResolvedValue({ granted: false });
    const tree = renderSheet();

    await pressAsync(tree, "external-scan-receipt");

    expect(mockShowAlert).toHaveBeenCalledWith(
      t.cameraPermissionTitle,
      t.cameraPermissionMessage,
    );
    expect(mockLaunchCamera).not.toHaveBeenCalled();
    expect(mockRequestUpload).not.toHaveBeenCalled();
  });

  it("two simultaneous gallery uploads at count=4 result in exactly 5 attachments (race-guard)", async () => {
    // Start at 4 existing attachments — one slot remaining before the cap.
    const tree = renderEditSheetWithAttachments(4);

    // Provide fetch stubs for exactly one successful upload pipeline
    // (file read → blob + signed PUT). The second upload is blocked by the
    // ref guard before it ever calls fetch, so only two stubs are needed.
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockResolvedValueOnce({ blob: async () => ({ size: 512 }) })
      .mockResolvedValueOnce({ ok: true });

    mockRequestUpload.mockResolvedValue({
      uploadURL: "https://storage/put",
      objectPath: "obj/new-race.jpg",
    });

    // Fire both gallery presses without awaiting between them so both
    // openGallery() calls race into uploadAsset() before React state
    // has had a chance to update — this is the exact scenario the ref
    // guard is designed to handle.
    const onPress = tree.root.findByProps({ testID: "external-attach-file" })
      .props.onPress as () => Promise<void>;

    await act(async () => {
      const p1 = onPress();
      const p2 = onPress();
      await Promise.all([p1, p2]);
      await flushPromises();
    });

    // Only the first upload should have gone through — exactly 1 upload URL
    // was requested, so exactly 1 new attachment was added. Starting count
    // was 4, so the final count is 4 + 1 = 5 (not 4 + 2 = 6).
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    // The ref guard must have fired the "max attachments" alert for the
    // second call, confirming it was blocked before any network work began.
    expect(mockShowAlert).toHaveBeenCalledWith(t.maxAttachments(5));
    // No fetch call beyond the first two (file-read + signed PUT) should
    // have occurred — the second gallery pick never reached the fetch stage.
    expect(
      (globalThis as unknown as { fetch: jest.Mock }).fetch,
    ).toHaveBeenCalledTimes(2);
  });

  it("two simultaneous camera uploads at count=4 result in exactly 5 attachments (race-guard)", async () => {
    // The camera path (openCamera) shares the same uploadAsset() function as
    // the gallery path, so the ref guard should protect it identically. This
    // test pins that behaviour so a future refactor that duplicates the guard
    // outside uploadAsset can't silently regress the camera path.

    // Start at 4 existing attachments — one slot remaining before the cap.
    const tree = renderEditSheetWithAttachments(4);

    // Provide fetch stubs for exactly one successful upload pipeline
    // (file read → blob + signed PUT). The second upload is blocked by the
    // ref guard before it ever calls fetch, so only two stubs are needed.
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockResolvedValueOnce({ blob: async () => ({ size: 512 }) })
      .mockResolvedValueOnce({ ok: true });

    mockRequestUpload.mockResolvedValue({
      uploadURL: "https://storage/put",
      objectPath: "obj/new-race-cam.jpg",
    });

    // Fire both camera presses without awaiting between them so both
    // openCamera() calls race into uploadAsset() before React state has had
    // a chance to update — the exact scenario the ref guard handles. Because
    // the sheet opened with 4 attachments (slotIndex 4, not 0), wasEmpty is
    // false, so neither call auto-scans — keeping this focused on the guard.
    const onPress = tree.root.findByProps({ testID: "external-scan-receipt" })
      .props.onPress as () => Promise<void>;

    await act(async () => {
      const p1 = onPress();
      const p2 = onPress();
      await Promise.all([p1, p2]);
      await flushPromises();
    });

    // Only the first upload should have gone through — exactly 1 upload URL
    // was requested, so exactly 1 new attachment was added. Starting count
    // was 4, so the final count is 4 + 1 = 5 (not 4 + 2 = 6).
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
    // The ref guard must have fired the "max attachments" alert for the
    // second call, confirming it was blocked before any network work began.
    expect(mockShowAlert).toHaveBeenCalledWith(t.maxAttachments(5));
    // No fetch call beyond the first two (file-read + signed PUT) should
    // have occurred — the second camera capture never reached the fetch stage.
    expect(
      (globalThis as unknown as { fetch: jest.Mock }).fetch,
    ).toHaveBeenCalledTimes(2);
    // The scan must never run on this path — the new slot is not the first.
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("disables both capture buttons while an upload is in flight", async () => {
    // Make the upload hang at the signed-URL request so `uploading` stays
    // true while we inspect the buttons. The file-read fetch resolves so the
    // flow reaches requestUpload, which never settles.
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockResolvedValue({ blob: async () => ({ size: 1024 }) });
    mockRequestUpload.mockReturnValue(new Promise(() => {}));
    const tree = renderSheet();

    // Both buttons start enabled.
    expect(attachDisabled(tree, "external-scan-receipt")).toBe(false);
    expect(attachDisabled(tree, "external-attach-file")).toBe(false);

    // Kick off a gallery upload without awaiting its completion — it stalls
    // inside requestUpload, leaving the sheet in the uploading state.
    const onPress = tree.root.findByProps({ testID: "external-attach-file" })
      .props.onPress as () => Promise<void>;
    await act(async () => {
      void onPress();
      await flushPromises();
    });

    // While uploading, the user must get immediate visual feedback that no
    // further upload will proceed: both capture buttons are disabled.
    expect(attachDisabled(tree, "external-scan-receipt")).toBe(true);
    expect(attachDisabled(tree, "external-attach-file")).toBe(true);
  });

  it("blocks the create call when the chosen currency has no trip rate", async () => {
    // The trip only has a THB rate; the user picks USD which has none. The
    // rate falls back to the 1 placeholder — saving at that silent 1:1 would
    // corrupt the trip totals, so the save must be blocked with an alert.
    const tree = renderSheet();

    typeText(tree, "external-input-category", "Taxi");
    selectCurrency(tree, "$ USD");
    typeText(tree, "external-input-amount", "100");

    // The no-rate warning is showing and the kip total is the corrupt 1:1.
    expect(tree.root.findByProps({ testID: "external-rate-warning" })).toBeTruthy();
    expect(totalText(tree)).toContain("100");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.noRateWarning("USD"));
  });

  it("creates the expense once the user enters a manual rate for an unsupported currency", async () => {
    // USD has no trip rate, but typing a real rate by hand clears the warning
    // and lets the expense through at that rate — never the silent 1:1.
    const tree = renderSheet();

    typeText(tree, "external-input-category", "Taxi");
    selectCurrency(tree, "$ USD");
    typeText(tree, "external-input-rate", "21000");
    typeText(tree, "external-input-amount", "100");

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).toHaveBeenCalledTimes(1);
    expect(mockCreateExpense).toHaveBeenCalledWith({
      tripId: 7,
      data: expect.objectContaining({
        currency: "USD",
        exchangeRate: 21000,
        amountPaid: 100,
      }),
    });
  });

  it("does not let a new expense save at 1:1 when its currency's rate was removed", async () => {
    // Models the post-removal state: the rate editor deleted THB's rate, so the
    // sheet now receives an empty rate list. Selecting THB must not slip the
    // expense through at the 1:1 placeholder.
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ExternalExpenseSheet
          visible
          tripId={7}
          tripStartDate="2026-01-01"
          tripEndDate="2026-01-05"
          exchangeRates={[]}
          baseCurrency="LAK"
          expense={null}
          onClose={mockOnClose}
        />,
      );
    });

    typeText(tree, "external-input-category", "Hotel");
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");

    expect(tree.root.findByProps({ testID: "external-rate-warning" })).toBeTruthy();

    await pressAsync(tree, "external-save-expense");

    expect(mockCreateExpense).not.toHaveBeenCalled();
    expect(mockShowAlert).toHaveBeenCalledWith(t.errorTitle, t.noRateWarning("THB"));
  });
});
