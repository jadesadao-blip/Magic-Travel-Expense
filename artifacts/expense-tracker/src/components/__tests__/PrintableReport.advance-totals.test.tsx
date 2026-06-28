/**
 * Reconciliation tests for the Advance Cash Disbursements table in
 * PrintableReport.tsx — the component that renders the PDF/Excel export users
 * actually file.
 *
 * A sibling suite (PrintableReport.category-totals.test.tsx) already proves the
 * *category* table's per-currency subtotals reconcile to its grand total. The
 * advance-cash table (PrintableReport.tsx ~222–297) is a SEPARATE table with
 * its own per-currency disbursement subtotal rows ("ລວມ {currency}") and a
 * grand "ລວມທັງໝົດ (Total Advance)" row. That money math was previously
 * unverified — if the per-currency breakdown ever drifts from the grand total,
 * the filed report could silently contradict itself.
 *
 * These tests assert, against a multi-currency advanceCashRecords fixture
 * (USD ×2 + LAK, length ≥ 2 so the breakdown renders):
 *
 *  - Each per-currency subtotal row's ORIGINAL amount equals the sum of that
 *    currency's record amounts.
 *  - Each per-currency subtotal row's KIP equivalent (shown only for non-LAK)
 *    equals the sum of that currency's record kip (amountLak) values.
 *  - The per-currency kip equivalents (using the original amount for the LAK
 *    row, whose kip cell shows "—" because LAK is already kip) sum exactly to
 *    the grand "Total Advance" row's kip value.
 *
 * Implementation notes:
 *  - The kip glyph "₭" is U+20AD; matched via "\u20AD" to avoid source-file
 *    encoding drift. fmtMoney prints kip with Intl.NumberFormat("en-LA")
 *    (comma grouping) plus a trailing " ₭"; parseKip recovers the integer
 *    immediately preceding the first "₭" and strips commas.
 *  - fmtOrig prints the original amount with a leading currency symbol; parseOrig
 *    strips every non-numeric character (keeping digits, comma, dot, minus) and
 *    drops commas.
 *  - The advance table is located via the ASCII "(Advance Cash Disbursements)"
 *    fragment in its heading so the lookup does not depend on Lao-character
 *    encoding and is never confused with the category or trip-context tables.
 *  - Subtotal rows are every footer row except the last (the grand total).
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import type { TripSummary as TripSummaryShape } from "@workspace/api-client-react";

import PrintableReport from "../PrintableReport";

const KIP = "\u20AD";

type AdvanceRecord = NonNullable<TripSummaryShape["advanceCashRecords"]>[number];

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function rec(
  id: number,
  currency: string,
  amount: number,
  amountLak: number,
): AdvanceRecord {
  return {
    id,
    tripId: 42,
    givenById: null,
    givenByName: `Giver ${id}`,
    givenAt: "2026-01-10T00:00:00Z",
    amount,
    amountLak,
    currency,
    exchangeRate: amount > 0 ? amountLak / amount : 1,
    note: null,
    createdAt: "2026-01-10T00:00:00Z",
  } as AdvanceRecord;
}

function makeSummary(
  advanceCashRecords: AdvanceRecord[],
  totalAdvanceLak: number,
): TripSummaryShape {
  return {
    tripId: 42,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 0,
    totalSpent: 0,
    balance: 0,
    balanceType: "BALANCED" as const,
    categories: [],
    days: [],
    totalAdvanceLak,
    remainingAdvanceLak: totalAdvanceLak,
    advanceCashRecords,
  } as TripSummaryShape;
}

function renderReport(records: AdvanceRecord[], totalAdvanceLak: number) {
  return render(<PrintableReport summary={makeSummary(records, totalAdvanceLak)} />);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Recovers the integer kip amount preceding the first "₭"; null if none. */
function parseKip(cell: Element): number | null {
  const text = cell.textContent ?? "";
  const re = new RegExp(`(-?[\\d,]+)\\s*${KIP}`);
  const m = text.match(re);
  if (!m) return null;
  return Number(m[1].replace(/,/g, ""));
}

/** Recovers the numeric original amount from a fmtOrig cell ("$800.00"). */
function parseOrig(cell: Element): number {
  const text = (cell.textContent ?? "").replace(/[^0-9.,-]/g, "").replace(/,/g, "");
  return Number(text);
}

/**
 * Locates the advance-cash table via the ASCII fragment in its heading so the
 * lookup does not depend on Lao-character encoding and is never confused with
 * the category or trip-context tables.
 */
