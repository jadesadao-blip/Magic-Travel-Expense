import type { Palette } from "@/constants/theme";

export function formatLak(amount: number): string {
  return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
}

export function statusColor(status: string, colors: Palette): string {
  switch (status) {
    case "ACTIVE":
      return colors.statusActive;
    case "SUBMITTED":
      return colors.statusSubmitted;
    case "APPROVED":
      return colors.statusApproved;
    case "CLEARED":
      return colors.statusCleared;
    case "REJECTED":
      return colors.statusRejected;
    case "DRAFT":
      return colors.statusDraft;
    default:
      return colors.mutedForeground;
  }
}
