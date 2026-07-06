/**
 * Rate-gate regression coverage for the external new-trip form.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The external plan uses a BUILT-IN default rate table (no live FX). When a
 * foreign budget currency is selected, any amount the user enters — an activity
 * budget OR the "total cash brought" field — is converted to kip using the
 * editable rate. If that rate is blank/zero the conversion would silently drop
 * or zero the value, so submission must be blocked with a clear error.
 *
 * Previously the guard only fired when activity budgets were present, so a
 * total-cash-only plan with a bad rate slipped through and lost the cash figure.
 * These tests keep the guard (and the built-in default pre-fill) from
 * regressing.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";

// ---------------------------------------------------------------------------
// Stable spies (referenced from the mocks below so tests can assert on them).
// ---------------------------------------------------------------------------

const toastSpy = vi.fn();
const mutateAsyncSpy = vi.fn().mockResolvedValue({ id: 7 });

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Plus: () => null,
  Trash2: () => null,
  Loader2: () => null,
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({
    children,
    ...p
  }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...p}>{children}</label>
  ),
}));

vi.mock("@/components/ui/select", () => {
  const Ctx = React.createContext<{ onValueChange: (v: string) => void }>({
    onValueChange: () => {},
  });
  return {
    Select: ({
      onValueChange,
      children,
    }: {
      value: string;
      onValueChange: (v: string) => void;
      children: React.ReactNode;
    }) => <Ctx.Provider value={{ onValueChange }}>{children}</Ctx.Provider>,
    SelectTrigger: ({
      children,
      ...p
    }: React.HTMLAttributes<HTMLDivElement>) => <div {...p}>{children}</div>,
    SelectValue: () => null,
    SelectContent: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    SelectItem: ({
      value,
      children,
    }: {
      value: string;
      children: React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button
          type="button"
          data-testid={`select-item-${value}`}
          onClick={() => ctx.onValueChange(value)}
        >
          {children}
        </button>
      );
    },
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: { external: externalLo } }),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/external/trips/new", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({
    mutateAsync: mutateAsyncSpy,
    isPending: false,
  }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import ExternalTripNew from "@/pages/external/new";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ExternalTripNew — foreign rate gate & built-in default rate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("pre-fills the rate from the built-in default table when a foreign currency is selected", () => {
    render(<ExternalTripNew />);

    fireEvent.click(screen.getByTestId("select-item-USD"));

    const rateInput = screen.getByTestId(
      "input-budget-rate",
    ) as HTMLInputElement;
    expect(rateInput.value).not.toBe("");
    expect(Number(rateInput.value.replace(/,/g, ""))).toBeGreaterThan(0);
  });

  it("blocks submission when a foreign rate is blank but total cash is entered (cash-only plan)", () => {
    render(<ExternalTripNew />);

    fireEvent.change(screen.getByTestId("input-external-trip-name"), {
      target: { value: "Bangkok trip" },
    });
    fireEvent.change(screen.getByTestId("input-external-start-date"), {
      target: { value: "2026-07-01" },
    });
    fireEvent.change(screen.getByTestId("input-external-end-date"), {
      target: { value: "2026-07-05" },
    });

    // Foreign currency selected...
    fireEvent.click(screen.getByTestId("select-item-USD"));

    // ...but the user clears the rate, leaving it invalid.
    fireEvent.change(screen.getByTestId("input-budget-rate"), {
      target: { value: "" },
    });

    // Only total cash is entered (no activity budgets).
    fireEvent.change(screen.getByTestId("input-total-cash"), {
      target: { value: "500" },
    });

    fireEvent.click(screen.getByTestId("button-submit-external-trip"));

    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: externalLo.rateMustBePositive }),
    );
    expect(mutateAsyncSpy).not.toHaveBeenCalled();
  });
});
