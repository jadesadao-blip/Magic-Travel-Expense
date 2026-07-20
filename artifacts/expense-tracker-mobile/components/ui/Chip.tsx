import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/ui/Text";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  /** Optional trailing count, e.g. the number of trips matching a filter. */
  count?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Filter/segment chip.
 *
 * The selected state is carried by a tinted fill plus a brand-colored border
 * rather than color alone, so it survives both schemes and reads for users who
 * can't distinguish the yellow from the surrounding grey.
 */
export function Chip({
  label,
  selected = false,
  onPress,
  count,
  disabled = false,
  style,
  testID,
}: ChipProps) {
  const colors = useColors();

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      scaleTo={0.95}
      onPress={() => {
        if (disabled) return;
        tapFeedback();
        onPress?.();
      }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? colors.primarySoft : colors.secondary,
          borderColor: selected ? colors.primaryBorder : colors.border,
          borderRadius: radii.pill,
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}
    >
      <Text variant="caption" tone={selected ? "primary" : "muted"} numberOfLines={1}>
        {label}
      </Text>
      {count !== undefined && (
        <View
          style={[
            styles.count,
            { backgroundColor: selected ? colors.primaryText : colors.accent },
          ]}
        >
          <Text
            variant="micro"
            numeric
            style={{ color: selected ? colors.primaryForeground : colors.mutedForeground }}
          >
            {count}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  count: {
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
