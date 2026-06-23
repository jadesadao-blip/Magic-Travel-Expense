import type { useColors } from "@/hooks/useColors";

export function formatLak(amount: number): string {
  return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
}

export function statusColor(
  status: string,
  colors: ReturnType<typeof useColors>,
): string {
  switch (status) {
    case "ACTIVE":
      return "#3b82f6";
    case "SUBMITTED":
      return colors.warning;
    case "APPROVED":
      return "#ca8a04";
    case "CLEARED":
      return colors.success;
    case "REJECTED":
      return colors.destructive ?? "#ef4444";
    default:
      return colors.mutedForeground;
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case "DRAFT":
      return "ຮ່າງ";
    case "ACTIVE":
      return "ກຳລັງເດີນທາງ";
    case "SUBMITTED":
      return "ລໍຖ້າອະນຸມັດ";
    case "APPROVED":
      return "ລໍຖ້າສະສາງ";
    case "CLEARED":
      return "ສະສາງສຳເລັດ";
    case "REJECTED":
      return "ຕ້ອງແກ້ໄຂ";
    default:
      return status;
  }
}
