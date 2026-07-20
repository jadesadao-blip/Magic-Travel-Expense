/**
 * Shared UI primitives.
 *
 * Screens should compose from these rather than hand-rolling styled Views —
 * the pre-existing screens each defined their own paddings, radii, and type
 * sizes, which is why nothing lined up between them. Everything here reads
 * from `constants/theme.ts` and therefore renders correctly in both schemes.
 */
export { Badge, type BadgeProps, type BadgeTone } from "@/components/ui/Badge";
export { Button, type ButtonProps } from "@/components/ui/Button";
export { Card, type CardProps } from "@/components/ui/Card";
export { Chip, type ChipProps } from "@/components/ui/Chip";
export { EmptyState, type EmptyStateProps } from "@/components/ui/EmptyState";
export { ListRow, type ListRowProps } from "@/components/ui/ListRow";
export { ProgressBar, type ProgressBarProps } from "@/components/ui/ProgressBar";
export { SectionHeader, type SectionHeaderProps } from "@/components/ui/SectionHeader";
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentOption,
} from "@/components/ui/SegmentedControl";
export { StatTile, type StatTileProps } from "@/components/ui/StatTile";
export { Text, type ThemedTextProps } from "@/components/ui/Text";
