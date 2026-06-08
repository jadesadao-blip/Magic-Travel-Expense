export const TRIP_STATUS_CONFIG = {
  DRAFT: {
    label: "ຮ່າງ",
    className:
      "bg-muted/70 text-muted-foreground border-muted-foreground/30",
  },
  ACTIVE: {
    label: "ກຳລັງເດີນທາງ",
    className:
      "bg-blue-500/15 text-blue-600 border-blue-500/40 dark:text-blue-400",
  },
  SUBMITTED: {
    label: "ລໍຖ້າອະນຸມັດ",
    className:
      "bg-orange-500/15 text-orange-600 border-orange-500/40 dark:text-orange-400",
  },
  APPROVED: {
    label: "ລໍຖ້າສະສາງ",
    className:
      "bg-yellow-400/15 text-yellow-600 border-yellow-400/50 dark:text-yellow-400",
  },
  CLEARED: {
    label: "ສະສາງສຳເລັດ",
    className:
      "bg-emerald-500/15 text-emerald-600 border-emerald-500/40 dark:text-emerald-400",
  },
  REJECTED: {
    label: "ຕ້ອງແກ້ໄຂ",
    className:
      "bg-destructive/15 text-destructive border-destructive/40",
  },
} as const;

export type TripStatusKey = keyof typeof TRIP_STATUS_CONFIG;

export function getTripStatusConfig(status: string): {
  label: string;
  className: string;
} {
  return (
    TRIP_STATUS_CONFIG[status as TripStatusKey] ?? {
      label: status,
      className: "bg-muted text-muted-foreground border-border",
    }
  );
}
