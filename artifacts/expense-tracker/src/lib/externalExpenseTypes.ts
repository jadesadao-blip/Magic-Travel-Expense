/**
 * External expense-type (category) helpers.
 *
 * The expense "type" is stored as a stable KEY (e.g. "transport", "food") so
 * the display label can be looked up per language. Legacy rows stored the
 * localized label itself (Lao or English), so lookups also accept any known
 * label (plus historical aliases) and map it back to its key. Free-typed
 * categories that match nothing are shown as-is.
 */
import { externalLo, externalEn } from "@/i18n/strings/external";

export interface ExternalExpenseType {
  key: string;
  label: string;
}

/** Historical label spellings that no longer appear in the catalogs. */
const LEGACY_ALIASES: Record<string, string> = {
  "ຄ່າຊອບປິ້ງ": "shopping",
  // "Drinks" was merged into "Food & Drinks" (key "food"); stored rows may
  // still hold the retired key or the old labels of either category.
  drinks: "food",
  "ຄ່າເຄື່ອງດື່ມ": "food",
  Drinks: "food",
  "ຄ່າອາຫານ": "food",
  Food: "food",
};

const KNOWN_KEYS = new Set(externalLo.expenseTypes.map((t) => t.key));

const KEY_BY_LABEL = new Map<string, string>();
for (const list of [externalLo.expenseTypes, externalEn.expenseTypes]) {
  for (const t of list) KEY_BY_LABEL.set(t.label, t.key);
}
for (const [label, key] of Object.entries(LEGACY_ALIASES)) {
  KEY_BY_LABEL.set(label, key);
}

/**
 * Resolve a stored category value (key, legacy label, or free text) to its
 * stable type key, or null when it is a free-typed category.
 */
export function externalExpenseTypeKey(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const v = value.trim();
  if (KNOWN_KEYS.has(v)) return v;
  return KEY_BY_LABEL.get(v) ?? null;
}

/**
 * Display label for a stored category value in the current locale.
 * `types` is the active locale's `expenseTypes` list (t.external.expenseTypes).
 */
export function formatExternalExpenseType(
  types: ReadonlyArray<ExternalExpenseType>,
  value: string | null | undefined,
): string {
  const key = externalExpenseTypeKey(value);
  if (key) {
    return types.find((t) => t.key === key)?.label ?? (value ?? "");
  }
  return value ?? "";
}
