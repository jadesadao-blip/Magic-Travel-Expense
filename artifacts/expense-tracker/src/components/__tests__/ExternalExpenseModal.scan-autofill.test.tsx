/**
 * Tests for the auto-scan prefill on the web external expense modal
 * (artifacts/expense-tracker/src/components/ExternalExpenseModal.tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * Attaching the FIRST receipt image auto-runs the OCR scan and prefills the
 * Type / Details / Amount fields — but only the ones the user has not already
 * filled in. This guards both directions:
 *   ✓ empty fields are prefilled from the scan (type, details, amount)
 *   ✓ fields the user already typed are NEVER overwritten by the scan
 *   ✓ the scan runs only for the first attachment (not on every upload)
 *
 * Mobile parity: artifacts/expense-tracker-mobile/__tests__/
 * ExternalExpenseSheet.create.test.tsx covers the same rules for the sheet.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("lucide-react", () => ({
  Camera: () => null,
  FileText: () => null,
  X: () => null,
  Save: () => null,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div data-testid="dialog-root">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: (props: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...props} />
  ),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
  }) => (
    <select
      data-testid="currency-select"
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => <option value={value}>{children}</option>,
}));

const mockToast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
}));

const mockScanReceipt = vi.fn();
const mockCreate = vi.fn();
const mockRequestUpload = vi
  .fn()
  .mockResolvedValue({ uploadURL: "https://upload.example/put", objectPath: "obj/a.png" });

vi.mock("@workspace/api-client-react", () => ({
  useScanReceipt: () => ({ mutateAsync: mockScanReceipt }),
  useRequestUploadUrl: () => ({ mutateAsync: mockRequestUpload }),
  useCreateExternalExpense: () => ({ mutateAsync: mockCreate, isPending: false }),
  useUpdateExternalExpense: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

import ExternalExpenseModal from "@/components/ExternalExpenseModal";

function renderModal() {
  return render(
    <ExternalExpenseModal
      tripId={7}
      tripStartDate="2026-01-01"
      tripEndDate="2026-01-05"
      exchangeRates={[]}
      baseCurrency="LAK"
      expense={null}
      open
      onOpenChange={vi.fn()}
    />,
  );
}

/** Attach one image file through the hidden multi-file input. */
function attachFile(container: HTMLElement, name = "receipt.png") {
  const input = container.querySelector<HTMLInputElement>(
    'input[type="file"][multiple]',
  );
  expect(input).not.toBeNull();
  const file = new File(["x"], name, { type: "image/png" });
  fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
}

describe("ExternalExpenseModal — auto-scan prefill", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequestUpload.mockResolvedValue({
      uploadURL: "https://upload.example/put",
      objectPath: "obj/a.png",
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true } as Response));
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
  });

  it("prefills type, details, and amount from the scan when they are empty", async () => {
    mockScanReceipt.mockResolvedValue({
      amount: 45000,
      suggestedType: "food",
      merchant: "Starbucks",
      description: "Coffee and cake",
    });
    mockCreate.mockResolvedValue({});
    const { container } = renderModal();

    attachFile(container);

    // The scan ran against the uploaded object…
    await waitFor(() => expect(mockScanReceipt).toHaveBeenCalledTimes(1));
    expect(mockScanReceipt).toHaveBeenCalledWith({
      data: { objectPath: "obj/a.png" },
    });

    // …and prefilled amount (comma-grouped) and details.
    await waitFor(() => {
      expect(screen.getByTestId("input-external-amount")).toHaveValue("45,000");
    });
    expect(screen.getByTestId("input-external-description")).toHaveValue(
      "Coffee and cake",
    );

    // The suggested type landed as the selected category: saving submits it.
    fireEvent.click(screen.getByTestId("button-external-save-expense"));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: "food",
          remark: "Coffee and cake",
          amountPaid: 45000,
        }),
      }),
    );
  });

  it("never overwrites an amount, details, or type the user already entered", async () => {
    mockScanReceipt.mockResolvedValue({
      amount: 250,
      suggestedType: "food",
      merchant: "Starbucks",
      description: "Coffee and cake",
    });
    mockCreate.mockResolvedValue({});
    const { container } = renderModal();

    // The user filled the form BEFORE attaching the receipt…
    fireEvent.click(screen.getByTestId("chip-type-transport"));
    fireEvent.change(screen.getByTestId("input-external-description"), {
      target: { value: "My note" },
    });
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "9999" },
    });

    attachFile(container);
    await waitFor(() => expect(mockScanReceipt).toHaveBeenCalledTimes(1));

    // …so the scan must not clobber any of it.
    expect(screen.getByTestId("input-external-amount")).toHaveValue("9,999");
    expect(screen.getByTestId("input-external-description")).toHaveValue(
      "My note",
    );
    fireEvent.click(screen.getByTestId("button-external-save-expense"));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: "transport",
          remark: "My note",
          amountPaid: 9999,
        }),
      }),
    );
  });

  it("scans only the first attachment, not subsequent ones", async () => {
    mockScanReceipt.mockResolvedValue({ amount: 100 });
    const { container } = renderModal();

    attachFile(container, "first.png");
    await waitFor(() => expect(mockScanReceipt).toHaveBeenCalledTimes(1));

    attachFile(container, "second.png");
    await waitFor(() => expect(mockRequestUpload).toHaveBeenCalledTimes(2));

    // Still exactly one scan — later uploads must not re-run OCR.
    expect(mockScanReceipt).toHaveBeenCalledTimes(1);
  });
});
