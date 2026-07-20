import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/ui/Text";
import { HIT_SLOP, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface SectionHeaderProps {
  title: string;
  /** Optional count or total shown to the right of the title. */
  meta?: string;
  /** Text button on the trailing edge, e.g. "See all". */
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Groups a run of rows or cards under a labelled heading. */
export function SectionHeader({
  title,
  meta,
  actionLabel,
  onAction,
  style,
  testID,
}: SectionHeaderProps) {
  const colors = useColors();

  return (
    <View testID={testID} style={[styles.row, style]}>
      <Text
        variant="micro"
        tone="muted"
        numberOfLines={1}
        // Letterspaced uppercase reads as a label rather than content, which
        // keeps it from competing with the row titles beneath it.
        style={styles.title}
      >
        {title.toUpperCase()}
      </Text>
      {meta ? (
        <Text variant="micro" tone="muted" numeric>
          {meta}
        </Text>
      ) : null}
      <View style={styles.spacer} />
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={HIT_SLOP}
          onPress={() => {
            tapFeedback();
            onAction();
          }}
        >
          <Text variant="caption" style={{ color: colors.primaryText }}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingBottom: spacing.sm,
    paddingTop: spacing.lg,
  },
  title: { letterSpacing: 0.8, flexShrink: 1 },
  spacer: { flex: 1 },
});
