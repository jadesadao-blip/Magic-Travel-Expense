/**
 * Reconciliation tests for the PER-ROW kip equivalents in the TripSummary
 * category table (summary.tsx).
 *
 * The complement to summary.currency-subtotals.test.tsx (which proves the
 * per-currency subtotal rows sum to the grand total): the level ABOVE the
 * subtotals. Each individual category row (summary.tsx tbody ~478–517) shows,
 * for a foreign-currency category, the original amount plus a kip ("≈ … ₭")
 * equivalent derived from a PER-ROW rate (allocatedAmountLak / allocatedAmount).
 * For a LAK category the cell is just the kip value. The per-currency subtotal
 * rows (tfoot ~520–551) print their own kip equivalents from the SUMMED
 * allocatedAmountLak / spentAmount / remaining.
 *
 * If the per-row rate math ever drifts out of step with the subtotal grouping
 * (summary.tsx ~199–225), the per-row kip values could stop adding up to their
 * own per-currency subtotal even while the subtotals still match the grand
 * total. These tests assert, per currency, that the sum of each category row's
 * displayed kip equivalent (budget / spent / remaining) equals the kip value
 * printed in the matching "ລວມ {currency}" subtotal row.
 *
 * Implementation notes:
 *  - The kip glyph "₭" is U+20AD; matched via "\u20AD" to avoid source-file
 *    encoding drift. Subtotal rows are matched by the ASCII currency code in
 *    their label ("ລວມ USD" → "USD"); the Lao grand-total row ("ລວມທັງໝົດ")
 *    has no 3-letter ASCII code and is excluded structurally.
 *  - formatMoney() (summary.tsx ~92) prints integers with comma grouping and a
 *    trailing " ₭"; parseKip() recovers the integer immediately preceding the
 *    first "₭" in a cell and strips commas. For a foreign-currency cell the
 *    leading original-amount line has no "₭", so parseKip lands on the kip line.
 *    All fixture LAK amounts are integers, so the sums match to the unit.
 *  - The fixture deliberately includes a currency with MULTIPLE categories (USD
 *    ×2) so the per-row → subtotal grouping is exercised, plus a second foreign
 *    currency (THB) and LAK.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  TripSummary as TripSummaryShape,
  Trip,
} from "@workspace/api-client-react";

const KIP = "\u20AD";

// ---------------------------------------------------------------------------
// Spies + module mocks (registered before component import for vi.mock hoisting)
// ---------------------------------------------------------------------------

const mockUseGetTripSummary = vi.fn();
const mockUseGetTrip = vi.fn();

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
  Lock: () => null,
}));

// ---------------------------------------------------------------------------
// Import the component AFTER mocks are registered.
// ---------------------------------------------------------------------------

import TripSummary from "../summary";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

type Category = TripSummaryShape["categories"][number];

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
    totalBudget: 8_000_000,
    totalSpent: 3_800_000,
    exchangeRates: [],
    participants: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeSummary(categories: Category[]): TripSummaryShape {
  const totalBudget = categories.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const totalSpent = categories.reduce((s, c) => s + c.spentAmount, 0);
  return {
    tripId: 42,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget,
    totalSpent,
    balance: totalBudget - totalSpent,
    balanceType: "BALANCED" as const,
    categories,
    days: [],
    totalAdvanceLak: 0,
    remainingAdvanceLak: 0,
    advanceCashRecords: [],
  };
}

function cat(
  id: number,
  currency: string,
  allocatedAmount: number,
  allocatedAmountLak: number,
  spentAmount: number,
): Category {
  return {
    id,
    categoryName: `Cat ${id}`,
    subItem: null,
    currency,
    allocatedAmount,
    allocatedAmountLak,
    spentAmount,
    remaining: allocatedAmountLak - spentAmount,
  } as Category;
}

function renderSummary(categories: Category[]) {
  mockUseGetTripSummary.mockReturnValue({
    data: makeSummary(categories),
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
// Helpers
// ---------------------------------------------------------------------------

/**
 * Recovers the integer kip amount from a table cell. formatMoney prints the
 * value with comma grouping and a trailing " ₭"; this grabs the number
 * immediately preceding the first "₭" glyph and strips commas. For a foreign-
 * currency cell the leading original-amount line carries no "₭", so the match
 * lands on the kip ("≈ … ₭") line. Returns null when the cell has no kip value.
 */
