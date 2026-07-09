/**
 * Component tests for the settlement-style per-currency column groups in the
 * TripSummary category table (summary.tsx).
 *
 * The category table now renders one column GROUP per distinct currency. Each
 * group has three columns — Budget / Spent / Remaining — printed in the
 * category's own currency (via fmtOrig), with NO kip equivalent. A category row
 * only fills the group matching its currency; the other groups are blank. The
 * footer has a single grand-total row whose per-currency cells equal the sum of
 * the body rows in that currency.
 *
 * Currency order is deterministic (currencySubtotals sort): non-LAK currencies
 * alphabetically first, LAK always last.
 *
 * These tests assert:
 *  - Multi-currency: each currency group's grand-total budget/spent/remaining
 *    equals the sum of the body rows in that currency, in original units.
 *  - Per-row remaining styling: over-budget rows are red (text-destructive),
 *    healthy rows are green (text-success), branch is per-row.
 *  - Footer remaining styling reflects the net per-currency remaining sign.
 *  - Single-currency: exactly one column group is rendered.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  TripSummary as TripSummaryShape,
  Trip,
} from "@workspace/api-client-react";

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
 * Recovers the numeric amount from a table cell. fmtOrig prints a currency
 * symbol followed by a grouped number (e.g. "$150", "₭2,000,000"); this grabs
 * the signed number and strips commas. Returns null when the cell is blank.
 */
function parseNum(cell: Element): number | null {
  const text = (cell.textContent ?? "").trim();
  if (text === "") return null;
  const m = text.match(/-?[\d,]+(\.\d+)?/);
  if (!m) return null;
  return Number(m[0].replace(/,/g, ""));
}

function tableRoot(container: HTMLElement): HTMLElement {
  const root = container.querySelector<HTMLElement>(
    '[data-testid="category-table-container"]',
  );
  if (!root) throw new Error("category table container not found");
  return root;
}

function bodyRows(container: HTMLElement): HTMLTableRowElement[] {
  const tbody = tableRoot(container).querySelector("tbody");
  if (!tbody) return [];
  return Array.from(tbody.querySelectorAll("tr"));
}

