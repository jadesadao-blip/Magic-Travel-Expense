import { Feather } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

export interface EmptyStateProps {
  /** Feather icon name shown in the tinted circle. */
  icon: React.ComponentProps<typeof Feather>["name"];
  title: string;
  /** One sentence on why the list is empty and what to do about it. */
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Empty-list placeholder.
 *
 * Always pair the title with an action where one exists — an empty trip list
 * that only says "no trips" leaves a first-time user with nowhere to go.
 */
export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  style,
  testID,
}: EmptyStateProps) {
  const colors = useColors();

  return (
    <View testID={testID} style={[styles.wrap, style]}>
      <View style={[styles.iconCircle, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={26} color={colors.mutedForeground} />
      </View>
      <Text variant="title3" style={styles.title}>
        {title}
      </Text>
      {description ? (
        <Text variant="footnote" tone="muted" style={styles.description}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} style={styles.action} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing["4xl"],
    paddingHorizontal: spacing.xl,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  title: { textAlign: "center" },
  description: {
    textAlign: "center",
    marginTop: spacing.sm,
    maxWidth: 320,
  },
  action: { marginTop: spacing.xl },
});
