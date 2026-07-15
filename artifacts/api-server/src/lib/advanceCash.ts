import { eq } from "drizzle-orm";
import { db, budgetCategoriesTable } from "@workspace/db";

/**
 * Detect whether a budget category is the advance-cash reserve ("ເງິນແຮ").
 *
 * A category counts as advance-cash when its name is exactly "ເງິນແຮ" or
 * starts with the "V." section prefix used for reserve sub-categories.
 * This mirrors the detection used on the web/mobile clients and in the
 * report generators so reserve attribution stays consistent everywhere.
 */
export function isAdvanceCashCategory(name: string | null | undefined): boolean {
  if (!name) return false;
  return name === "ເງິນແຮ" || name.startsWith("V.");
}

export interface ReserveCurrencyLine {
  /** Currency the reserve was disbursed in (from the budget category). */
  currency: string;
  /** Native amounts in `currency`. */
  budget: number;
  spent: number;
  remaining: number;
  /** LAK equivalents (rateSnapshot-based). */
  budgetLak: number;
  spentLak: number;
  remainingLak: number;
}

export interface ReserveRemaining {
  currency: string;
  budgetLak: number;
  spentLak: number;
  remainingLak: number;
  budgetOrig: number;
  remainingOrig: number;
  /**
   * Per-disbursed-currency breakdown (one line per distinct reserve-category
   * currency), so reports can show advance/spent/return in every currency the
   * reserve was actually given in instead of collapsing to LAK.
   */
  byCurrency: ReserveCurrencyLine[];
}

/**
 * Compute the single auto-derived "reserve remaining" figure for a trip:
 *   reserveRemaining = reserve budget (one-time allocated) − reserve actual spent
 * computed ONLY from the reserve category(ies) ("ເງິນແຮ" / "V."-prefixed).
 *
 * A positive remaining means cash should be returned to the company
 * (ສົ່ງຄືນ); a negative remaining is a shortfall (ເງິນບໍ່ພໍ).
 *
 * Returns `null` when the trip has no reserve category at all, so callers can
 * hide the figure entirely rather than show a misleading ₭0.
 */
export function computeReserveRemaining(
  categories: {
    categoryName: string;
    currency: string;
    allocatedAmount: number;
    allocatedAmountLak: number;
    spentAmount: number;
  }[],
): ReserveRemaining | null {
  const reserveCats = categories.filter((c) =>
    isAdvanceCashCategory(c.categoryName),
  );
  if (reserveCats.length === 0) return null;

  const budgetLak = reserveCats.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const spentLak = reserveCats.reduce((s, c) => s + c.spentAmount, 0);
  const remainingLak = budgetLak - spentLak;

  // Per-currency breakdown: group reserve categories by their disbursed
  // currency. spentAmount is tracked in LAK, so convert it back to the native
  // currency using the group's own budget-derived rate (allocatedLak/allocated).
  const byCurrencyMap = new Map<
    string,
    { budget: number; budgetLak: number; spentLak: number }
  >();
  for (const c of reserveCats) {
    const cur = c.currency || "LAK";
    const g = byCurrencyMap.get(cur) ?? { budget: 0, budgetLak: 0, spentLak: 0 };
    g.budget += c.allocatedAmount;
    g.budgetLak += c.allocatedAmountLak;
    g.spentLak += c.spentAmount;
    byCurrencyMap.set(cur, g);
  }
  const byCurrency: ReserveCurrencyLine[] = [...byCurrencyMap.entries()]
    .sort(([a], [b]) =>
      a === b ? 0 : a === "LAK" ? -1 : b === "LAK" ? 1 : a.localeCompare(b),
    )
    .map(([cur, g]) => {
      const rate = cur === "LAK" ? 1 : g.budget > 0 ? g.budgetLak / g.budget : 0;
      const spent = rate > 0 ? g.spentLak / rate : g.spentLak;
      return {
        currency: cur,
        budget: g.budget,
        spent,
        remaining: g.budget - spent,
        budgetLak: g.budgetLak,
        spentLak: g.spentLak,
        remainingLak: g.budgetLak - g.spentLak,
      };
    },
  );

  // Reserve is presented in a single currency when every reserve category
  // shares one; otherwise everything collapses to LAK.
  const currencies = new Set(reserveCats.map((c) => c.currency || "LAK"));
  const singleCurrency =
    currencies.size === 1 ? [...currencies][0]! : "LAK";

  if (singleCurrency !== "LAK") {
    const budgetOrig = reserveCats.reduce((s, c) => s + c.allocatedAmount, 0);
    const rate = budgetOrig > 0 ? budgetLak / budgetOrig : 0;
    const remainingOrig = rate > 0 ? remainingLak / rate : 0;
    return {
      currency: singleCurrency,
      budgetLak,
      spentLak,
      remainingLak,
      budgetOrig,
      remainingOrig,
      byCurrency,
    };
  }

  return {
    currency: "LAK",
    budgetLak,
    spentLak,
    remainingLak,
    budgetOrig: budgetLak,
    remainingOrig: remainingLak,
    byCurrency,
  };
}

/**
 * Return the set of budget-category IDs for a trip that represent the
 * advance-cash reserve. Only expenses attributed to one of these categories
 * draw down the reserve balance.
 */
export async function getAdvanceCashCategoryIds(
  tripId: number,
): Promise<Set<number>> {
  const rows = await db
    .select({
      id: budgetCategoriesTable.id,
      categoryName: budgetCategoriesTable.categoryName,
    })
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.tripId, tripId));

  return new Set(
    rows
      .filter((r) => isAdvanceCashCategory(r.categoryName))
      .map((r) => r.id),
  );
}
