import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/ui/Text";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

export type BadgeTone =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "destructive"
  | "info";

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  /** Solid fill instead of the default tinted background. */
  solid?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Small status pill — trip status, over-budget flags, payment method. */
export function Badge({ label, tone = "neutral", solid = false, style, testID }: BadgeProps) {
  const colors = useColors();

  // `fill` is the solid background (paired with `on` as its label color);
  // `ink` is the readable text color for the soft variant. They are separate
  // values per tone because a hue bright enough to read on a dark tint is too
  // bright to sit under white text, and vice versa — see constants/theme.ts.
  const tones: Record<BadgeTone, { soft: string; fill: string; ink: string; on: string }> = {
    neutral: {
      soft: colors.secondary,
      fill: colors.mutedForeground,
      ink: colors.mutedForeground,
      on: colors.background,
    },
    primary: {
      soft: colors.primarySoft,
      fill: colors.primary,
      ink: colors.primaryText,
      on: colors.primaryForeground,
    },
    success: {
      soft: colors.successSoft,
      fill: colors.success,
      ink: colors.successText,
      on: colors.successForeground,
    },
    warning: {
      soft: colors.warningSoft,
      fill: colors.warning,
      ink: colors.warningText,
      on: colors.warningForeground,
    },
    destructive: {
      soft: colors.destructiveSoft,
      fill: colors.destructive,
      ink: colors.destructiveText,
      on: colors.destructiveForeground,
    },
    info: {
      soft: colors.infoSoft,
      fill: colors.info,
      ink: colors.infoText,
      on: colors.infoForeground,
    },
  };

  const t = tones[tone];

  return (
    <View
      testID={testID}
      style={[
        styles.badge,
        { backgroundColor: solid ? t.fill : t.soft },
        style,
      ]}
    >
      <Text variant="micro" numberOfLines={1} style={{ color: solid ? t.on : t.ink }}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.xs,
  },
});
