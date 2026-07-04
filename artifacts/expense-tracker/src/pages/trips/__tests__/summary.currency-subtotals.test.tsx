/**
 * Reconciliation tests for the per-currency subtotal rows in the TripSummary
 * category table (summary.tsx).
 *
 * The category table footer (summary.tsx, tfoot ~520–594) renders, for a
 * multi-currency trip, one subtotal row per currency ("ລວມ {currency}")
 * followed by a single grand-total row ("ລວມທັງໝົດ"). Each per-currency
 * subtotal shows a kip ("₭") equivalent for budget / spent / remaining. The
 * sum of those per-currency kip equivalents MUST equal the kip values printed
 * in the grand-total row — otherwise the financial report contradicts itself.
 *
 * These tests guard that invariant against future regressions in the
 * `currencySubtotals` grouping logic (summary.tsx ~199–225):
 *
 *  - A mixed-currency trip (USD ×2 + LAK) renders per-currency subtotal rows
 *    whose kip equivalents sum exactly to the grand-total budget / spent /
 *    remaining.
 *  - A single-currency trip renders NO subtotal rows — only the grand-total
 *    row appears in the footer (clean display, `multiCurrency` false).
 *
 * Implementation notes:
 *  - The kip glyph "₭" is U+20AD; matched via "\u20AD" to avoid source-file
 *    encoding drift. The Lao grand-total label is matched structurally (it is
 *    always the LAST <tr> in <tfoot>) rather than by text, so the assertions
 *    do not depend on Lao-character encoding.
 *  - formatMoney() (summary.tsx ~92) prints integers with comma grouping and
 *    a trailing " ₭"; parseKip() recovers the integer by grabbing the number
 *    immediately preceding the first "₭" in a cell and stripping commas. All
 *    fixture LAK amounts are integers, so rounding is exact and the sums match
 *    to the unit.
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
    totalBudget: 6_000_000,
    totalSpent: 3_300_000,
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
 * Recovers the integer kip amount from a footer cell. formatMoney prints the
 * value with comma grouping and a trailing " ₭"; this grabs the number
 * immediately preceding the first "₭" glyph and strips commas. Returns null
 * when the cell has no kip value.
 */
function parseKip(cell: Element): number | null {
  const text = cell.textContent ?? "";
  const re = new RegExp(`(-?[\\d,]+)\\s*${KIP}`);
  const m = text.match(re);
  if (!m) return null;
  return Number(m[1].replace(/,/g, ""));
}

function footerRows(container: HTMLElement): HTMLTableRowElement[] {
  const tfoot = container.querySelector("tfoot");
  if (!tfoot) return [];
  return Array.from(tfoot.querySelectorAll("tr"));
}

