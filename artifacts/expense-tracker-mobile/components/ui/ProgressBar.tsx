import React, { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motion, radii } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

export interface ProgressBarProps {
  /** Spent amount, in whatever unit `total` uses. */
  value: number;
  /** Budget. A zero or negative total renders an empty bar rather than dividing by zero. */
  total: number;
  /**
   * Color the fill by how close to the budget the value is. Off by default so
   * neutral progress (e.g. upload) doesn't read as a budget warning.
   */
  semantic?: boolean;
  height?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Fraction of budget at which the bar turns amber. */
const WARN_AT = 0.85;

/**
 * Budget progress bar.
 *
 * Overspend is clamped to a full bar and colored destructive — showing a bar
 * that overflows its track communicates less than a full red bar plus the
 * numeric overage the caller renders alongside it.
 */
export function ProgressBar({
  value,
  total,
  semantic = true,
  height = 6,
  style,
  testID,
}: ProgressBarProps) {
  const colors = useColors();
  const ratio = total > 0 ? Math.max(0, value / total) : 0;
  const clamped = Math.min(1, ratio);

  const width = useSharedValue(0);
  useEffect(() => {
    width.value = withTiming(clamped, { duration: motion.normal });
  }, [clamped, width]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${width.value * 100}%`,
  }));

  // Only genuinely bad news gets a colour. A green bar for "spending normally"
  // is noise — every healthy trip lights up, so the one that matters stops
  // standing out. Normal progress is drawn in the foreground ink at low
  // contrast; amber and red are reserved for near-limit and over-budget.
  const fill = !semantic
    ? colors.primary
    : ratio > 1
      ? colors.destructive
      : ratio >= WARN_AT
        ? colors.warning
        : colors.subtleForeground;

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: total, now: value }}
      style={[
        styles.track,
        { backgroundColor: colors.secondary, height, borderRadius: radii.pill },
        style,
      ]}
    >
      <Animated.View
        style={[fillStyle, { backgroundColor: fill, height, borderRadius: radii.pill }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: "100%",
    overflow: "hidden",
  },
});