function grandRow(container: HTMLElement): HTMLTableRowElement {
  const tfoot = tableRoot(container).querySelector("tfoot");
  const rows = tfoot ? Array.from(tfoot.querySelectorAll("tr")) : [];
  expect(rows.length).toBe(1);
  return rows[0] as HTMLTableRowElement;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — per-currency column groups reconcile to the grand total", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("sums each currency group's body cells to the grand-total cells in original units (USD + LAK)", () => {
    // Currency order: USD (non-LAK, alphabetical first), then LAK (always last).
    // USD group: budget $150, spent $115, remaining $35
    // LAK group: budget ₭3,000,000, spent ₭1,000,000, remaining ₭2,000,000
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 1_500_000), // spent $75, rem $25
      cat(2, "USD", 50, 1_000_000, 800_000), //    spent $40, rem $10
      cat(3, "LAK", 3_000_000, 3_000_000, 1_000_000),
    ]);

    const rows = bodyRows(container);
    expect(rows.length).toBe(3);

    // Body td layout: [No, Content, USD-B, USD-S, USD-R, LAK-B, LAK-S, LAK-R]
    const sumCol = (colIdx: number) =>
      rows.reduce((acc, row) => {
        const cell = row.querySelectorAll("td")[colIdx];
        return acc + (parseNum(cell) ?? 0);
      }, 0);

    // USD group body sums
    expect(sumCol(2)).toBe(150); // budget
    expect(sumCol(3)).toBe(115); // spent
    expect(sumCol(4)).toBe(35); //  remaining
    // LAK group body sums
    expect(sumCol(5)).toBe(3_000_000);
    expect(sumCol(6)).toBe(1_000_000);
    expect(sumCol(7)).toBe(2_000_000);

    // Grand-total row: [label(colspan2), USD-B, USD-S, USD-R, LAK-B, LAK-S, LAK-R]
    const g = grandRow(container).querySelectorAll("td");
    expect(parseNum(g[1])).toBe(150);
    expect(parseNum(g[2])).toBe(115);
    expect(parseNum(g[3])).toBe(35);
    expect(parseNum(g[4])).toBe(3_000_000);
    expect(parseNum(g[5])).toBe(1_000_000);
    expect(parseNum(g[6])).toBe(2_000_000);
  });

  it("leaves the non-matching currency group blank on each category row", () => {
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 1_500_000),
      cat(2, "LAK", 3_000_000, 3_000_000, 1_000_000),
    ]);

    const rows = bodyRows(container);
    // Row 0 is the USD category: USD group filled, LAK group blank.
    const usdRow = rows[0].querySelectorAll("td");
    expect(parseNum(usdRow[2])).toBe(100); // USD budget filled
    expect(parseNum(usdRow[5])).toBeNull(); // LAK budget blank
    expect(parseNum(usdRow[6])).toBeNull(); // LAK spent blank
    expect(parseNum(usdRow[7])).toBeNull(); // LAK remaining blank

    // Row 1 is the LAK category: LAK group filled, USD group blank.
    const lakRow = rows[1].querySelectorAll("td");
    expect(parseNum(lakRow[2])).toBeNull(); // USD budget blank
    expect(parseNum(lakRow[5])).toBe(3_000_000); // LAK budget filled
  });

  it("styles an over-budget category row red while a healthy one stays green (per-row branch)", () => {
    const { container } = renderSummary([
      cat(1, "LAK", 1_000_000, 1_000_000, 1_500_000), // remaining -500,000 (over)
      cat(2, "LAK", 2_000_000, 2_000_000, 500_000), //   remaining 1,500,000 (healthy)
    ]);

    const rows = bodyRows(container);
    expect(rows.length).toBe(2);

    // Single currency (LAK) → remaining is the 5th column [No,Content,B,S,R].
    const overCell = rows[0].querySelectorAll("td")[4];
    const healthyCell = rows[1].querySelectorAll("td")[4];

    expect(parseNum(overCell)).toBe(-500_000);
    expect(overCell.textContent).toContain("-500,000");
    expect(overCell.className).toContain("text-destructive");
    expect(overCell.className).not.toContain("text-success");

    expect(parseNum(healthyCell)).toBe(1_500_000);
    expect(healthyCell.className).toContain("text-success");
    expect(healthyCell.className).not.toContain("text-destructive");
  });

  it("marks a net-negative currency group's grand-total remaining as over budget", () => {
    // Single USD category, net over budget: remaining -$50 / ₭-1,000,000.
    const { container } = renderSummary([
      cat(1, "USD", 100, 2_000_000, 3_000_000),
    ]);

    const g = grandRow(container).querySelectorAll("td");
    // [label(colspan2), USD-B, USD-S, USD-R]
    const remCell = g[3];
    expect(parseNum(remCell)).toBe(-50);
    expect(remCell.textContent).toContain("-50");
    expect(remCell.className).toContain("text-destructive");
    expect(remCell.className).not.toContain("text-success");
  });

  it("reconciles the grand total when a LAK category has zero budget but real spend", () => {
    // Zero-allocation category (allocatedAmount === 0) still spends money — e.g.
    // an over-drawn reserve/per-diem row. rate falls back so the body cell shows
    // the raw kip amount; the footer subtotal must match, not drop to 0.
    const { container } = renderSummary([
      cat(1, "LAK", 2_000_000, 2_000_000, 500_000), //   budget ₭2M, spent ₭500k, rem ₭1.5M
      cat(2, "LAK", 0, 0, 300_000), //                   budget ₭0, spent ₭300k, rem -₭300k
    ]);

    const rows = bodyRows(container);
    expect(rows.length).toBe(2);

    // Single currency (LAK) → body td layout [No, Content, B, S, R].
    const sumCol = (colIdx: number) =>
      rows.reduce((acc, row) => {
        const cell = row.querySelectorAll("td")[colIdx];
        return acc + (parseNum(cell) ?? 0);
      }, 0);

    // The zero-budget row must still show its spend/remaining in the body.
    const zeroRow = rows[1].querySelectorAll("td");
    expect(parseNum(zeroRow[3])).toBe(300_000); // spent
    expect(parseNum(zeroRow[4])).toBe(-300_000); // remaining

    // Grand-total cells must equal the body sums (footer reconciles with rows).
    const g = grandRow(container).querySelectorAll("td");
    expect(parseNum(g[1])).toBe(sumCol(2)); // budget ₭2M
    expect(parseNum(g[2])).toBe(sumCol(3)); // spent ₭800k
    expect(parseNum(g[3])).toBe(sumCol(4)); // remaining ₭1.2M
    expect(parseNum(g[2])).toBe(800_000);
    expect(parseNum(g[3])).toBe(1_200_000);
  });

  it("renders exactly one column group for a single-currency trip", () => {
    const { container } = renderSummary([
      cat(1, "LAK", 3_000_000, 3_000_000, 1_000_000),
      cat(2, "LAK", 2_000_000, 2_000_000, 500_000),
    ]);

    // Body rows: [No, Content, B, S, R] → 5 cells (one currency group).
    const rows = bodyRows(container);
    expect(rows[0].querySelectorAll("td").length).toBe(5);

    // Grand-total row: [label(colspan2), B, S, R] → 4 cells.
    const g = grandRow(container).querySelectorAll("td");
    expect(g.length).toBe(4);
    expect(parseNum(g[1])).toBe(5_000_000);
    expect(parseNum(g[2])).toBe(1_500_000);
    expect(parseNum(g[3])).toBe(3_500_000);
  });
});
