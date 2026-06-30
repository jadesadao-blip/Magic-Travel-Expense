import type { Response } from "express";

/**
 * Reject a foreign-currency expense that carries no real exchange rate. The
 * web/mobile forms already block saving a non-LAK expense at the silent 1:1
 * placeholder (a currency the trip has no saved rate for), but that guard is
 * client-only — a direct API call or a future client could still POST one and
 * convert it at 1:1, corrupting every LAK total. A non-LAK expense MUST carry a
 * positive, finite rate that is not the 1:1 placeholder. (No real foreign
 * currency in this app is 1:1 with LAK, so a rate of exactly 1 is always the
 * placeholder fallback.) Returns true when a 422 was already sent.
 *
 * Shared by the external (external.ts) and internal (expenses.ts) expense
 * routes so the two write paths reject the same silent 1:1 conversion.
 */
export function rejectPlaceholderForeignRate(
  res: Response,
  currency: string,
  exchangeRate: number,
): boolean {
  if (currency === "LAK") return false;
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0 || exchangeRate === 1) {
    res
      .status(422)
      .json({ error: "Foreign-currency expense requires a valid exchange rate" });
    return true;
  }
  return false;
}
