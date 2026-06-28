/**
 * Reconciliation tests for the category table in PrintableReport.tsx — the
 * component that renders the PDF/Excel export users actually file.
 *
 * The on-screen TripSummary (summary.tsx) already has reconciliation coverage
 * proving that its category table's per-row kip equivalents sum to each
 * per-currency subtotal, and that those subtotals sum to the grand total
 * (see ../../pages/trips/__tests__/summary.category-row-kip.test.tsx and
 * summary.currency-subtotals.test.tsx). PrintableReport is a SEPARATE component
 * with its own category/total formatting (PrintableReport.tsx ~302–363). If its
 * math ever drifts from the on-screen summary, the exported figures could
 * silently contradict what the user reviewed.
 *
 * These tests assert the same invariants against PrintableReport, reusing the
 * fixture/helper pattern from the summary reconciliation tests:
 *
 *  - Per-row kip equivalents (budget / spent / remaining) sum, per currency, to
 *    the kip value printed in that currency's "ລວມ {currency}" subtotal row.
 *  - The per-currency subtotal kip equivalents sum exactly to the kip values in
 *    the "ລວມທັງໝົດ (Grand Total)" row.
 *  - A single-currency trip renders NO per-currency subtotal rows — only the
 *    grand-total row appears in the footer.
 *
 * Implementation notes:
 *  - The kip glyph "₭" is U+20AD; matched via "\u20AD" to avoid source-file
 *    encoding drift. PrintableReport formats kip with Intl.NumberFormat("en-LA")
 *    (comma grouping) plus a trailing " ₭"; parseKip recovers the integer
 *    immediately preceding the first "₭" in a cell and strips commas. For a
 *    foreign-currency cell the leading original-amount line carries no "₭", so
 *    the match lands on the kip ("= … ₭") line.
 *  - The category table is located via its ASCII heading "(Budget by Category)"
 *    so the lookup does not depend on Lao-character encoding, and so it is never
 *    confused with the trip-context or advance-cash tables.
 *  - Subtotal rows are matched by the ASCII currency code in their label
 *    ("ລວມ USD" → "USD"); the grand-total row has no 3-letter ASCII code and is
 *    excluded structurally (footer rows minus the last).
 *  - The fixture deliberately includes a currency with MULTIPLE categories
 *    (USD ×2) so the per-row → subtotal grouping is exercised, plus a second
 *    foreign currency (THB) and LAK.
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import type { TripSummary as TripSummaryShape } from "@workspace/api-client-react";

import PrintableReport from "../PrintableReport";

const KIP = "\u20AD";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

type Category = TripSummaryShape["categories"][number];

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
  } as TripSummaryShape;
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

function renderReport(categories: Category[]) {
  return render(<PrintableReport summary={makeSummary(categories)} />);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Recovers the integer kip amount from a table cell. fmtMoney prints the value
 * with comma grouping and a trailing " ₭"; this grabs the number immediately
 * preceding the first "₭" glyph and strips commas. For a foreign-currency cell
 * the leading original-amount line carries no "₭", so the match lands on the
 * kip ("= … ₭") line. Returns null when the cell has no kip value.
 */
function parseKip(cell: Element): number | null {
  const text = cell.textContent ?? "";
  const re = new RegExp(`(-?[\\d,]+)\\s*${KIP}`);
  const m = text.match(re);
  if (!m) return null;
  return Number(m[1].replace(/,/g, ""));
}

/**
 * Locates the "Budget by Category" table via its ASCII heading so the lookup
 * does not depend on Lao-character encoding and is never confused with the
 * trip-context or advance-cash tables.
 */
function categoryTable(container: HTMLElement): HTMLTableElement {
  const heading = Array.from(container.querySelectorAll("h2")).find((h) =>
    (h.textContent ?? "").includes("Budget by Category"),
  );
  if (!heading) throw new Error("category table heading not found");
  const table = heading.nextElementSibling;
  if (!(table instanceof HTMLTableElement)) {
    throw new Error("category table not found after heading");
  }
  return table;
}

