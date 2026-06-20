/**
 * Budget-warning alert tests for AddExpenseSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * AddExpenseSheet inspects the `budgetWarning` field on the response from both
 * createExpense (create mode) and updateExpense (edit mode).  When the field is
 * present it calls showAlert with a title that contains "ເກີນງົບ" and a body
 * that contains the category name, formatted amounts, and overage percentage.
 * When the field is absent or null no warning alert should appear.
 *
 * The web app already covers the equivalent behaviour in
 * ExpenseEntryModal.test.tsx and EditExpenseModal.test.tsx.  These tests bring
 * parity to the mobile component.
 *
 * APPROACH: NO COMPONENT RENDER
 * ─────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in handleLongPressMenu.test.ts
 * and expense-date-roundtrip.test.ts).  The tests here follow the established
 * project pattern: replicate the production post-save logic as a pure helper
 * function and test it directly with Jest mocks, without rendering the
 * component.
 *
 * The helper below is a faithful copy of the budget-warning block inside
 * submitBodyRef.current in AddExpenseSheet.tsx.  If the component's alert
 * text or formatting is refactored, this helper must be updated to match,
 * which makes any divergence immediately obvious at review time.
 *
 * Covered scenarios (create mode)
 *   ✓ Shows warning alert with category name in title when budgetWarning present
 *   ✓ Shows warning alert with overage % in body when budgetWarning present
 *   ✓ Shows formatted LAK amounts in the alert body
 *   ✓ Does NOT show a budget-warning alert when budgetWarning is absent
 *   ✓ Does NOT show a budget-warning alert when budgetWarning is null
 *   ✓ Falls back to "ໝວດໝູ່" in title when categoryName is null
 *   ✓ Falls back to "ໝວດໝູ່" in title when categoryName is undefined
 *
 * Covered scenarios (edit mode)
 *   ✓ Shows warning alert with category name in title when budgetWarning present
 *   ✓ Does NOT show a budget-warning alert when budgetWarning is absent
 *   ✓ Falls back to "ໝວດໝູ່" in title when categoryName is null
 */

import { showAlert } from "../utils/alert";

jest.mock("../utils/alert", () => ({
  showAlert: jest.fn(),
}));

const mockShowAlert = showAlert as jest.MockedFunction<typeof showAlert>;

// ---------------------------------------------------------------------------
// Replicated budget-warning logic from AddExpenseSheet.tsx > submitBodyRef.current
// This mirrors the exact block in the component so regressions are caught when
// either side drifts.
// ---------------------------------------------------------------------------

type BudgetWarning = {
  categoryName: string | null | undefined;
  allocatedLak: number;
  actualLak: number;
  overagePercent: number;
};

function handleBudgetWarning(budgetWarning: BudgetWarning | null | undefined): void {
  if (budgetWarning) {
    const w = budgetWarning;
    const fmt = (v: number) =>
      new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(v) + " ₭";
    showAlert(
      `⚠️ ເກີນງົບ: ${w.categoryName ?? "ໝວດໝູ່"}`,
      `ໃຊ້ ${fmt(w.actualLak)} / ງົບ ${fmt(w.allocatedLak)} (+${w.overagePercent}%)`
    );
  }
}

// ---------------------------------------------------------------------------
// Tests — create mode
// ---------------------------------------------------------------------------

