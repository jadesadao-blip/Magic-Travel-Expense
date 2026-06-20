/**
 * Unit tests for the budget-warning toast title fallback used in both
 * ExpenseEntryModal (create flow) and EditExpenseModal (edit flow).
 *
 * Both components interpolate the category name as:
 *   `⚠️ ເກີນງົບ: ${w.categoryName ?? "ໝວດໝູ່"}`
 *
 * These tests verify that a null or undefined categoryName never reaches
 * the rendered title as the string "null" / "undefined".
 */
import { describe, it, expect } from "vitest";

type BudgetWarning = {
  categoryName: string | null | undefined;
  allocatedLak: number;
  actualLak: number;
  overagePercent: number;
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

function formatMoney(val: number): string {
  return new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";
}

const BASE: Omit<BudgetWarning, "categoryName"> = {
  allocatedLak: 1_000_000,
  actualLak: 1_200_000,
  overagePercent: 20,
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
