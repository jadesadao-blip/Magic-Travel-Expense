import { Feather } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/ui/Text";
import { MIN_TOUCH_TARGET, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Right-aligned primary value, e.g. an amount. */
  value?: string;
  /** Small line under `value`, e.g. the original foreign-currency amount. */
  valueCaption?: string;
  /** Element rendered at the start of the row — avatar, icon, flag. */
  leading?: React.ReactNode;
  /** Replaces the default chevron when the row is pressable. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Draws a hairline separator under the row. Skip it on the last item. */
  divided?: boolean;
  /** Tints `value` — use for over-budget or refund amounts. */
  valueTone?: "default" | "success" | "warning" | "destructive";
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Standard settings/expense list row: leading slot, stacked text, trailing value. */
export function ListRow({
  title,
  subtitle,
  value,
  valueCaption,
  leading,
  trailing,
  onPress,
  onLongPress,
  divided = false,
  valueTone = "default",
  style,
  testID,
}: ListRowProps) {
  const colors = useColors();

  const body = (
    <>
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.text}>
        <Text variant="callout" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <View style={styles.valueBlock}>
          <Text variant="bodyStrong" numeric tone={valueTone} numberOfLines={1}>
            {value}
          </Text>
          {valueCaption ? (
            <Text variant="micro" tone="muted" numeric numberOfLines={1}>
              {valueCaption}
            </Text>
          ) : null}
        </View>
      ) : null}
      {trailing ??
        (onPress ? (
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        ) : null)}
    </>
  );

  const rowStyle: StyleProp<ViewStyle> = [
    styles.row,
    divided && {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.separator,
    },
    style,
  ];

  if (!onPress && !onLongPress) {
    return (
      <View testID={testID} style={rowStyle}>
        {body}
      </View>
    );
  }

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      scaleTo={0.99}
      onPress={
        onPress &&
        (() => {
          tapFeedback();
          onPress();
        })
      }
      onLongPress={onLongPress}
      style={rowStyle}
    >
      {body}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET + spacing.sm,
    paddingVertical: spacing.md,
  },
  leading: { justifyContent: "center" },
  // minWidth:0 is required for numberOfLines to ellipsize inside a flex row.
  text: { flex: 1, minWidth: 0, gap: 1 },
  valueBlock: { alignItems: "flex-end", gap: 1 },
});