function bodyRows(container: HTMLElement): HTMLTableRowElement[] {
  const tbody = container.querySelector("tbody");
  if (!tbody) return [];
  // Exclude the per-category usage-bar sub-rows (decorative BudgetBar rows) so
  // only the real category rows are counted/mapped.
  return Array.from(tbody.querySelectorAll("tr")).filter(
    (row) => row.getAttribute("data-testid") !== "category-usage-bar-row",
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — per-currency subtotals reconcile to the kip grand total", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("sums per-currency subtotal kip equivalents exactly to the grand total (USD + LAK)", () => {
    // USD ×2 + LAK. Subtotals: USD budgetLak 3,000,000 / LAK 3,000,000 = 6,000,000
    //                          USD spentLak  2,300,000 / LAK 1,000,000 = 3,300,000
    //                          USD remaining   700,000 / LAK 2,000,000 = 2,700,000
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 1_500_000),
      cat(2, "USD", 50, 1_000_000, 800_000),
      cat(3, "LAK", 3_000_000, 3_000_000, 1_000_000),
    ]);

    const rows = footerRows(container);
    // 2 currency subtotal rows (USD, LAK) + 1 grand total row
    expect(rows.length).toBe(3);

    const subtotalRows = rows.slice(0, -1);
    const grandRow = rows[rows.length - 1];

    expect(subtotalRows.length).toBe(2);

    // Columns: [label, budget, spent, remaining]
    const sumCol = (colIdx: number) =>
      subtotalRows.reduce((acc, row) => {
        const cell = row.querySelectorAll("td")[colIdx];
        const kip = parseKip(cell);
        expect(kip).not.toBeNull();
        return acc + (kip ?? 0);
      }, 0);

    const grandCells = grandRow.querySelectorAll("td");
    const grandBudget = parseKip(grandCells[1]);
    const grandSpent = parseKip(grandCells[2]);
    const grandRemaining = parseKip(grandCells[3]);

    expect(grandBudget).toBe(6_000_000);
    expect(grandSpent).toBe(3_300_000);
    expect(grandRemaining).toBe(2_700_000);

    expect(sumCol(1)).toBe(grandBudget);
    expect(sumCol(2)).toBe(grandSpent);
    expect(sumCol(3)).toBe(grandRemaining);
  });

  it("renders a negative grand-total remaining that reconciles to the per-currency subtotals (over budget)", () => {
    // Over-budget on BOTH currencies:
    //   USD: budgetLak 2,000,000 / spentLak 3,000,000 -> remaining -1,000,000
    //   LAK: budgetLak 1,000,000 / spentLak 1,500,000 -> remaining   -500,000
    // Grand remaining = -1,500,000 (negative).
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 3_000_000),
      cat(2, "LAK", 1_000_000, 1_000_000, 1_500_000),
    ]);

    const rows = footerRows(container);
    // 2 currency subtotal rows (USD, LAK) + 1 grand total row
    expect(rows.length).toBe(3);

    const subtotalRows = rows.slice(0, -1);
    const grandRow = rows[rows.length - 1];

    expect(subtotalRows.length).toBe(2);

    // Per-currency remaining subtotals (column 3) are each negative.
    const subRemainders = subtotalRows.map((row) => {
      const cell = row.querySelectorAll("td")[3];
      const kip = parseKip(cell);
      expect(kip).not.toBeNull();
      // Over-budget cells carry the destructive styling, not the success colour.
      expect(cell.className).toContain("text-destructive");
      expect(cell.className).not.toContain("text-success");
      return kip ?? 0;
    });

    for (const r of subRemainders) {
      expect(r).toBeLessThan(0);
    }

    const grandCells = grandRow.querySelectorAll("td");
    const grandRemaining = parseKip(grandCells[3]);

    // Grand-total remaining is negative...
    expect(grandRemaining).toBe(-1_500_000);
    expect(grandRemaining!).toBeLessThan(0);

    // ...renders with a leading minus sign...
    expect(grandCells[3].textContent).toContain("-1,500,000");

    // ...carries the over-budget (destructive) styling...
    expect(grandCells[3].className).toContain("text-destructive");
    expect(grandCells[3].className).not.toContain("text-success");

    // ...and equals the sum of the per-currency subtotal remainders.
    expect(subRemainders.reduce((a, b) => a + b, 0)).toBe(grandRemaining);
  });

  it("styles an over-budget category body row red while a healthy one stays green (per-row branch)", () => {
    // Single-currency trip so each body remaining cell renders formatMoney(cat.remaining)
    // directly (no original-currency wrapper). Cat 1 is over budget (negative
    // remaining), Cat 2 is under budget (positive remaining).
    const { container } = renderSummary([
      cat(1, "LAK", 1_000_000, 1_000_000, 1_500_000), // remaining -500,000 (over budget)
      cat(2, "LAK", 2_000_000, 2_000_000, 500_000), //   remaining 1,500,000 (healthy)
    ]);

    const rows = bodyRows(container);
    expect(rows.length).toBe(2);

    // Remaining is the 4th column ([label, budget, spent, remaining]).
    const overCell = rows[0].querySelectorAll("td")[3];
    const healthyCell = rows[1].querySelectorAll("td")[3];

    // Over-budget row: negative value with a leading minus sign and destructive styling.
    expect(parseKip(overCell)).toBe(-500_000);
    expect(overCell.textContent).toContain("-500,000");
    expect(overCell.className).toContain("text-destructive");
    expect(overCell.className).not.toContain("text-success");

    // Healthy row in the SAME render keeps the success styling — branch is per-row.
    expect(parseKip(healthyCell)).toBe(1_500_000);
    expect(healthyCell.className).toContain("text-success");
    expect(healthyCell.className).not.toContain("text-destructive");
  });

  it("styles an over-budget foreign-currency category body row red while a healthy one stays green (showOrig branch)", () => {
    // Multi-currency trip. The USD categories render the original-currency value
    // plus a "≈ kip" equivalent in the remaining cell (the showOrig branch,
    // summary.tsx ~508-513). rate = allocatedAmountLak / allocatedAmount =
    // 20,000 kip per USD.
    //   Cat 1 (over):    spent 3,000,000 > budget 2,000,000 -> remaining -1,000,000 (-$50)
    //   Cat 2 (healthy): spent   500,000 < budget 2,000,000 -> remaining  1,500,000 ($75)
    // A LAK category makes the trip genuinely multi-currency.
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 3_000_000),
      cat(2, "USD", 100, 2_000_000, 500_000),
      cat(3, "LAK", 1_000_000, 1_000_000, 500_000),
    ]);

    const rows = bodyRows(container);
    expect(rows.length).toBe(3);

    // Remaining is the 4th column ([label, budget, spent, remaining]).
    const overCell = rows[0].querySelectorAll("td")[3];
    const healthyCell = rows[1].querySelectorAll("td")[3];

    // Over-budget USD row: the original-currency value carries a leading minus...
    expect(overCell.textContent).toContain("-50");
    // ...the "≈" kip equivalent is shown and negative...
    expect(overCell.textContent).toContain("\u2248");
    expect(parseKip(overCell)).toBe(-1_000_000);
    expect(overCell.textContent).toContain("-1,000,000");
    // ...and the cell is styled red, not green.
    expect(overCell.className).toContain("text-destructive");
    expect(overCell.className).not.toContain("text-success");

    // Healthy USD row in the SAME render keeps the success styling — branch is per-row.
    expect(healthyCell.textContent).toContain("\u2248");
    expect(parseKip(healthyCell)).toBe(1_500_000);
    expect(healthyCell.className).toContain("text-success");
    expect(healthyCell.className).not.toContain("text-destructive");
  });

  it("shows original currency plus the kip equivalent in the budget & spent body cells (foreign-currency row)", () => {
    // Multi-currency trip. The USD category renders the original-currency value
    // plus a "≈ kip" equivalent in BOTH the budget cell (summary.tsx ~491-498)
    // and the spent cell (~499-506). rate = allocatedAmountLak / allocatedAmount
    // = 20,000 kip per USD, so spentOrig = spentAmount / rate = $75.
    //   budget: fmtOrig(100) = "$100"  ≈ formatMoney(2,000,000) = "2,000,000 ₭"
    //   spent:  fmtOrig(75)  = "$75"   ≈ formatMoney(1,500,000) = "1,500,000 ₭"
    // A LAK category makes the trip genuinely multi-currency.
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 1_500_000),
      cat(2, "LAK", 1_000_000, 1_000_000, 500_000),
    ]);

    const rows = bodyRows(container);
    expect(rows.length).toBe(2);

    // Columns: [label, budget, spent, remaining].
    const budgetCell = rows[0].querySelectorAll("td")[1];
    const spentCell = rows[0].querySelectorAll("td")[2];

    // Budget cell: original USD value plus the "≈" kip equivalent.
    expect(budgetCell.textContent).toContain("$100");
    expect(budgetCell.textContent).toContain("\u2248");
    expect(parseKip(budgetCell)).toBe(2_000_000);
    expect(budgetCell.textContent).toContain("2,000,000");

    // Spent cell: spentOrig ($75) plus the "≈" kip equivalent.
    expect(spentCell.textContent).toContain("$75");
    expect(spentCell.textContent).toContain("\u2248");
    expect(parseKip(spentCell)).toBe(1_500_000);
    expect(spentCell.textContent).toContain("1,500,000");
  });

  it("renders no per-currency subtotal rows for a single-currency trip", () => {
    const { container } = renderSummary([
      cat(1, "LAK", 3_000_000, 3_000_000, 1_000_000),
      cat(2, "LAK", 2_000_000, 2_000_000, 500_000),
    ]);

    const rows = footerRows(container);
    // Only the grand total row — no per-currency subtotal rows.
    expect(rows.length).toBe(1);

    const grandCells = rows[0].querySelectorAll("td");
    expect(parseKip(grandCells[1])).toBe(5_000_000);
    expect(parseKip(grandCells[2])).toBe(1_500_000);
    expect(parseKip(grandCells[3])).toBe(3_500_000);
  });
});