function bodyRows(container: HTMLElement): HTMLTableRowElement[] {
  const tbody = categoryTable(container).querySelector("tbody");
  if (!tbody) return [];
  return Array.from(tbody.querySelectorAll("tr"));
}

function footerRows(container: HTMLElement): HTMLTableRowElement[] {
  const tfoot = categoryTable(container).querySelector("tfoot");
  if (!tfoot) return [];
  return Array.from(tfoot.querySelectorAll("tr"));
}

/** Extracts the 3-letter ASCII currency code from a "ລວມ {currency}" label. */
function subtotalCurrency(row: HTMLTableRowElement): string | null {
  const label = row.querySelectorAll("td")[0]?.textContent ?? "";
  const m = label.match(/([A-Z]{3})/);
  return m ? m[1] : null;
}

// Columns: [label, budget, spent, remaining]
const COLS = [1, 2, 3] as const;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PrintableReport — exported category totals reconcile like the on-screen summary", () => {
  it("sums each category row's kip equivalent to its matching per-currency subtotal", () => {
    // USD ×2 (multi-category grouping) + THB ×1 + LAK ×1.
    const categories = [
      cat(1, "USD", 100, 2_000_000, 1_500_000),
      cat(2, "USD", 50, 1_000_000, 800_000),
      cat(3, "THB", 10_000, 2_000_000, 500_000),
      cat(4, "LAK", 3_000_000, 3_000_000, 1_000_000),
    ];
    const { container } = renderReport(categories);

    // Fixture order drives tbody row order; map row index → currency.
    const rowCurrencies = categories.map((c) => c.currency);

    const rows = bodyRows(container);
    expect(rows.length).toBe(categories.length);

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

  it("sums per-currency subtotal kip equivalents exactly to the grand total (USD + LAK)", () => {
    // USD ×2 + LAK. Subtotals: USD budgetLak 3,000,000 / LAK 3,000,000 = 6,000,000
    //                          USD spentLak  2,300,000 / LAK 1,000,000 = 3,300,000
    //                          USD remaining   700,000 / LAK 2,000,000 = 2,700,000
    const { container } = renderReport([
      cat(1, "USD", 100, 2_000_000, 1_500_000),
      cat(2, "USD", 50, 1_000_000, 800_000),
      cat(3, "LAK", 3_000_000, 3_000_000, 1_000_000),
    ]);

    const rows = footerRows(container);
    // 2 currency subtotal rows (USD, LAK) + 1 grand total row.
    expect(rows.length).toBe(3);

    const subtotalRows = rows.slice(0, -1);
    const grandRow = rows[rows.length - 1];

    expect(subtotalRows.length).toBe(2);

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
    const { container } = renderReport([
      cat(1, "USD", 100, 2_000_000, 3_000_000),
      cat(2, "LAK", 1_000_000, 1_000_000, 1_500_000),
    ]);

    const rows = footerRows(container);
    expect(rows.length).toBe(3);

    const subtotalRows = rows.slice(0, -1);
    const grandRow = rows[rows.length - 1];

    const subRemainders = subtotalRows.map((row) => {
      const kip = parseKip(row.querySelectorAll("td")[3]);
      expect(kip).not.toBeNull();
      return kip ?? 0;
    });

    for (const r of subRemainders) {
      expect(r).toBeLessThan(0);
    }

    const grandCells = grandRow.querySelectorAll("td");
    const grandRemaining = parseKip(grandCells[3]);

    expect(grandRemaining).toBe(-1_500_000);
    expect(grandRemaining!).toBeLessThan(0);
    expect(grandCells[3].textContent).toContain("-1,500,000");

    expect(subRemainders.reduce((a, b) => a + b, 0)).toBe(grandRemaining);
  });

  it("renders no per-currency subtotal rows for a single-currency trip", () => {
    const { container } = renderReport([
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
