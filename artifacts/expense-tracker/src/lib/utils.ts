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
