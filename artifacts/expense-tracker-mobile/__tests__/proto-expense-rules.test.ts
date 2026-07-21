/**
 * Rules for the expense entry form.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Each rule here decides what someone is actually reimbursed, and each fails
 * silently — the screen renders happily either way:
 *
 *  • An uneven split that loses or invents kip on every shared bill.
 *  • A custom split that does not add up to what was paid.
 *  • A per-person hotel charge above the traveller's entitlement.
 *  • A no-receipt claim saved without the note that makes it auditable.
 */

import type { Participant } from "@/components/proto/budgetEngine";
import {
  ACCOMMODATION_CATEGORY,
  advanceStatus,
  autoDescription,
  checkAccommodationRates,
  splitEqually,
  validateExpense,
  validateSplit,
  type FormState,
} from "@/components/proto/expenseRules";

const person = (id: string, level: number): Participant => ({
  id,
  name: `P${id}`,
  level,
  gender: "MALE",
});

const baseForm = (over: Partial<FormState> = {}): FormState => ({
  amountLak: 100_000,
  category: "ຄ່າອາຫານ",
  description: "ອາຫານທ່ຽງ",
  note: "",
  isNoBill: false,
  occupantIds: [],
  travellerIds: [],
  splitMethod: "EQUAL",
  customShares: [],
  advanceSubCategory: "",
  ...over,
});

describe("splitting an amount", () => {
  it("divides evenly when it can", () => {
    expect(splitEqually(90_000, 3)).toEqual([30_000, 30_000, 30_000]);
  });

  it("never loses or invents money on an uneven split", () => {
    for (const [amount, count] of [
      [100_000, 3],
      [1, 4],
      [999_999, 7],
      [250_001, 2],
    ] as const) {
      const shares = splitEqually(amount, count);
      expect(shares).toHaveLength(count);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });

  it("keeps shares within one kip of each other", () => {
    const shares = splitEqually(100_000, 3);
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
  });

  it("returns nothing for a non-positive headcount", () => {
    expect(splitEqually(100_000, 0)).toEqual([]);
  });
});

describe("validating a custom split", () => {
  it("accepts shares that sum to the amount paid", () => {
    expect(validateSplit([60_000, 40_000], 100_000)).toBeNull();
  });

  it("reports a shortfall with the exact difference", () => {
    const issue = validateSplit([40_000, 40_000], 100_000);
    expect(issue?.kind).toBe("SUM_MISMATCH");
    expect(issue?.difference).toBe(-20_000);
  });

  it("reports an overshoot", () => {
    expect(validateSplit([80_000, 40_000], 100_000)?.difference).toBe(20_000);
  });

  it("rejects an empty occupant list and negative shares", () => {
    expect(validateSplit([], 100_000)?.kind).toBe("NO_OCCUPANTS");
    expect(validateSplit([-1, 100_001], 100_000)?.kind).toBe("NEGATIVE_SHARE");
  });
});

describe("accommodation rate check", () => {
  it("passes when everyone is within entitlement", () => {
    // L5 is entitled to 600,000/night; 2 nights at 400,000 each = 800,000.
    const warnings = checkAccommodationRates([person("a", 5)], [800_000], 2);
    expect(warnings).toEqual([]);
  });

  it("flags an occupant charged above their nightly entitlement", () => {
    // L3 is entitled to 500,000/night; this bills 600,000/night over 2 nights.
    const [warning] = checkAccommodationRates([person("a", 3)], [1_200_000], 2);
    expect(warning.entitled).toBe(500_000);
    expect(warning.charged).toBe(600_000);
    expect(warning.overBy).toBe(100_000);
  });

  it("reports every offender, not just the first", () => {
    const warnings = checkAccommodationRates(
      [person("a", 1), person("b", 1)],
      [1_000_000, 1_000_000],
      1,
    );
    expect(warnings).toHaveLength(2);
  });

  it("skips the check when there are no nights", () => {
    expect(checkAccommodationRates([person("a", 1)], [9_000_000], 0)).toEqual([]);
  });
});

describe("advance cash", () => {
  it("reports the balance before and after the expense", () => {
    const s = advanceStatus(10_000_000, 3_000_000, 2_000_000);
    expect(s.remainingBefore).toBe(7_000_000);
    expect(s.remainingAfter).toBe(5_000_000);
    expect(s.isOverdrawn).toBe(false);
  });

  it("flags an overdraft and states the shortfall", () => {
    const s = advanceStatus(10_000_000, 9_000_000, 2_500_000);
    expect(s.isOverdrawn).toBe(true);
    expect(s.overdraftLak).toBe(1_500_000);
  });
});

describe("form validation", () => {
  it("accepts a complete simple expense", () => {
    expect(validateExpense(baseForm())).toEqual([]);
  });

  it("requires an amount above zero", () => {
    const fields = validateExpense(baseForm({ amountLak: 0 })).map((i) => i.field);
    expect(fields).toContain("amountLak");
  });

  it("requires a description for ordinary categories", () => {
    const fields = validateExpense(baseForm({ description: "  " })).map((i) => i.field);
    expect(fields).toContain("description");
  });

  it("does not require a description for accommodation", () => {
    // The description is generated from the occupants instead.
    const issues = validateExpense(
      baseForm({ category: ACCOMMODATION_CATEGORY, description: "", occupantIds: ["a"] }),
    );
    expect(issues.map((i) => i.field)).not.toContain("description");
  });

  it("requires at least one occupant for accommodation", () => {
    const fields = validateExpense(
      baseForm({ category: ACCOMMODATION_CATEGORY, description: "", occupantIds: [] }),
    ).map((i) => i.field);
    expect(fields).toContain("occupantIds");
  });

  it("requires at least one traveller for flights", () => {
    const fields = validateExpense(
      baseForm({ category: "ຄ່າປີ້ຍົນ", description: "", travellerIds: [] }),
    ).map((i) => i.field);
    expect(fields).toContain("travellerIds");
  });

  it("requires a note when the claim has no receipt", () => {
    const fields = validateExpense(baseForm({ isNoBill: true, note: "" })).map((i) => i.field);
    expect(fields).toContain("note");
    expect(validateExpense(baseForm({ isNoBill: true, note: "ບໍ່ໄດ້ຮັບໃບບິນ" }))).toEqual([]);
  });

  it("rejects a custom split that does not add up", () => {
    const fields = validateExpense(
      baseForm({
        category: ACCOMMODATION_CATEGORY,
        description: "",
        occupantIds: ["a", "b"],
        splitMethod: "CUSTOM",
        customShares: [40_000, 40_000],
      }),
    ).map((i) => i.field);
    expect(fields).toContain("customShares");
  });
});

describe("auto description", () => {
  it("names the people the expense covers", () => {
    expect(autoDescription("ຄ່າທີ່ພັກ", ["ທ້າວ ກ", "ນາງ ຂ"])).toBe("ຄ່າທີ່ພັກ — ທ້າວ ກ, ນາງ ຂ");
  });

  it("falls back to the category alone", () => {
    expect(autoDescription("ຄ່າທີ່ພັກ", [])).toBe("ຄ່າທີ່ພັກ");
  });
});
