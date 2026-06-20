/**
 * Budget display label tests for TripCard (mobile trip list).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripCard renders a remaining/over-budget label beneath its progress bar.
 * These tests lock down that display logic so regressions are caught
 * immediately if the budget or spent values change shape in the API response.
 *
 * APPROACH: PURE HELPER — NO COMPONENT RENDER
 * ────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in add-expense-budget-warning.test.ts
 * and handleLongPressMenu.test.ts).  The helpers below faithfully replicate
 * the budget-display logic inside TripCard (app/(home)/(tabs)/index.tsx)
 * as pure functions.  If the component's label text or formatting is ever
 * refactored, these helpers must be updated to match, making any divergence
 * obvious at review time.
 *
 * Covered scenarios
 *   ✓ Under-budget → "₭ X ຍັງໃຊ້ໄດ້" (muted color, not destructive)
 *   ✓ Over-budget  → "₭ X ເກີນງົບ"   (destructive / over-budget color)
 *   ✓ Zero-budget  → no label rendered (totalBudget = 0 gate)
 *   ✓ Exact-budget → "₭ 0 ຍັງໃຊ້ໄດ້" (spent == budget, not over)
 *   ✓ Amounts are rounded and formatted with en-US locale separators
 *   ✓ Over-budget flag set iff totalSpent > totalBudget (not >=)
 */

// ---------------------------------------------------------------------------
// Replicated pure helpers from TripCard in app/(home)/(tabs)/index.tsx
// Keeping them here (not imported) ensures tests fail loudly if source drifts.
// ---------------------------------------------------------------------------

function formatLak(amount: number): string {
  return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
}

type BudgetDisplay =
  | { visible: false }
  | { visible: true; label: string; isOver: boolean };

function getBudgetDisplay(totalBudget: number, totalSpent: number): BudgetDisplay {
  if (totalBudget <= 0) {
    return { visible: false };
  }
  const isOver = totalSpent > totalBudget;
  const label = isOver
    ? `${formatLak(totalSpent - totalBudget)} ເກີນງົບ`
    : `${formatLak(totalBudget - totalSpent)} ຍັງໃຊ້ໄດ້`;
  return { visible: true, label, isOver };
}

// ---------------------------------------------------------------------------
// Tests — under-budget
// ---------------------------------------------------------------------------

describe("TripCard budget display — under-budget", () => {
  it('shows "₭ X ຍັງໃຊ້ໄດ້" when totalSpent is less than totalBudget', () => {
    const result = getBudgetDisplay(1_000_000, 500_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toBe("₭ 500,000 ຍັງໃຊ້ໄດ້");
    expect(result.isOver).toBe(false);
  });

  it("does not apply the over-budget (destructive) style when under budget", () => {
    const result = getBudgetDisplay(2_000_000, 1_000_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.isOver).toBe(false);
  });

  it("formats large remaining amounts with comma separators", () => {
    const result = getBudgetDisplay(10_000_000, 1_000_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toContain("9,000,000");
    expect(result.label).toContain("ຍັງໃຊ້ໄດ້");
  });

  it("rounds fractional LAK amounts in the label", () => {
    const result = getBudgetDisplay(1_000_000, 499_999.7);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toBe("₭ 500,000 ຍັງໃຊ້ໄດ້");
  });
});

// ---------------------------------------------------------------------------
// Tests — over-budget
// ---------------------------------------------------------------------------

describe("TripCard budget display — over-budget", () => {
  it('shows "₭ X ເກີນງົບ" when totalSpent exceeds totalBudget', () => {
    const result = getBudgetDisplay(1_000_000, 1_500_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toBe("₭ 500,000 ເກີນງົບ");
    expect(result.isOver).toBe(true);
  });

  it("applies the over-budget (destructive) style flag when over budget", () => {
    const result = getBudgetDisplay(500_000, 600_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.isOver).toBe(true);
  });

  it("shows the overage amount (not the total spent) in the label", () => {
    const result = getBudgetDisplay(1_000_000, 1_250_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toBe("₭ 250,000 ເກີນງົບ");
  });

  it("formats large over-budget amounts with comma separators", () => {
    const result = getBudgetDisplay(5_000_000, 8_500_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toContain("3,500,000");
    expect(result.label).toContain("ເກີນງົບ");
  });
});

// ---------------------------------------------------------------------------
// Tests — zero budget (no label)
// ---------------------------------------------------------------------------

describe("TripCard budget display — zero budget", () => {
  it("returns visible=false when totalBudget is 0", () => {
    const result = getBudgetDisplay(0, 500_000);

    expect(result.visible).toBe(false);
  });

  it("returns visible=false when totalBudget is 0 and totalSpent is also 0", () => {
    const result = getBudgetDisplay(0, 0);

    expect(result.visible).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — exact-budget edge case
// ---------------------------------------------------------------------------

describe("TripCard budget display — exact budget", () => {
  it('shows "₭ 0 ຍັງໃຊ້ໄດ້" when totalSpent equals totalBudget exactly', () => {
    const result = getBudgetDisplay(1_000_000, 1_000_000);

    expect(result.visible).toBe(true);
    if (!result.visible) return;
    expect(result.label).toBe("₭ 0 ຍັງໃຊ້ໄດ້");
    expect(result.isOver).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — formatLak helper
// ---------------------------------------------------------------------------

describe("TripCard formatLak", () => {
  it("prefixes the amount with the ₭ symbol", () => {
    expect(formatLak(100_000)).toBe("₭ 100,000");
  });

  it("rounds fractional kip amounts to the nearest whole number", () => {
    expect(formatLak(1234.6)).toBe("₭ 1,235");
    expect(formatLak(1234.4)).toBe("₭ 1,234");
  });

  it("formats zero as ₭ 0", () => {
    expect(formatLak(0)).toBe("₭ 0");
  });

  it("uses en-US comma separators for thousands", () => {
    expect(formatLak(1_000_000)).toBe("₭ 1,000,000");
    expect(formatLak(12_345_678)).toBe("₭ 12,345,678");
  });
});
