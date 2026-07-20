import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/ui";
import { MIN_TOUCH_TARGET, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

/**
 * Grouped inset list — the native table-view idiom.
 *
 * The detail that makes it read as native rather than as a stack of web cards:
 * separators are inset to start at the text, not at the card edge, so the
 * leading icons form an unbroken column. Rows sit inside one rounded container
 * per group, with the group's caption outside it in small caps.
 */
export function InsetGroup({
  header,
  footer,
  children,
  style,
}: {
  header?: string;
  footer?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const s = styles();
  const rows = React.Children.toArray(children);

  return (
    <View style={[s.group, style]}>
      {header ? (
        <Text variant="micro" tone="muted" style={s.header}>
          {header.toUpperCase()}
        </Text>
      ) : null}
      <View style={[s.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {rows.map((row, i) => (
          <View key={i}>
            {row}
            {i < rows.length - 1 && (
              <View style={[s.separator, { backgroundColor: colors.separator }]} />
            )}
          </View>
        ))}
      </View>
      {footer ? (
        <Text variant="micro" tone="muted" style={s.footer}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export interface InsetRowProps {
  title: string;
  subtitle?: string;
  /** Right-aligned secondary value, e.g. the current setting. */
  detail?: string;
  detailTone?: "default" | "muted" | "success" | "warning" | "destructive" | "primary";
  icon?: React.ComponentProps<typeof Feather>["name"];
  /** Filled rounded square behind the icon, iOS Settings style. */
  iconColor?: string;
  onPress?: () => void;
  /** Draws the disclosure chevron. Defaults to true when pressable. */
  chevron?: boolean;
  right?: React.ReactNode;
  testID?: string;
}

export function InsetRow({
  title,
  subtitle,
  detail,
  detailTone = "muted",
  icon,
  iconColor,
  onPress,
  chevron,
  right,
  testID,
}: InsetRowProps) {
  const colors = useColors();
  const s = styles();
  const showChevron = chevron ?? Boolean(onPress);

  const content = (
    <View style={s.row}>
      {icon ? (
        <View style={[s.iconBox, { backgroundColor: iconColor ?? colors.secondary }]}>
          <Feather
            name={icon}
            size={15}
            color={iconColor ? colors.primaryForeground : colors.mutedForeground}
          />
        </View>
      ) : null}
      <View style={s.text}>
        <Text variant="callout" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {detail ? (
        <Text variant="callout" tone={detailTone} numberOfLines={1}>
          {detail}
        </Text>
      ) : null}
      {right}
      {showChevron ? (
        <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
      ) : null}
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [pressed && { backgroundColor: colors.accent }]}
    >
      {content}
    </Pressable>
  );
}

/** Left inset of the separator, aligned to where row text begins. */
const SEPARATOR_INSET = spacing.lg;

// Colors are applied inline in this file, so the factory needs no palette.
const styles = () =>
  StyleSheet.create({
    group: { gap: spacing.xs },
    header: { paddingHorizontal: spacing.lg, letterSpacing: 0.6 },
    footer: { paddingHorizontal: spacing.lg },
    container: {
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      overflow: "hidden",
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      minHeight: MIN_TOUCH_TARGET,
      paddingVertical: spacing.sm,
    },
    iconBox: {
      width: 28,
      height: 28,
      borderRadius: radii.xs,
      alignItems: "center",
      justifyContent: "center",
    },
    text: { flex: 1, minWidth: 0, gap: 1 },
    separator: {
      height: StyleSheet.hairlineWidth,
      marginLeft: SEPARATOR_INSET,
    },
  });
