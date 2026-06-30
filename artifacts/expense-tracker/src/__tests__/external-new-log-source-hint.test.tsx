/**
 * Tests that the log-source hint (budgetRateLoggedAt) in the external new-trip
 * form (pages/external/new.tsx) stays accurate across live-rate delivery,
 * currency switching, and manual edits.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The hint is a small <p data-testid="hint-budget-rate-logged-at"> that appears
 * below the rate input when the rate was seeded from an exchange-log entry.
 * The hint must:
 *   1. Appear when a live rate is applied on currency switch (loggedAt present).
 *   2. Stay absent when only a static default rate fills the field.
 *   3. Disappear the moment the user types into the rate input.
 *   4. Update (appear/disappear) when the currency selector changes.
 *
 * Without these tests a silent refactor could drop a `setBudgetRateLoggedAt`
 * call or re-order effects and leave the hint permanently stuck or missing.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";

// ── hoisted mock state so each test can configure the live-rates response ───

const liveRates = vi.hoisted(() => ({
  response: [] as Array<{ currency: string; rate: number; loggedAt: string }>,
  isLoading: false,
}));

// ── mocks ───────────────────────────────────────────────────────────────────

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
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: { external: externalLo } }),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/external/trips/new", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({
    mutateAsync: vi.fn().mockResolvedValue({ id: 7 }),
    isPending: false,
  }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({
    data: liveRates.response,
    isLoading: liveRates.isLoading,
  }),
}));

// Import AFTER mocks
import ExternalTripNew from "@/pages/external/new";

// ── helpers ─────────────────────────────────────────────────────────────────

function getRateInput(): HTMLInputElement {
  return screen.getByTestId("input-budget-rate") as HTMLInputElement;
}

function queryHint(): HTMLElement | null {
  return screen.queryByTestId("hint-budget-rate-logged-at");
}

// ── tests ────────────────────────────────────────────────────────────────────

describe("ExternalTripNew — log-source hint accuracy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    liveRates.response = [];
    liveRates.isLoading = false;
  });

  it("shows the hint when a live rate with loggedAt is applied via currency switch", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-07" },
    ];

    render(<ExternalTripNew />);
    await act(async () => { await Promise.resolve(); });

    // Switch to USD — onValueChange applies the live rate and sets budgetRateLoggedAt.
    fireEvent.click(screen.getByTestId("select-item-USD"));

    expect(queryHint()).toBeInTheDocument();
    expect(queryHint()).toHaveTextContent("7/06");
  });

  it("does NOT show the hint when live rates have no entry for the selected currency", async () => {
    // CNY is in live rates but USD is not — switching to USD falls back to static default.
    liveRates.response = [
      { currency: "CNY", rate: 3200, loggedAt: "2026-06-07" },
    ];

    render(<ExternalTripNew />);
    await act(async () => { await Promise.resolve(); });

    fireEvent.click(screen.getByTestId("select-item-USD"));

    expect(queryHint()).not.toBeInTheDocument();
  });

  it("does NOT show the hint when live rates are completely empty (static default path)", async () => {
    liveRates.response = [];

    render(<ExternalTripNew />);
    await act(async () => { await Promise.resolve(); });

    fireEvent.click(screen.getByTestId("select-item-USD"));

    expect(queryHint()).not.toBeInTheDocument();
  });

  it("clears the hint when the user manually edits the rate input", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-10" },
    ];

    render(<ExternalTripNew />);
    await act(async () => { await Promise.resolve(); });

    // Trigger the hint first.
    fireEvent.click(screen.getByTestId("select-item-USD"));
    expect(queryHint()).toBeInTheDocument();

    // User types a custom rate — onChange calls setBudgetRateLoggedAt(null).
    fireEvent.change(getRateInput(), { target: { value: "25000" } });

    expect(queryHint()).not.toBeInTheDocument();
  });

  it("updates the hint when switching from a currency without a live rate to one with a live rate", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-15" },
      // CNY intentionally omitted so the first switch shows no hint.
    ];

    render(<ExternalTripNew />);
    await act(async () => { await Promise.resolve(); });

    // Switch to CNY — no live rate, hint must not appear.
    fireEvent.click(screen.getByTestId("select-item-CNY"));
    expect(queryHint()).not.toBeInTheDocument();

    // Switch to USD — live rate exists, hint must appear.
    fireEvent.click(screen.getByTestId("select-item-USD"));
    expect(queryHint()).toBeInTheDocument();
    expect(queryHint()).toHaveTextContent("15/06");
  });

  it("clears the hint when switching from a currency with a live rate to LAK", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-07" },
    ];

    render(<ExternalTripNew />);
    await act(async () => { await Promise.resolve(); });

    // Show hint by switching to USD.
    fireEvent.click(screen.getByTestId("select-item-USD"));
    expect(queryHint()).toBeInTheDocument();

    // Switch back to LAK — rate input is hidden and budgetRateLoggedAt is cleared.
    fireEvent.click(screen.getByTestId("select-item-LAK"));

    expect(queryHint()).not.toBeInTheDocument();
  });
});