function parseKip(cell: Element): number | null {
  const text = cell.textContent ?? "";
  const re = new RegExp(`(-?[\\d,]+)\\s*${KIP}`);
  const m = text.match(re);
  if (!m) return null;
  return Number(m[1].replace(/,/g, ""));
}

function bodyRows(container: HTMLElement): HTMLTableRowElement[] {
  const tbody = container.querySelector(
    '[data-testid="category-table-container"] tbody',
  );
  if (!tbody) return [];
  // Exclude the per-category usage-bar sub-rows (decorative BudgetBar rows) so
  // only the real category rows are counted/mapped.
  return Array.from(tbody.querySelectorAll("tr")).filter(
    (row) => row.getAttribute("data-testid") !== "category-usage-bar-row",
  );
}

function footerRows(container: HTMLElement): HTMLTableRowElement[] {
  const tfoot = container.querySelector(
    '[data-testid="category-table-container"] tfoot',
  );
  if (!tfoot) return [];
  return Array.from(tfoot.querySelectorAll("tr"));
}

/** Extracts the 3-letter ASCII currency code from a "ລວມ {currency}" label. */
function subtotalCurrency(row: HTMLTableRowElement): string | null {
  const label = row.querySelectorAll("td")[0]?.textContent ?? "";
  const m = label.match(/([A-Z]{3})/);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — per-row kip equivalents reconcile to each currency subtotal", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("sums each category row's kip equivalent to its matching per-currency subtotal", () => {
    // USD ×2 (multi-category grouping) + THB ×1 + LAK ×1.
    const categories = [
      cat(1, "USD", 100, 2_000_000, 1_500_000),
      cat(2, "USD", 50, 1_000_000, 800_000),
      cat(3, "THB", 10_000, 2_000_000, 500_000),
      cat(4, "LAK", 3_000_000, 3_000_000, 1_000_000),
    ];
    const { container } = renderSummary(categories);

    // Fixture order drives tbody row order; map row index → currency.
    const rowCurrencies = categories.map((c) => c.currency);

    const rows = bodyRows(container);
    expect(rows.length).toBe(categories.length);

    // Columns: [label, budget, spent, remaining]
    const COLS = [1, 2, 3] as const;

    // Sum each row's kip equivalent per currency, per column.
    const rowSums = new Map<string, Record<number, number>>();
    rows.forEach((row, i) => {
      const currency = rowCurrencies[i];
      let entry = rowSums.get(currency);
      if (!entry) {
        entry = { 1: 0, 2: 0, 3: 0 };
        rowSums.set(currency, entry);
      }
      const cells = row.querySelectorAll("td");
      for (const col of COLS) {
        const kip = parseKip(cells[col]);
        expect(kip).not.toBeNull();
        entry[col] += kip ?? 0;
      }
    });

    // The subtotal rows are every footer row except the last (grand total).
    const subtotalRows = footerRows(container).slice(0, -1);
    // One subtotal row per distinct currency.
    expect(subtotalRows.length).toBe(rowSums.size);

    const currenciesAsserted: string[] = [];
    for (const subRow of subtotalRows) {
      const currency = subtotalCurrency(subRow);
      expect(currency).not.toBeNull();
      const expected = rowSums.get(currency!);
      expect(expected).toBeDefined();

      const cells = subRow.querySelectorAll("td");
      for (const col of COLS) {
        const subtotalKip = parseKip(cells[col]);
        expect(subtotalKip).not.toBeNull();
        expect(subtotalKip).toBe(expected![col]);
      }
      currenciesAsserted.push(currency!);
    }

    // Every currency's rows were reconciled, and USD (the multi-category one)
    // was among them.
    expect(currenciesAsserted.sort()).toEqual(["LAK", "THB", "USD"]);
  });
});