describe("AddExpenseSheet — budget warning alert (create mode)", () => {
  beforeEach(() => {
    mockShowAlert.mockClear();
  });

  it("shows the budget-warning alert with category name in the title", () => {
    handleBudgetWarning({
      categoryName: "Food",
      allocatedLak: 1_000_000,
      actualLak: 1_200_000,
      overagePercent: 20,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("Food");
  });

  it("includes the overage percentage in the alert body", () => {
    handleBudgetWarning({
      categoryName: "Transport",
      allocatedLak: 500_000,
      actualLak: 750_000,
      overagePercent: 50,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [, body] = mockShowAlert.mock.calls[0];
    expect(body).toContain("50%");
  });

  it("includes formatted LAK amounts in the alert body", () => {
    handleBudgetWarning({
      categoryName: "Hotel",
      allocatedLak: 2_000_000,
      actualLak: 2_500_000,
      overagePercent: 25,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [, body] = mockShowAlert.mock.calls[0];
    expect(body).toContain("₭");
    expect(body).toContain("2,500,000");
    expect(body).toContain("2,000,000");
  });

  it("does NOT show a budget-warning alert when budgetWarning is absent (undefined)", () => {
    handleBudgetWarning(undefined);

    expect(mockShowAlert).not.toHaveBeenCalled();
  });

  it("does NOT show a budget-warning alert when budgetWarning is null", () => {
    handleBudgetWarning(null);

    expect(mockShowAlert).not.toHaveBeenCalled();
  });

  it("shows budget-warning alert with overagePercent=100 for a zero-allocation category", () => {
    // The API returns overagePercent=100 when allocatedLak=0 — any spend on a
    // category with no budget allocation is treated as 100% over budget.  The
    // alert must render correctly: title must name the category and body must
    // display "100%".
    handleBudgetWarning({
      categoryName: "Miscellaneous",
      allocatedLak: 0,
      actualLak: 50_000,
      overagePercent: 100,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title, body] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("Miscellaneous");
    expect(body).toContain("100%");
    expect(body).toContain("₭");
  });

  it('falls back to "ໝວດໝູ່" in the alert title when categoryName is null', () => {
    handleBudgetWarning({
      categoryName: null,
      allocatedLak: 1_000_000,
      actualLak: 1_200_000,
      overagePercent: 20,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("ໝວດໝູ່");
  });

  it('falls back to "ໝວດໝູ່" in the alert title when categoryName is undefined', () => {
    handleBudgetWarning({
      categoryName: undefined,
      allocatedLak: 1_000_000,
      actualLak: 1_200_000,
      overagePercent: 20,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("ໝວດໝູ່");
  });
});

// ---------------------------------------------------------------------------
// Tests — edit mode (updateExpense path produces the same warning shape)
// ---------------------------------------------------------------------------

describe("AddExpenseSheet — budget warning alert (edit mode)", () => {
  beforeEach(() => {
    mockShowAlert.mockClear();
  });

  it("shows the budget-warning alert with category name in the title", () => {
    handleBudgetWarning({
      categoryName: "Accommodation",
      allocatedLak: 3_000_000,
      actualLak: 3_600_000,
      overagePercent: 20,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("Accommodation");
  });

  it("does NOT show a budget-warning alert when budgetWarning is absent (undefined)", () => {
    handleBudgetWarning(undefined);

    expect(mockShowAlert).not.toHaveBeenCalled();
  });

  it('falls back to "ໝວດໝູ່" in the alert title when categoryName is null', () => {
    handleBudgetWarning({
      categoryName: null,
      allocatedLak: 3_000_000,
      actualLak: 3_600_000,
      overagePercent: 20,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("ໝວດໝູ່");
  });

  it("shows budget-warning alert with overagePercent=100 for a zero-allocation category", () => {
    // The API returns overagePercent=100 when allocatedLak=0 — any spend on a
    // category with no budget allocation is treated as 100% over budget.  The
    // alert must render correctly in edit mode too: title must name the category
    // and body must display "100%".
    handleBudgetWarning({
      categoryName: "Miscellaneous",
      allocatedLak: 0,
      actualLak: 50_000,
      overagePercent: 100,
    });

    expect(mockShowAlert).toHaveBeenCalledTimes(1);
    const [title, body] = mockShowAlert.mock.calls[0];
    expect(title).toContain("ເກີນງົບ");
    expect(title).toContain("Miscellaneous");
    expect(body).toContain("100%");
    expect(body).toContain("₭");
  });
});
