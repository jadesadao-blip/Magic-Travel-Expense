import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { Text } from "@/components/ui";
import { motion, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface TabItem<T extends string> {
  key: T;
  label: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  /** Red count bubble, e.g. items awaiting the user. */
  badge?: number;
  /**
   * Renders as a raised circular button breaking the top edge of the bar,
   * instead of a normal tab. Reserve it for the app's single most-used
   * action — it is the largest target on screen and should not be spent on
   * navigation that a tab already covers.
   */
  center?: boolean;
}

/**
 * Native bottom tab bar.
 *
 * Differences from the web-ish bar this replaces: a hairline top separator
 * rather than a border box, icons that spring on selection, a badge bubble,
 * and 10pt labels — the platform metrics, not arbitrary ones.
 */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  bottomInset,
}: {
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (key: T) => void;
  bottomInset: number;
}) {
  const colors = useColors();
  const s = styles();

  return (
    <View
      style={[
        s.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          paddingBottom: Math.max(bottomInset, spacing.sm),
        },
      ]}
    >
      {tabs.map((tab) => (
        <TabButton
          key={tab.key}
          tab={tab}
          active={tab.key === value}
          onPress={() => onChange(tab.key)}
        />
      ))}
    </View>
  );
}

function TabButton<T extends string>({
  tab,
  active,
  onPress,
}: {
  tab: TabItem<T>;
  active: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const s = styles();
  const scale = useSharedValue(1);

  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const tint = active ? colors.primaryText : colors.mutedForeground;

  const press = () => {
    tapFeedback();
    // A quick pop confirms the tap even when the tab is already selected,
    // which is how the platform bars behave.
    scale.value = withSpring(0.82, { ...motion.spring, damping: 12 }, () => {
      scale.value = withSpring(1, motion.spring);
    });
    onPress();
  };

  if (tab.center) {
    return (
      <Pressable
        testID={`proto-tab-${tab.key}`}
        accessibilityRole="button"
        accessibilityLabel={tab.label}
        style={s.centerSlot}
        onPress={press}
      >
        <Animated.View
          style={[s.centerBtn, { backgroundColor: colors.primary }, iconStyle]}
        >
          <Feather name={tab.icon} size={26} color={colors.primaryForeground} />
        </Animated.View>
      </Pressable>
    );
  }

  return (
    <Pressable
      testID={`proto-tab-${tab.key}`}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={tab.label}
      style={s.tab}
      onPress={press}
    >
      <Animated.View style={iconStyle}>
        <Feather name={tab.icon} size={23} color={tint} />
        {tab.badge ? (
          <View style={[s.badge, { backgroundColor: colors.destructive }]}>
            <Text variant="micro" style={{ color: colors.destructiveForeground, fontSize: 9 }}>
              {tab.badge > 9 ? "9+" : tab.badge}
            </Text>
          </View>
        ) : null}
      </Animated.View>
      <Text variant="micro" numberOfLines={1} style={[s.label, { color: tint }]}>
        {tab.label}
      </Text>
    </Pressable>
  );
}

// Colors are applied inline in this file, so the factory needs no palette.
const styles = () =>
  StyleSheet.create({
    bar: {
      flexDirection: "row",
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingTop: spacing.sm,
    },
    tab: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3 },
    label: { fontSize: 10, lineHeight: 13 },
    centerSlot: { flex: 1, alignItems: "center" },
    centerBtn: {
      width: 56,
      height: 56,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      // Lifts the button above the bar's top edge so it reads as raised.
      marginTop: -26,
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.22,
      shadowRadius: 12,
      elevation: 8,
    },
    badge: {
      position: "absolute",
      top: -4,
      right: -9,
      minWidth: 16,
      height: 16,
      borderRadius: 8,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 4,
    },
  });
