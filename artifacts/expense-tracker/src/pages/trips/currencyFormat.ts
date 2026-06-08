import type { SubItem, CategoryBlock } from "./tripTypes";

/**
 * Parse a formatted currency string (e.g. "1,234.56") → number (1234.56).
 * Returns 0 for empty/invalid input.
 */
export function parseCurrencyInput(str: string): number {
  if (!str) return 0;
  const cleaned = str.replace(/,/g, "").trim();
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

/**
 * Format a raw amount string on blur — adds comma separators and exactly 2 decimal places.
 * Returns empty string if the input is empty or zero.
 */
export function formatCurrencyBlur(str: string): string {
  if (!str) return "";
  const num = parseCurrencyInput(str);
  if (num === 0) return "";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * Format a plain number for display (e.g. in summary footer).
 */
export function formatCurrencyDisplay(num: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

// ── Block factory helpers ─────────────────────────────────────────────────────
// Kept here (not in BudgetCategoryBlock.tsx) so Vite fast-refresh stays happy —
// fast-refresh requires each file to export ONLY components or ONLY non-components.

export function emptySubItem(): SubItem {
  return {
    id: crypto.randomUUID(),
    description: "",
    rawAmount: "",
    currency: "LAK",
  };
}

export function emptyBlock(categoryName = ""): CategoryBlock {
  return {
    id: crypto.randomUUID(),
    categoryName,
    subItems: [emptySubItem()],
  };
}
