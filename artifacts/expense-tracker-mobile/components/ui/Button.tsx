import React from "react";
import {
  ActivityIndicator,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/ui/Text";
import { MIN_TOUCH_TARGET, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "destructive";
type Size = "sm" | "md" | "lg";

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  /** Renders a spinner and blocks presses. Also implies `disabled`. */
  loading?: boolean;
  disabled?: boolean;
  /** Stretches to fill the parent's cross axis. */
  fullWidth?: boolean;
  /** Rendered before the label — pass an icon element. */
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

const SIZES: Record<Size, { height: number; padX: number; variant: "subhead" | "bodyStrong" }> = {
  sm: { height: 36, padX: spacing.md, variant: "subhead" },
  md: { height: MIN_TOUCH_TARGET, padX: spacing.lg, variant: "subhead" },
  lg: { height: 52, padX: spacing.xl, variant: "bodyStrong" },
};

/**
 * The app's button.
 *
 * Presses are debounced only by `loading` — callers that fire mutations should
 * pass the in-flight flag so a double tap can't submit twice, which is the same
 * contract `utils/withInFlightGuard.ts` enforces at the handler level.
 */
export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  fullWidth = false,
  icon,
  style,
  testID,
  accessibilityLabel,
}: ButtonProps) {
  const colors = useColors();
  const dims = SIZES[size];
  const isDisabled = disabled || loading;

  const surface: Record<Variant, ViewStyle> = {
    primary: { backgroundColor: colors.primary },
    secondary: { backgroundColor: colors.secondary },
    outline: {
      backgroundColor: "transparent",
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: colors.border,
    },
    ghost: { backgroundColor: "transparent" },
    destructive: { backgroundColor: colors.destructive },
  };

  const ink: Record<Variant, string> = {
    primary: colors.primaryForeground,
    secondary: colors.secondaryForeground,
    outline: colors.foreground,
    ghost: colors.primaryText,
    destructive: colors.destructiveForeground,
  };

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      scaleTo={0.97}
      onPress={() => {
        if (isDisabled) return;
        tapFeedback();
        onPress?.();
      }}
      style={[
        styles.base,
        surface[variant],
        {
          height: dims.height,
          paddingHorizontal: dims.padX,
          borderRadius: radii.md,
          // Dimming communicates "not now" without removing the control, which
          // keeps the layout from reflowing when a button enables mid-flow.
          opacity: isDisabled ? 0.45 : 1,
          alignSelf: fullWidth ? "stretch" : "flex-start",
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={ink[variant]} />
      ) : (
        <View style={styles.content}>
          {icon}
          <Text variant={dims.variant} style={{ color: ink[variant] }} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
});