function advanceTable(container: HTMLElement): HTMLTableElement {
  const heading = Array.from(container.querySelectorAll("h2")).find((h) =>
    (h.textContent ?? "").includes("(Advance Cash Disbursements)"),
  );
  if (!heading) throw new Error("advance table heading not found");
  const table = heading.nextElementSibling;
  if (!(table instanceof HTMLTableElement)) {
    throw new Error("advance table not found after heading");
  }
  return table;
}

function footerRows(container: HTMLElement): HTMLTableRowElement[] {
  const tfoot = advanceTable(container).querySelector("tfoot");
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

describe("PrintableReport — exported advance-cash totals reconcile to their breakdown", () => {
  // USD ×2 (multi-record grouping) + LAK ×1, length 3 so the breakdown renders.
  //   USD: 500 -> 9,000,000 ₭ and 300 -> 5,400,000 ₭  => 800 / 14,400,000
  //   LAK: 4,000,000 (== its own kip)
  // Grand Total Advance (kip) = 14,400,000 + 4,000,000 = 18,400,000.
  const RECORDS = [
    rec(1, "USD", 500, 9_000_000),
    rec(2, "USD", 300, 5_400_000),
    rec(3, "LAK", 4_000_000, 4_000_000),
  ];
  const GRAND_TOTAL_LAK = 18_400_000;

  it("sums each currency's record amounts (original + kip) to its subtotal row", () => {
    const { container } = renderReport(RECORDS, GRAND_TOTAL_LAK);

    // Expected per-currency sums derived from the fixture.
    const expectedOrig = new Map<string, number>();
    const expectedLak = new Map<string, number>();
    for (const r of RECORDS) {
      expectedOrig.set(r.currency, (expectedOrig.get(r.currency) ?? 0) + r.amount);
      expectedLak.set(r.currency, (expectedLak.get(r.currency) ?? 0) + r.amountLak);
    }

    const subtotalRows = footerRows(container).slice(0, -1);
    // One subtotal row per distinct currency (USD, LAK).
    expect(subtotalRows.length).toBe(expectedOrig.size);

    const seen: string[] = [];
    for (const row of subtotalRows) {
      const currency = subtotalCurrency(row);
      expect(currency).not.toBeNull();
      const cells = row.querySelectorAll("td");

      // cells: [label(colspan2), amount(orig), kip-or-"—"]
      expect(parseOrig(cells[1])).toBe(expectedOrig.get(currency!));

      if (currency !== "LAK") {
        // Non-LAK rows print a kip equivalent; it must equal the summed amountLak.
        expect(parseKip(cells[2])).toBe(expectedLak.get(currency!));
      } else {
        // LAK rows show "—" (already kip), so there is no separate kip value.
        expect(parseKip(cells[2])).toBeNull();
      }
      seen.push(currency!);
    }

    expect(seen.sort()).toEqual(["LAK", "USD"]);
  });

  it("sums the per-currency kip equivalents exactly to the grand Total Advance row", () => {
    const { container } = renderReport(RECORDS, GRAND_TOTAL_LAK);

    const rows = footerRows(container);
    // 2 currency subtotal rows (USD, LAK) + 1 grand total row.
    expect(rows.length).toBe(3);

    const subtotalRows = rows.slice(0, -1);
    const grandRow = rows[rows.length - 1];

    // Kip equivalent per currency: the printed kip for non-LAK, the original
    // amount for LAK (whose kip cell shows "—" because LAK already IS kip).
    const summedKip = subtotalRows.reduce((acc, row) => {
      const currency = subtotalCurrency(row);
      const cells = row.querySelectorAll("td");
      const kip = currency !== "LAK" ? parseKip(cells[2]) : parseOrig(cells[1]);
      expect(kip).not.toBeNull();
      return acc + (kip ?? 0);
    }, 0);

    // Grand total row: [label(colspan3), kip].
    const grandCells = grandRow.querySelectorAll("td");
    const grandKip = parseKip(grandCells[grandCells.length - 1]);

    expect(grandKip).toBe(GRAND_TOTAL_LAK);
    expect(summedKip).toBe(grandKip);
  });

  it("renders no per-currency subtotal rows for a single-currency advance", () => {
    // Single currency (USD ×2) -> breakdown is suppressed; only grand total.
    const { container } = renderReport(
      [rec(1, "USD", 500, 9_000_000), rec(2, "USD", 300, 5_400_000)],
      14_400_000,
    );

    const rows = footerRows(container);
    expect(rows.length).toBe(1);

    const grandCells = rows[0].querySelectorAll("td");
    expect(parseKip(grandCells[grandCells.length - 1])).toBe(14_400_000);
  });
});
