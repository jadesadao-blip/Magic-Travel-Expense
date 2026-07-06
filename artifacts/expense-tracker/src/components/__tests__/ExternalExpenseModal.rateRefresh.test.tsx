/**
 * Tests that an ALREADY-OPEN ExternalExpenseModal re-derives its conversion
 * (rateMap) when fresh `exchangeRates` props arrive — without remounting.
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * The rate editor and the expense form can be interleaved: a user may have the
 * modal open while the trip's exchange rates change underneath it (the owner
 * edits a rate, the trip query refetches, and the new rates flow into the still-
 * open modal as props). The modal builds `rateMap` via
 * `useMemo(..., [exchangeRates])`, and `applyCurrency` reads that map to fill the
 * exchange-rate field. If a regression memoised incorrectly (stale deps, frozen
 * map), the open form would keep converting at the OLD rate.
 *
 * These tests re-render the same mounted instance with updated `exchangeRates`
 * (via RTL `rerender`) and assert the derived rate + kip total reflect the NEW
 * props.
 *
 * Covered
 *   ✓ re-selecting a currency after a rate update uses the NEW rate (rateMap rebuilt)
 *   ✓ the kip total reflects the new rate without remounting
 *   ✓ a currency that gains a rate only in the updated props is now derivable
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
import type { ExternalExchangeRate } from "@workspace/api-client-react";

// The shadcn <Select> uses Radix, which relies on pointer APIs jsdom lacks.
// Rather than drive the popover, we read the derived rate field + kip total
// after invoking the currency change — but the rate auto-fill happens via
// applyCurrency, which Radix wires to onValueChange. We trigger it directly by
// selecting through the native-ish flow below.

function renderModal(rates: ExternalExchangeRate[]) {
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

function rateInputValue(): string {
  return (screen.getByTestId("input-external-rate") as HTMLInputElement).value;
}

function totalText(): string {
  return screen.getByTestId("text-external-amount-lak").textContent ?? "";
}

// Radix Select is hard to drive in jsdom; instead we open it and click the
// option by its visible label. The SelectContent renders into a portal, so we
// query the document. Falls back to firing the trigger's keyboard flow.
async function selectCurrency(code: string) {
  const trigger = screen.getByTestId("select-external-currency");
  fireEvent.pointerDown(
    trigger,
    new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
  );
  fireEvent.click(trigger);
  // Options render in a portal; find the one whose text ends with the code.
  const options = await screen.findAllByRole("option");
  const opt = options.find((o) => (o.textContent ?? "").trim().endsWith(code));
  if (!opt) throw new Error(`currency option not found: ${code}`);
  fireEvent.click(opt);
}

// Radix's <Select> only fires onValueChange when the chosen value actually
// CHANGES, so re-picking the currently-selected currency is a no-op and would
// never re-run applyCurrency. To force a fresh derivation (the real user action
// after rates change is re-confirming the currency), we route through LAK first
// so the subsequent pick is always a genuine value change.
async function applyCurrencyFresh(code: string) {
  await selectCurrency("LAK");
  await selectCurrency(code);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ExternalExpenseModal — live rate refresh on an open modal", () => {
  it("re-derives the THB rate from updated exchangeRates without remounting", async () => {
    const { rerender } = renderModal([{ currency: "THB", rate: 600 }]);

    await selectCurrency("THB");
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "100" },
    });

    expect(rateInputValue()).toBe("600");
    expect(totalText()).toContain("60,000");

    // New rates arrive as props on the SAME mounted instance (no remount). The
    // seeding useEffect deps are [open, expense]; neither changes, so the typed
    // amount survives the prop update.
    rerender(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 700 }]}
        baseCurrency="LAK"
        expense={null}
        open={true}
        onOpenChange={() => {}}
      />,
    );

    expect(
      (screen.getByTestId("input-external-amount") as HTMLInputElement).value,
    ).toBe("100");

    // Re-selecting THB must read the rebuilt rateMap and pick up the NEW rate,
    // proving the useMemo recomputed on the new props.
    await applyCurrencyFresh("THB");
    expect(rateInputValue()).toBe("700");

    // 100 × 700 = 70,000 kip — the live total reflects the refreshed rate.
    expect(totalText()).toContain("70,000");
    expect(totalText()).not.toContain("60,000");
  });

  it("auto-updates the rate + kip total when fresh rates arrive WITHOUT re-selecting", async () => {
    const { rerender } = renderModal([{ currency: "THB", rate: 600 }]);

    await selectCurrency("THB");
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "100" },
    });

    expect(rateInputValue()).toBe("600");
    expect(totalText()).toContain("60,000");

    // A fresh THB rate flows in as props on the SAME instance. The user has NOT
    // re-selected the currency — the rate + total must refresh automatically.
    rerender(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 700 }]}
        baseCurrency="LAK"
        expense={null}
        open={true}
        onOpenChange={() => {}}
      />,
    );

    expect(rateInputValue()).toBe("700");
    expect(totalText()).toContain("70,000");
    expect(totalText()).not.toContain("60,000");
  });

  it("does NOT clobber a manually-overridden rate when fresh rates arrive", async () => {
    const { rerender } = renderModal([{ currency: "THB", rate: 600 }]);

    await selectCurrency("THB");
    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "100" },
    });
    // The user manually overrides the auto-filled rate.
    fireEvent.change(screen.getByTestId("input-external-rate"), {
      target: { value: "650" },
    });

    expect(rateInputValue()).toBe("650");
    expect(totalText()).toContain("65,000");

    // Fresh THB rate arrives, but the user's manual override must be preserved.
    rerender(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[{ currency: "THB", rate: 700 }]}
        baseCurrency="LAK"
        expense={null}
        open={true}
        onOpenChange={() => {}}
      />,
    );

    expect(rateInputValue()).toBe("650");
    expect(totalText()).toContain("65,000");
  });

  it("derives a rate for a currency that only gains one in the updated props", async () => {
    const { rerender } = renderModal([{ currency: "THB", rate: 600 }]);

    fireEvent.change(screen.getByTestId("input-external-amount"), {
      target: { value: "50" },
    });

    // USD has no trip rate yet: applyCurrency leaves the rate unchanged (stays
    // at the "1" default) and the rate field appears once currency !== LAK.
    await selectCurrency("USD");
    expect(rateInputValue()).toBe("1");

    // A USD rate is now configured on the trip and arrives via props.
    rerender(
      <ExternalExpenseModal
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={[
          { currency: "THB", rate: 600 },
          { currency: "USD", rate: 21000 },
        ]}
        baseCurrency="LAK"
        expense={null}
        open={true}
        onOpenChange={() => {}}
      />,
    );

    // Re-selecting USD derives the freshly available rate from the rebuilt map.
    await applyCurrencyFresh("USD");
    expect(rateInputValue()).toBe("21000");
    // 50 × 21,000 = 1,050,000 kip.
    expect(totalText()).toContain("1,050,000");
  });
});
