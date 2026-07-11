/**
 * Render verification for the SIMPLIFIED external expense modal
 * (artifacts/expense-tracker/src/components/ExternalExpenseModal.tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * The external "record expense" form was deliberately reduced to exactly seven
 * items, in order:
 *   1. photo upload (up to 5, plain)      → button-external-attach + file input
 *   2. ມື້ / Day                          → select-external-day
 *   3. ຊ່ວງເວລາ / Time slot                → chip-slot-*
 *   4. ປະເພດ / Type chips                  → chip-type-*
 *   5. ລາຍລະອຽດ / Description              → input-external-description
 *   6. ຈຳນວນ / Amount (currency auto)      → input-external-amount + text-external-currency
 *   7. ບັນທຶກ / Save                        → button-external-save-expense
 *
 * Everything else was removed: the scan-receipt button, the manual
 * exchange-rate field, the separate remark field, and the live-rate hint.
 * This test mounts the real component and asserts BOTH the presence of the
 * seven items (in DOM order) AND the absence of every removed control, so a
 * regression that re-introduces any of them fails loudly.
 *
 * NOTE on currency: item 6's currency is plain text when the plan only has one
 * usable currency; when the plan has more than one (base + LAK + rated
 * currencies) a compact picker appears next to Amount instead
 * (select-external-currency). Both variants are covered below.
 *
 * NOTE: this is EXTERNAL-ONLY. The employee ExpenseEntryModal / EditExpenseModal
 * keep scan + currency + rate and are intentionally untouched.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));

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

// Radix Select stub rendered as a native <select>. The trigger's data-testid
// is lifted onto the <select> so each picker (day, currency) keeps its own
// testid, and only <SelectContent> children become <option>s.
vi.mock("@/components/ui/select", () => {
  const SelectTrigger = ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  );
  const SelectValue = () => null;
  const SelectContent = ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  );
  const SelectItem = ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => <option value={value}>{children}</option>;
  const Select = ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    children: React.ReactNode;
  }) => {
    let testId: string | undefined;
    const options: React.ReactNode[] = [];
    React.Children.forEach(children, (c) => {
      if (!React.isValidElement(c)) return;
      if (c.type === SelectTrigger) {
        const id = (c.props as Record<string, unknown>)["data-testid"];
        if (typeof id === "string") testId = id;
      } else if (c.type === SelectContent) {
        options.push((c.props as { children?: React.ReactNode }).children);
      }
    });
    return (
      <select
        data-testid={testId}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      >
        {options}
      </select>
    );
  };
  return { Select, SelectTrigger, SelectValue, SelectContent, SelectItem };
});

const mockToast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn().mockResolvedValue(undefined) }),
}));

vi.mock("@workspace/api-client-react", () => ({
  useRequestUploadUrl: () => ({ mutateAsync: vi.fn().mockResolvedValue({}) }),
  useCreateExternalExpense: () => ({ mutateAsync: mocks.create, isPending: false }),
  useUpdateExternalExpense: () => ({ mutateAsync: mocks.update, isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

import ExternalExpenseModal from "@/components/ExternalExpenseModal";

function renderModal(
  baseCurrency = "LAK",
  exchangeRates: { currency: string; rate: number }[] = [],
) {
  return render(
    <ExternalExpenseModal
      tripId={7}
      tripStartDate="2026-01-01"
      tripEndDate="2026-01-05"
      exchangeRates={exchangeRates as never}
      baseCurrency={baseCurrency}
      expense={null}
      open
      onOpenChange={vi.fn()}
    />,
  );
}

describe("ExternalExpenseModal — simplified 7-item structure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders exactly the seven required items in order", () => {
    const { container } = renderModal();

    // 1. Photo upload — a plain multiple image/PDF file input + attach button.
    const fileInput = container.querySelector<HTMLInputElement>(
      'input[type="file"][multiple]',
    );
    expect(fileInput).not.toBeNull();
    expect(fileInput).toHaveAttribute("accept", "image/*,application/pdf");
    expect(screen.getByTestId("button-external-attach")).toBeInTheDocument();

    // 2. Day. 3. Time slot. 4. Type. 5. Description. 6. Amount. 7. Save.
    const day = screen.getByTestId("select-external-day");
    const slot = screen.getByTestId("chip-slot-morning");
    const type = screen.getAllByTestId(/^chip-type-/)[0];
    const description = screen.getByTestId("input-external-description");
    const amount = screen.getByTestId("input-external-amount");
    const save = screen.getByTestId("button-external-save-expense");

    for (const el of [day, slot, type, description, amount, save]) {
      expect(el).toBeInTheDocument();
    }

    // DOM order matches the required 1→7 sequence.
    const ordered = [
      screen.getByTestId("button-external-attach"),
      day,
      slot,
      type,
      description,
      amount,
      save,
    ];
    for (let i = 1; i < ordered.length; i++) {
      expect(
        ordered[i - 1].compareDocumentPosition(ordered[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("auto-shows the trip currency as plain text when it is the only option", () => {
    // LAK base with no configured rates → exactly one usable currency.
    renderModal("LAK");
    expect(screen.getByTestId("text-external-currency")).toHaveTextContent("LAK");
    expect(screen.queryByTestId("select-external-currency")).toBeNull();
  });

  it("shows a currency picker when the plan has more than one usable currency", () => {
    // USD base → LAK is always offered too, so a picker replaces the label.
    renderModal("USD", [{ currency: "USD", rate: 20000 }]);
    const picker = screen.getByTestId("select-external-currency");
    expect(picker).toBeInTheDocument();
    expect(screen.queryByTestId("text-external-currency")).toBeNull();
    // Defaults to the trip's base currency; both USD and LAK are offered.
    expect(picker).toHaveValue("USD");
    const options = Array.from(picker.querySelectorAll("option")).map(
      (o) => o.getAttribute("value"),
    );
    expect(options).toEqual(["USD", "LAK"]);
  });

  it("saves the Type chip as category and the Description as remark (submit-path)", async () => {
    mocks.create.mockResolvedValue({});
    renderModal("LAK");

    const chip = screen.getAllByTestId(/^chip-type-/)[0];
    // The modal stores the stable type KEY (from the chip's testid), not the
    // localized chip label, as the expense category.
    const chipKey = (chip.getAttribute("data-testid") ?? "").replace(
      "chip-type-",
      "",
    );
    fireEvent.click(chip);
    fireEvent.change(screen.getByTestId("input-external-description"), {
      target: { value: "Burger King" },
    });
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "45000" },
    });
    fireEvent.click(screen.getByTestId("button-external-save-expense"));

    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tripId: 7,
        data: expect.objectContaining({
          category: chipKey,
          remark: "Burger King",
          currency: "LAK",
          exchangeRate: 1,
          amountPaid: 45000,
          activityId: null,
        }),
      }),
    );
  });

  it("omits every removed control (scan, currency select, rate field, remark, live-rate hint)", () => {
    renderModal();

    // No scan-receipt button.
    expect(screen.queryByTestId("button-external-scan")).toBeNull();
    // No manual currency re-selection (the only <select> is the day picker).
    expect(screen.queryByTestId("select-external-currency")).toBeNull();
    // No manual exchange-rate field.
    expect(screen.queryByTestId("input-external-rate")).toBeNull();
    // No with/without-bill toggle.
    expect(screen.queryByTestId("toggle-external-bill")).toBeNull();
    // No separate remark field (Description replaces it).
    expect(screen.queryByTestId("input-external-remark")).toBeNull();
    // No live-rate hint / "use live rate" affordance.
    expect(screen.queryByTestId("button-external-use-live-rate")).toBeNull();
  });
});
