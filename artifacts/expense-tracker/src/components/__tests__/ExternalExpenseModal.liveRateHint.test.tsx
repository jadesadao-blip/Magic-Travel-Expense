/**
 * Tests the quiet "live rate is now X" hint in ExternalExpenseModal.
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * When a user manually overrides the exchange rate, or opens an EXISTING expense
 * whose saved historical rate now differs from the trip's current live rate, the
 * conversion is silently out of step with the live rate. The form surfaces a
 * subtle, non-blocking note offering a one-tap "use live rate" — but it must NEVER
 * auto-change the value, only offer the option.
 *
 * Covered
 *   ✓ a manual override that differs from the live rate shows the hint + live value
 *   ✓ an EDIT whose saved rate differs from the live rate shows the hint
 *   ✓ the hint is hidden when the entered rate already matches the live rate
 *   ✓ tapping "use live rate" swaps in the live rate (and the hint disappears)
 *   ✓ no hint when there is no live rate for the currency (no-rate warning path)
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  createFn: vi.fn(),
  updateFn: vi.fn(),
  scanFn: vi.fn(),
  uploadFn: vi.fn(),
  invalidateFn: vi.fn(),
  toastFn: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  useScanReceipt: () => ({ isPending: false, mutateAsync: mocks.scanFn }),
  useRequestUploadUrl: () => ({ isPending: false, mutateAsync: mocks.uploadFn }),
  useCreateExternalExpense: () => ({ isPending: false, mutateAsync: mocks.createFn }),
  useUpdateExternalExpense: () => ({ isPending: false, mutateAsync: mocks.updateFn }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateFn }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toastFn }),
}));

import ExternalExpenseModal from "../ExternalExpenseModal";
import type {
  ExternalExchangeRate,
  ExternalExpense,
} from "@workspace/api-client-react";
import { strings, DEFAULT_LOCALE } from "../../i18n/strings";

const t = strings[DEFAULT_LOCALE].external;

function rateInputValue(): string {
  return (screen.getByTestId("input-external-rate") as HTMLInputElement).value;
}

async function selectCurrency(code: string) {
  const trigger = screen.getByTestId("select-external-currency");
  fireEvent.pointerDown(
    trigger,
    new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
  );
  fireEvent.click(trigger);
  const options = await screen.findAllByRole("option");
  const opt = options.find((o) => (o.textContent ?? "").trim().endsWith(code));
  if (!opt) throw new Error(`currency option not found: ${code}`);
  fireEvent.click(opt);
}

function renderCreate(rates: ExternalExchangeRate[]) {
  return render(
    <ExternalExpenseModal
      tripId={7}
      tripStartDate="2026-01-01"
      tripEndDate="2026-01-05"
      exchangeRates={rates}
      baseCurrency="LAK"
      expense={null}
      open={true}
      onOpenChange={() => {}}
    />,
  );
}

function makeExpense(over: Partial<ExternalExpense>): ExternalExpense {
  const base: ExternalExpense = {
    id: 1,
    tripId: 7,
    activityId: null,
    activityName: null,
    category: "Taxi",
    expenseDate: "2026-06-01",
    amountPaid: 100,
    currency: "THB",
    exchangeRate: 600,
    amountLak: 60000,
    remark: null,
    dayNumber: null,
    timeSlot: null,
    attachments: [],
  };
  return { ...base, ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ExternalExpenseModal — live rate hint", () => {
  it("shows the hint with the live value after a manual override that differs", async () => {
    renderCreate([{ currency: "THB", rate: 700 }]);

    await selectCurrency("THB");
    // Auto-filled to the live rate; no hint while they match.
    expect(rateInputValue()).toBe("700");
    expect(screen.queryByTestId("text-external-live-rate")).toBeNull();

    // User manually overrides to a different rate.
    fireEvent.change(screen.getByTestId("input-external-rate"), {
      target: { value: "650" },
    });

    const hint = screen.getByTestId("text-external-live-rate");
    expect(hint.textContent).toContain(t.liveRateHint(700));
    expect(screen.getByTestId("button-external-use-live-rate")).toBeTruthy();
  });

  it("shows the hint when an edited expense's saved rate differs from the live rate", () => {
    render(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 700 }]}
        baseCurrency="LAK"
        expense={makeExpense({ exchangeRate: 600 })}
        open={true}
        onOpenChange={() => {}}
      />,
    );

    // Saved historical rate loads as 600; live trip rate is 700.
    expect(rateInputValue()).toBe("600");
    const hint = screen.getByTestId("text-external-live-rate");
    expect(hint.textContent).toContain(t.liveRateHint(700));
  });

  it("hides the hint when the entered rate already matches the live rate", () => {
    render(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 600 }]}
        baseCurrency="LAK"
        expense={makeExpense({ exchangeRate: 600 })}
        open={true}
        onOpenChange={() => {}}
      />,
    );

    expect(rateInputValue()).toBe("600");
    expect(screen.queryByTestId("text-external-live-rate")).toBeNull();
  });

  it("swaps in the live rate when the user taps 'use live rate'", async () => {
    renderCreate([{ currency: "THB", rate: 700 }]);

    await selectCurrency("THB");
    fireEvent.change(screen.getByTestId("input-external-rate"), {
      target: { value: "650" },
    });
    expect(rateInputValue()).toBe("650");

    fireEvent.click(screen.getByTestId("button-external-use-live-rate"));

    expect(rateInputValue()).toBe("700");
    // Once the value matches the live rate, the hint disappears.
    expect(screen.queryByTestId("text-external-live-rate")).toBeNull();
  });

  it("does NOT show the hint when the currency has no live rate", async () => {
    renderCreate([{ currency: "THB", rate: 700 }]);

    // USD has no configured rate: the no-rate warning path applies, not the hint.
    await selectCurrency("USD");
    expect(screen.getByTestId("text-external-rate-warning")).toBeTruthy();
    expect(screen.queryByTestId("text-external-live-rate")).toBeNull();
  });
});
