/**
 * Tests for the attachment hint/counter on the web external expense modal
 * (artifacts/expense-tracker/src/components/ExternalExpenseModal.tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * External users must be able to attach up to MAX_ATTACHMENTS (5) images/PDFs
 * to an expense. The capability already existed, but was invisible. A hint line
 * (`text-external-attach-hint`) now surfaces the running count and the cap so
 * the user knows they can add several images. This guards that the counter
 * renders the cap and increments as files are attached.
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

vi.mock("@/components/ui/textarea", () => ({
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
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

const mockRequestUpload = vi
  .fn()
  .mockResolvedValue({ uploadURL: "https://upload.example/put", objectPath: "obj/a.png" });

vi.mock("@workspace/api-client-react", () => ({
  useScanReceipt: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useRequestUploadUrl: () => ({ mutateAsync: mockRequestUpload }),
  useCreateExternalExpense: () => ({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false }),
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

describe("ExternalExpenseModal — attachment hint counter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true } as Response),
    );
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
  });

  it("shows the max capacity and increments as images are attached", async () => {
    const { container } = renderModal();

    // Capacity is visible up front: 0 of 5 used.
    const hint = screen.getByTestId("text-external-attach-hint");
    expect(hint).toHaveTextContent("0/5");

    // The "Attach file" input accepts multiple image/PDF files.
    const attachInput = container.querySelector<HTMLInputElement>(
      'input[type="file"][multiple]',
    );
    expect(attachInput).not.toBeNull();

    const file = new File(["x"], "receipt.png", { type: "image/png" });
    fireEvent.change(attachInput as HTMLInputElement, {
      target: { files: [file] },
    });

    // After the upload resolves, the counter reflects one attached image.
    await waitFor(() => {
      expect(screen.getByTestId("text-external-attach-hint")).toHaveTextContent(
        "1/5",
      );
    });
    expect(mockRequestUpload).toHaveBeenCalledTimes(1);
  });
});
