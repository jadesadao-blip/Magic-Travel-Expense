import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function categoryLabel(
  categoryId: number | null | undefined,
  categoryName: string | null | undefined,
): string {
  if (categoryName) return categoryName
  if (categoryId != null) return "ໝວດທີ່ຖືກລຶບ"
  return "ບໍ່ມີໝວດ"
}

/**
 * Returns a displayable note, or null when the value is empty or just a
 * placeholder made of dashes (e.g. the legacy "----" forced on no-bill
 * entries). Used to keep the summary and printable report free of "----".
 */
export function displayNote(
  note: string | null | undefined,
): string | null {
  if (!note) return null
  const trimmed = note.trim()
  if (trimmed === "" || /^-+$/.test(trimmed)) return null
  return trimmed
}
