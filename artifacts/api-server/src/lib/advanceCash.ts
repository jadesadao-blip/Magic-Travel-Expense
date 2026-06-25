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
