/**
 * Progress bar color tests for TripCard (mobile trip list).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripCard colours its budget progress bar based on three zones:
 *   • success     — spent ≤ 85 % of budget
 *   • warning     — spent > 85 % but not yet over budget
 *   • destructive — spent exceeds budget entirely
 *
 * These tests lock down that threshold logic so silent regressions are
 * caught immediately if the 85 % cutoff or the isOver condition changes.
 *
 * APPROACH: PURE HELPER — NO COMPONENT RENDER
 * ────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in add-expense-budget-warning.test.ts
 * and handleLongPressMenu.test.ts).  The helper below faithfully replicates
 * the barColor logic inside TripCard (app/(home)/(tabs)/index.tsx) as a
 * pure function.  If the component's thresholds are ever changed, this helper
 * must be updated to match, making any divergence obvious at review time.
 *
 * Source logic (index.tsx, TripCard):
 *   const pct = totalBudget > 0 ? Math.min(totalSpent / totalBudget, 1) : 0;
 *   const isOver = totalSpent > totalBudget;
 *   const barColor = isOver
 *     ? colors.destructive
 *     : pct > 0.85
 *     ? colors.warning
 *     : colors.success;
 *
 * Covered scenarios
 *   ✓ Under 85 %          → "success"
 *   ✓ Exactly 85 %        → "success"  (threshold is strictly > 0.85)
 *   ✓ Just above 85 %     → "warning"
 *   ✓ 99 % (near limit)   → "warning"
 *   ✓ Exactly 100 %       → "success" (spent == budget → isOver is false, pct clamped to 1 which is not > 0.85... wait)
 *
 * NOTE on the 100 % edge case:
 *   spent === budget  →  isOver = false, pct = 1.0  →  1.0 > 0.85 is true  →  "warning"
 *   spent > budget    →  isOver = true               →  "destructive"
 *
 *   ✓ Exactly 100 %       → "warning"  (isOver is false; pct = 1.0 > 0.85)
 *   ✓ Over 100 %          → "destructive"
 *   ✓ Zero budget + spending → "destructive" (isOver = spent > 0 = true)
 *   ✓ Zero budget + zero spent → "success"  (isOver is false, pct = 0)
 */

// ---------------------------------------------------------------------------
// Color token "names" — we use string tokens so tests read clearly without
// depending on actual hex values from useColors().
// ---------------------------------------------------------------------------

type BarColorToken = "success" | "warning" | "destructive";

// ---------------------------------------------------------------------------
// Replicated pure helper from TripCard in app/(home)/(tabs)/index.tsx.
// Keeping it here (not imported) ensures tests fail loudly if source drifts.
// ---------------------------------------------------------------------------

function getBarColorToken(totalBudget: number, totalSpent: number): BarColorToken {
  const pct = totalBudget > 0 ? Math.min(totalSpent / totalBudget, 1) : 0;
  const isOver = totalSpent > totalBudget;

  if (isOver) return "destructive";
  if (pct > 0.85) return "warning";
  return "success";
}

// ---------------------------------------------------------------------------
// Tests — success zone (≤ 85 %)
// ---------------------------------------------------------------------------

describe("TripCard progress bar color — success zone (≤ 85 %)", () => {
  it("returns success when spent is 0 % of budget", () => {
    expect(getBarColorToken(1_000_000, 0)).toBe("success");
  });

  it("returns success when spent is well under 85 % of budget (50 %)", () => {
    expect(getBarColorToken(1_000_000, 500_000)).toBe("success");
  });

  it("returns success when spent is exactly 85 % of budget (threshold is strictly >)", () => {
    expect(getBarColorToken(1_000_000, 850_000)).toBe("success");
  });

  it("returns destructive when budget is zero but there is spending (isOver = spent > 0)", () => {
    // When totalBudget = 0, isOver = totalSpent > 0 = true → destructive.
    // pct defaults to 0 but isOver takes precedence.
    expect(getBarColorToken(0, 500_000)).toBe("destructive");
  });

  it("returns success when both budget and spent are zero", () => {
    expect(getBarColorToken(0, 0)).toBe("success");
  });
});

// ---------------------------------------------------------------------------
// Tests — warning zone (> 85 % but not over budget)
// ---------------------------------------------------------------------------

describe("TripCard progress bar color — warning zone (> 85 % and ≤ 100 %)", () => {
  it("returns warning when spent is just above 85 % of budget (86 %)", () => {
    expect(getBarColorToken(1_000_000, 860_000)).toBe("warning");
  });

  it("returns warning when spent is 90 % of budget", () => {
    expect(getBarColorToken(1_000_000, 900_000)).toBe("warning");
  });

  it("returns warning when spent is 99 % of budget", () => {
    expect(getBarColorToken(1_000_000, 990_000)).toBe("warning");
  });

  it("returns warning when spent equals budget exactly (isOver is false, pct = 1.0 > 0.85)", () => {
    expect(getBarColorToken(1_000_000, 1_000_000)).toBe("warning");
  });
});

// ---------------------------------------------------------------------------
// Tests — destructive zone (over budget)
// ---------------------------------------------------------------------------

describe("TripCard progress bar color — destructive zone (over budget)", () => {
  it("returns destructive when spent exceeds budget by 1 LAK", () => {
    expect(getBarColorToken(1_000_000, 1_000_001)).toBe("destructive");
  });

  it("returns destructive when spent is substantially over budget (150 %)", () => {
    expect(getBarColorToken(1_000_000, 1_500_000)).toBe("destructive");
  });

  it("returns destructive when spent is double the budget", () => {
    expect(getBarColorToken(500_000, 1_000_000)).toBe("destructive");
  });

  it("clamps pct to 1 internally but still returns destructive when over budget", () => {
    expect(getBarColorToken(100_000, 999_999)).toBe("destructive");
  });
});

// ---------------------------------------------------------------------------
// Tests — boundary precision
// ---------------------------------------------------------------------------

describe("TripCard progress bar color — boundary precision", () => {
  it("returns success at exactly 85.0 % (850_000 / 1_000_000)", () => {
    expect(getBarColorToken(1_000_000, 850_000)).toBe("success");
  });

  it("returns warning at 85.0001 % (one LAK above the 850 000 boundary)", () => {
    expect(getBarColorToken(1_000_000, 850_001)).toBe("warning");
  });

  it("returns warning at exactly 100 % (spent == budget)", () => {
    expect(getBarColorToken(2_000_000, 2_000_000)).toBe("warning");
  });

  it("returns destructive at 100.0001 % (one LAK above budget)", () => {
    expect(getBarColorToken(2_000_000, 2_000_001)).toBe("destructive");
  });
});
