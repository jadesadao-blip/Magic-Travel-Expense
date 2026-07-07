/**
 * Tests for PDF handling in ReceiptViewerModal (components/ReceiptViewerModal.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The receipt viewer originally rendered EVERY fetched blob as an <Image>, so a
 * PDF attachment showed a blank/broken image. The viewer now takes a `fileType`
 * prop: PDFs render an "open file" button (opened via a new tab on web, or the
 * OS share sheet on native) while images keep the full-screen <Image>.
 *
 * Covered
 *   ✓ image fileType renders the receipt image, not the PDF button
 *   ✓ PDF fileType renders the open-file button instead of an <Image>
 *   ✓ pressing the button on web opens the blob in a new tab
 */

const mockBlob = { size: 3, type: "application/pdf" };
let mockStorageResult: {
  data: unknown;
  isLoading: boolean;
  isError: boolean;
} = { data: mockBlob, isLoading: false, isError: false };

jest.mock("@workspace/api-client-react", () => ({
  useGetStorageObject: () => mockStorageResult,
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
}));

class FakeFileReader {
  onload: (() => void) | null = null;
  result: string | null = null;
  readAsDataURL() {
    this.result = "data:application/pdf;base64,QUJD";
    this.onload?.();
  }
}
(globalThis as Record<string, unknown>).FileReader = FakeFileReader;

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { ReceiptViewerModal } from "../components/ReceiptViewerModal";

function render(fileType: string | null): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ReceiptViewerModal
        objectPath="/objects/receipts/r1.pdf"
        fileType={fileType}
        onClose={jest.fn()}
      />,
    );
  });
  return tree;
}

describe("ReceiptViewerModal — PDF attachments", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStorageResult = { data: mockBlob, isLoading: false, isError: false };
  });

  it("renders the receipt image for image fileTypes", () => {
    const tree = render("image/jpeg");

    expect(tree.root.findAllByProps({ testID: "receipt-viewer-image" }).length)
      .toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "receipt-viewer-open-pdf" }))
      .toHaveLength(0);
  });

  it("renders an open-file button instead of an image for PDFs", () => {
    const tree = render("application/pdf");

    expect(tree.root.findAllByProps({ testID: "receipt-viewer-open-pdf" }).length)
      .toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ testID: "receipt-viewer-image" }))
      .toHaveLength(0);
  });

  it("opens the PDF blob in a new tab when the button is pressed (web)", async () => {
    const { Platform } = jest.requireActual<typeof import("react-native")>(
      "react-native",
    );
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, "OS", { value: "web", configurable: true });

    const openSpy = jest.fn();
    const createUrlSpy = jest.fn().mockReturnValue("blob:fake-url");
    (globalThis as Record<string, unknown>).window = Object.assign(
      (globalThis as { window?: object }).window ?? {},
      { open: openSpy },
    );
    const g = globalThis as { URL: typeof URL };
    const originalCreate = g.URL.createObjectURL;
    const originalRevoke = g.URL.revokeObjectURL;
    g.URL.createObjectURL = createUrlSpy;
    g.URL.revokeObjectURL = jest.fn();

    try {
      const tree = render("application/pdf");
      const btn = tree.root.findByProps({ testID: "receipt-viewer-open-pdf" });
      const onPress = btn.props.onPress as () => Promise<void>;
      await act(async () => {
        await onPress();
      });

      expect(createUrlSpy).toHaveBeenCalledWith(mockBlob);
      expect(openSpy).toHaveBeenCalledWith(
        "blob:fake-url",
        "_blank",
        "noopener,noreferrer",
      );
    } finally {
      g.URL.createObjectURL = originalCreate;
      g.URL.revokeObjectURL = originalRevoke;
      Object.defineProperty(Platform, "OS", {
        value: originalOS,
        configurable: true,
      });
    }
  });
});
