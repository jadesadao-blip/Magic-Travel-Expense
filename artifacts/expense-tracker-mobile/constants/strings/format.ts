/**
 * Formats a bilingual string as `"<lao> (<en>)"`.
 *
 * Use this for user-facing strings that show the Lao text with an English
 * translation in parentheses, so the two halves always stay paired in one place.
 */
export function bi(lao: string, en: string): string {
  return `${lao} (${en})`;
}
