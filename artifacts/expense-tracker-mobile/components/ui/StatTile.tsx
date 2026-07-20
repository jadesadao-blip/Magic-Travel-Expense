import { Feather } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/ui/Text";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

export interface StatTileProps {
  /** What the number means. Kept short — this wraps badly past ~20 chars. */
  label: string;
  /** Pre-formatted for display; this component does no number formatting. */
  value: string;
  /** Currency code or unit, rendered small next to the value. */
  unit?: string;
  icon?: React.ComponentProps<typeof Feather>["name"];
  tone?: "default" | "success" | "warning" | "destructive" | "primary";
  /** Secondary line under the value, e.g. "of 12,000,000 ₭". */
  caption?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A single KPI figure for dashboard and trip-summary headers. */
export function StatTile({
  label,
  value,
  unit,
  icon,
  tone = "default",
  caption,
  style,
  testID,
}: StatTileProps) {
  const colors = useColors();

  const accent = {
    default: colors.mutedForeground,
    primary: colors.primaryText,
    success: colors.success,
    warning: colors.warning,
    destructive: colors.destructive,
  }[tone];

  return (
    <View
      testID={testID}
      style={[
        styles.tile,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: radii.lg },
        style,
      ]}
    >
      <View style={styles.header}>
        {icon ? <Feather name={icon} size={13} color={accent} /> : null}
        <Text variant="caption" tone="muted" numberOfLines={1} style={styles.label}>
          {label}
        </Text>
      </View>
      <View style={styles.valueRow}>
        <Text
          variant="title2"
          numeric
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{ color: tone === "default" ? colors.foreground : accent }}
        >
          {value}
        </Text>
        {unit ? (
          <Text variant="caption" tone="muted" numeric>
            {unit}
          </Text>
        ) : null}
      </View>
      {caption ? (
        <Text variant="micro" tone="muted" numberOfLines={1}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minWidth: 0,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    gap: spacing.xs,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  // flexShrink lets a long label ellipsize instead of pushing the icon out.
  label: { flexShrink: 1 },
  valueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.xs,
  },
});
