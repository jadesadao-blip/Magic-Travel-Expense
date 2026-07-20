import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/ui/Text";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  testID?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Inline multi-choice picker for 2–4 short options.
 *
 * Preferred over a modal or action sheet when the options are few and the
 * result is immediately visible — switching theme, for instance, should not
 * cost a round trip through a separate screen.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
  testID,
}: SegmentedControlProps<T>) {
  const colors = useColors();

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.track,
        { backgroundColor: colors.secondary, borderRadius: radii.sm + 2 },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            onPress={() => {
              if (selected) return;
              tapFeedback();
              onChange(option.value);
            }}
            style={[
              styles.segment,
              {
                borderRadius: radii.sm,
                backgroundColor: selected ? colors.primary : "transparent",
              },
            ]}
          >
            <Text
              variant="caption"
              numberOfLines={1}
              style={{ color: selected ? colors.primaryForeground : colors.mutedForeground }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    padding: 3,
    gap: 2,
  },
  segment: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.sm - 1,
    paddingHorizontal: spacing.sm,
  },
});
