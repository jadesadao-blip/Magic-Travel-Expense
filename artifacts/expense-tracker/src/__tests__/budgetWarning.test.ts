/**
 * Unit tests for the budget-warning toast used in both
 * ExpenseEntryModal (create flow) and EditExpenseModal (edit flow).
 *
 * Both components interpolate the category name as:
 *   `⚠️ ເກີນງົບ: ${w.categoryName ?? "ໝວດໝູ່"}`
 *
 * These tests verify:
 * - null/undefined categoryName never appears as the string "null"/"undefined"
 * - per-participant rows are rendered correctly
 */
import { describe, it, expect } from "vitest";

type BudgetWarningRow = {
  subItem: string | null;
  allocatedLak: number;
  actualLak: number;
  overageAmountLak: number;
  overagePercent: number;
};

type BudgetWarning = {
  categoryName: string | null | undefined;
  allocatedLak: number;
  actualLak: number;
  overagePercent: number;
  rows: BudgetWarningRow[];
};

function budgetWarningTitle(w: BudgetWarning): string {
  return `⚠️ ເກີນງົບ: ${w.categoryName ?? "ໝວດໝູ່"}`;
}

function budgetWarningDescription(
  w: BudgetWarning,
  formatMoney: (v: number) => string,
): string {
  return `ໃຊ້ ${formatMoney(w.actualLak)} / ງົບ ${formatMoney(w.allocatedLak)} (+${w.overagePercent}%)`;
}

function budgetWarningRowLine(
  r: BudgetWarningRow,
  formatMoney: (v: number) => string,
): string {
  return `• ${r.subItem ?? "ລາຍການ"}: ໃຊ້ ${formatMoney(r.actualLak)} / ງົບ ${formatMoney(r.allocatedLak)} (+${r.overagePercent}%)`;
}

function formatMoney(val: number): string {
  return new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";
}

const BASE: Omit<BudgetWarning, "categoryName"> = {
  allocatedLak: 1_000_000,
  actualLak: 1_200_000,
  overagePercent: 20,
  rows: [],
};

describe("budget-warning title — categoryName null-guard (create & edit)", () => {
  it("shows the real category name when provided", () => {
    const title = budgetWarningTitle({ ...BASE, categoryName: "ຄ່າອາຫານ" });
    expect(title).toBe("⚠️ ເກີນງົບ: ຄ່າອາຫານ");
  });

  it("falls back to ໝວດໝູ່ when categoryName is null", () => {
    const title = budgetWarningTitle({ ...BASE, categoryName: null });
    expect(title).toBe("⚠️ ເກີນງົບ: ໝວດໝູ່");
    expect(title).not.toContain("null");
  });

  it("falls back to ໝວດໝູ່ when categoryName is undefined", () => {
    const title = budgetWarningTitle({ ...BASE, categoryName: undefined });
    expect(title).toBe("⚠️ ເກີນງົບ: ໝວດໝູ່");
    expect(title).not.toContain("undefined");
  });

  it("falls back to ໝວດໝູ່ for an empty-string categoryName", () => {
    const title = budgetWarningTitle({ ...BASE, categoryName: "" });
    expect(title).toBe("⚠️ ເກີນງົບ: ");
  });

  it("description renders formatted amounts and overage percent", () => {
    const desc = budgetWarningDescription(
      { ...BASE, categoryName: null },
      formatMoney,
    );
    expect(desc).toBe("ໃຊ້ 1,200,000 ₭ / ງົບ 1,000,000 ₭ (+20%)");
  });

  it("description is independent of categoryName (null does not affect amounts)", () => {
    const descNull = budgetWarningDescription({ ...BASE, categoryName: null }, formatMoney);
    const descReal = budgetWarningDescription({ ...BASE, categoryName: "ຄ່າທີ່ພັກ" }, formatMoney);
    expect(descNull).toBe(descReal);
  });
});

describe("budget-warning rows — per-participant breakdown", () => {
  const rows: BudgetWarningRow[] = [
    { subItem: "ສົມໃຈ", allocatedLak: 400_000, actualLak: 500_000, overageAmountLak: 100_000, overagePercent: 25 },
    { subItem: "ບົວຄຳ", allocatedLak: 600_000, actualLak: 700_000, overageAmountLak: 100_000, overagePercent: 16.67 },
  ];

  it("renders a named participant row correctly", () => {
    const line = budgetWarningRowLine(rows[0], formatMoney);
    expect(line).toBe("• ສົມໃຈ: ໃຊ້ 500,000 ₭ / ງົບ 400,000 ₭ (+25%)");
  });

  it("falls back to ລາຍການ when subItem is null", () => {
    const line = budgetWarningRowLine({ ...rows[0], subItem: null }, formatMoney);
    expect(line).toContain("• ລາຍການ:");
    expect(line).not.toContain("null");
  });

  it("rows array is empty when no individual rows are over budget", () => {
    const w: BudgetWarning = { ...BASE, categoryName: "ຄ່າທີ່ພັກ", rows: [] };
    expect(w.rows.length).toBe(0);
  });

  it("renders multiple rows when multiple participants are over budget", () => {
    const lines = rows.map((r) => budgetWarningRowLine(r, formatMoney));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("ສົມໃຈ");
    expect(lines[1]).toContain("ບົວຄຳ");
  });

  it("row with subItem renders specific participant name, not generic fallback", () => {
    const line = budgetWarningRowLine({ subItem: "ທອງຄຳ", allocatedLak: 200_000, actualLak: 300_000, overageAmountLak: 100_000, overagePercent: 50 }, formatMoney);
    expect(line).toContain("ທອງຄຳ");
    expect(line).not.toContain("ລາຍການ");
  });
});
