/**
 * Component-level tests for the balance card in TripSummary
 * (trips/summary.tsx, lines 168–195).
 *
 * The balance card renders:
 *  - A Lao label for the balance type (getBalanceTypeLao):
 *      "REFUND"    → "ສົ່ງເງິນຄືນບໍລິສັດ"
 *      "REIMBURSE" → "ບໍລິສັດຈ່າຍຄືນໃຫ້"
 *      "BALANCED"  → "ພໍດີ"
 *  - A CSS class on the Card that reflects the balance type:
 *      "REFUND"    → "bg-success/10"
 *      "REIMBURSE" → "bg-warning/10"
 *      "BALANCED"  → "bg-muted" (no bg-success/bg-warning)
 *  - A CSS class on the balance-amount <div>:
 *      "REFUND"    → "text-success"
 *      "REIMBURSE" → "text-warning"
 *      "BALANCED"  → "text-foreground"
 *  - totalBudget, totalSpent, totalAdvanceLak, and remainingAdvanceLak
 *    each formatted by formatMoney() (Intl.NumberFormat "en-LA" + " ₭")
 *  - remainingAdvanceLak < 0 → "text-warning"; >= 0 → "text-success"
 *
 * Tests follow the pattern in summary.trip-date.test.tsx and
 * summary.total-days.test.tsx.
 *
 * What is covered:
 *  - REFUND label "ສົ່ງເງິນຄືນບໍລິສັດ" is present
 *  - REIMBURSE label "ບໍລິສັດຈ່າຍຄືນໃຫ້" is present
 *  - BALANCED label "ພໍດີ" is present
 *  - Card carries bg-success/10 class for REFUND
 *  - Card carries bg-warning/10 class for REIMBURSE
 *  - Card carries bg-muted (not bg-success/bg-warning) for BALANCED
 *  - Balance amount div carries text-success for REFUND
 *  - Balance amount div carries text-warning for REIMBURSE
 *  - Balance amount div carries text-foreground for BALANCED
 *  - totalBudget renders with formatMoney output
 *  - totalSpent renders with formatMoney output
 *  - totalAdvanceLak renders with formatMoney output
 *  - remainingAdvanceLak renders with formatMoney output
 *  - remainingAdvanceLak >= 0 → "text-success" on that cell
 *  - remainingAdvanceLak < 0  → "text-warning" on that cell
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  TripSummary as TripSummaryShape,
  Trip,
} from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Mirror the component's formatMoney so expected strings always match.
// ---------------------------------------------------------------------------
function formatMoney(val: number): string {
  return (
    new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) +
    " \u20AD"
  );
}

// ---------------------------------------------------------------------------
// Spy functions defined before vi.mock() so the factory closure captures them.
// ---------------------------------------------------------------------------

const mockUseGetTripSummary = vi.fn();
const mockUseGetTrip = vi.fn();

// ---------------------------------------------------------------------------
// Module mocks — registered before component import so vi.mock hoisting works.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42/summary", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: (...args: unknown[]) => mockUseGetTripSummary(...args),
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  useTransitionTripStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
  getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetCurrentUserQueryKey: () => ["currentUser"],
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/PrintableReport", () => ({
  default: () => null,
}));

vi.mock("@/components/PerDiemSection", () => ({
  default: () => null,
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => `/api/storage${path}`,
}));

vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Download: () => null,
  Receipt: () => null,
  Send: () => null,
  Loader2: () => null,
  MapPin: () => null,
  Calendar: () => null,
  Users: () => null,
  TrendingUp: () => null,
  FileX: () => null,
  AlertTriangle: () => null,
  FileText: () => null,
  FileSpreadsheet: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  Banknote: () => null,
}));

// ---------------------------------------------------------------------------
// Import the component AFTER mocks are registered.
// ---------------------------------------------------------------------------

import TripSummary from "../summary";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTrip(): Trip {
  return {
    id: 42,
    tripName: "Test Trip",
    startDate: "2026-01-15",
    endDate: "2026-01-20",
    baseCurrency: "LAK",
    status: "APPROVED",
    ownerId: 1,
    ownerName: "Alice",
    totalBudget: 10_000_000,
    totalSpent: 2_000_000,
    exchangeRates: [],
    participants: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeSummary(
  overrides: Partial<TripSummaryShape> = {},
): TripSummaryShape {
  return {
    tripId: 42,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 10_000_000,
    totalSpent: 3_500_000,
    balance: 6_500_000,
    balanceType: "BALANCED" as const,
    categories: [],
    days: [],
    totalAdvanceLak: 2_000_000,
    remainingAdvanceLak: 500_000,
    advanceCashRecords: [],
    ...overrides,
  };
}

function renderSummary(summaryOverrides: Partial<TripSummaryShape> = {}) {
  mockUseGetTripSummary.mockReturnValue({
    data: makeSummary(summaryOverrides),
    isLoading: false,
  });
  mockUseGetTrip.mockReturnValue({
    data: makeTrip(),
    isLoading: false,
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripSummary />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — balance card label (getBalanceTypeLao)", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("renders Lao label 'ສົ່ງເງິນຄືນບໍລິສັດ' for REFUND", () => {
    renderSummary({ balanceType: "REFUND", balance: -1_000_000 });

    expect(screen.getByText("ສົ່ງເງິນຄືນບໍລິສັດ")).toBeInTheDocument();
  });

  it("renders Lao label 'ບໍລິສັດຈ່າຍຄືນໃຫ້' for REIMBURSE", () => {
    renderSummary({ balanceType: "REIMBURSE", balance: 1_000_000 });

    expect(
      screen.getByText("ບໍລິສັດຈ່າຍຄືນໃຫ້"),
    ).toBeInTheDocument();
  });

  it("renders Lao label 'ພໍດີ' for BALANCED", () => {
    renderSummary({ balanceType: "BALANCED", balance: 0 });

    expect(screen.getByText("ພໍດີ")).toBeInTheDocument();
  });
});

describe("TripSummary — balance card CSS classes", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("Card carries bg-success/10 class for REFUND", () => {
    const { container } = renderSummary({
      balanceType: "REFUND",
      balance: -1_000_000,
    });

    const card = container.querySelector('[class*="bg-success"]');
    expect(card).not.toBeNull();
    expect(card!.className).toContain("bg-success/10");
  });

  it("Card carries bg-warning/10 class for REIMBURSE", () => {
    const { container } = renderSummary({
      balanceType: "REIMBURSE",
      balance: 1_000_000,
    });

    const card = container.querySelector('[class*="bg-warning"]');
    expect(card).not.toBeNull();
    expect(card!.className).toContain("bg-warning/10");
  });

  it("Card carries bg-muted (not bg-success or bg-warning) for BALANCED", () => {
    const { container } = renderSummary({
      balanceType: "BALANCED",
      balance: 0,
    });

    const mutedCard = container.querySelector('[class*="bg-muted"]');
    expect(mutedCard).not.toBeNull();

    expect(container.querySelector('[class*="bg-success"]')).toBeNull();
    expect(container.querySelector('[class*="bg-warning"]')).toBeNull();
  });

  it("balance amount div carries text-success class for REFUND", () => {
    const { container } = renderSummary({
      balanceType: "REFUND",
      balance: -1_000_000,
    });

    const amountDiv = container.querySelector(
      '.text-4xl[class*="text-success"]',
    );
    expect(amountDiv).not.toBeNull();
  });

  it("balance amount div carries text-warning class for REIMBURSE", () => {
    const { container } = renderSummary({
      balanceType: "REIMBURSE",
      balance: 1_000_000,
    });

    const amountDiv = container.querySelector(
      '.text-4xl[class*="text-warning"]',
    );
    expect(amountDiv).not.toBeNull();
  });

  it("balance amount div carries text-foreground class for BALANCED", () => {
    const { container } = renderSummary({
      balanceType: "BALANCED",
      balance: 0,
    });

    const amountDiv = container.querySelector(
      '.text-4xl[class*="text-foreground"]',
    );
    expect(amountDiv).not.toBeNull();
  });
});

describe("TripSummary — balance card summary field values (formatMoney)", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("renders totalBudget formatted with formatMoney", () => {
    const { container } = renderSummary({ totalBudget: 10_000_000 });

    expect(container.textContent).toContain(formatMoney(10_000_000));
  });

  it("renders totalSpent formatted with formatMoney", () => {
    const { container } = renderSummary({ totalSpent: 3_500_000 });

    expect(container.textContent).toContain(formatMoney(3_500_000));
  });

  it("renders totalAdvanceLak formatted with formatMoney", () => {
    const { container } = renderSummary({ totalAdvanceLak: 2_000_000 });

    expect(container.textContent).toContain(formatMoney(2_000_000));
  });

  it("renders remainingAdvanceLak formatted with formatMoney", () => {
    const { container } = renderSummary({ remainingAdvanceLak: 500_000 });

    expect(container.textContent).toContain(formatMoney(500_000));
  });

  it("renders totalAdvanceLak as 0 when null/undefined (fallback ?? 0)", () => {
    const { container } = renderSummary({
      totalAdvanceLak: undefined as unknown as number,
    });

    expect(container.textContent).toContain(formatMoney(0));
  });

  it("renders remainingAdvanceLak as 0 when null/undefined (fallback ?? 0)", () => {
    const { container } = renderSummary({
      remainingAdvanceLak: undefined as unknown as number,
    });

    expect(container.textContent).toContain(formatMoney(0));
  });

  it("renders the absolute value of a negative balance in the amount cell", () => {
    const { container } = renderSummary({
      balanceType: "REFUND",
      balance: -4_200_000,
    });

    expect(container.textContent).toContain(formatMoney(4_200_000));
    expect(container.textContent).not.toContain(formatMoney(-4_200_000));
  });
});

describe("TripSummary — balance card amount element (.text-4xl)", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("the .text-4xl element contains formatMoney(Math.abs(balance)) for a positive balance", () => {
    const balance = 6_500_000;
    const { container } = renderSummary({ balance, balanceType: "BALANCED" });

    const amountEl = container.querySelector(".text-4xl");
    expect(amountEl).not.toBeNull();
    expect(amountEl!.textContent).toBe(formatMoney(Math.abs(balance)));
  });

  it("the .text-4xl element contains formatMoney(Math.abs(balance)) for a negative balance", () => {
    const balance = -4_200_000;
    const { container } = renderSummary({ balance, balanceType: "REFUND" });

    const amountEl = container.querySelector(".text-4xl");
    expect(amountEl).not.toBeNull();
    expect(amountEl!.textContent).toBe(formatMoney(Math.abs(balance)));
  });

  it("the .text-4xl element contains formatMoney(0) when balance is 0", () => {
    const { container } = renderSummary({ balance: 0, balanceType: "BALANCED" });

    const amountEl = container.querySelector(".text-4xl");
    expect(amountEl).not.toBeNull();
    expect(amountEl!.textContent).toBe(formatMoney(0));
  });
});

describe("TripSummary — remainingAdvanceLak color class", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("remainingAdvanceLak >= 0 renders with text-success class", () => {
    renderSummary({ remainingAdvanceLak: 500_000 });

    const remainingLabel = screen.getByText("ເງິນລ່ວງໜ້າຄົງເຫຼືອ");
    const remainingCell = remainingLabel.nextElementSibling as HTMLElement;
    expect(remainingCell).not.toBeNull();
    expect(remainingCell.className).toContain("text-success");
    expect(remainingCell.className).not.toContain("text-warning");
  });

  it("remainingAdvanceLak === 0 renders with text-success class (zero is not negative)", () => {
    renderSummary({ remainingAdvanceLak: 0 });

    const remainingLabel = screen.getByText("ເງິນລ່ວງໜ້າຄົງເຫຼືອ");
    const remainingCell = remainingLabel.nextElementSibling as HTMLElement;
    expect(remainingCell.className).toContain("text-success");
    expect(remainingCell.className).not.toContain("text-warning");
  });

  it("remainingAdvanceLak < 0 renders with text-warning class", () => {
    renderSummary({ remainingAdvanceLak: -300_000 });

    const remainingLabel = screen.getByText("ເງິນລ່ວງໜ້າຄົງເຫຼືອ");
    const remainingCell = remainingLabel.nextElementSibling as HTMLElement;
    expect(remainingCell).not.toBeNull();
    expect(remainingCell.className).toContain("text-warning");
    expect(remainingCell.className).not.toContain("text-success");
  });
});
