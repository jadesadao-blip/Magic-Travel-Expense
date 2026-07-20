import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";

import { Text } from "@/components/ui";
import { HIT_SLOP, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { useTheme } from "@/theme/ThemeProvider";
import { tapFeedback } from "@/utils/haptics";

/** Scroll distance over which the large title hands off to the compact one. */
const COLLAPSE = 44;

export interface NavBarProps {
  title: string;
  /** Small line above the title, e.g. a greeting or the parent record. */
  eyebrow?: string;
  /** Renders a back chevron. Omit for a root screen. */
  onBack?: () => void;
  /** Trailing icon button. */
  action?: { icon: React.ComponentProps<typeof Feather>["name"]; onPress: () => void; label: string };
  /**
   * Adds the light/dark toggle beside `action`. On by default so every screen
   * offers it — the switch was previously reachable only through Settings,
   * which read as the app not having a light mode.
   */
  themeToggle?: boolean;
  /** Drives the collapse. Omit for a static bar. */
  scrollY?: SharedValue<number>;
  /** Suppresses the large title — for modals and detail screens. */
  compact?: boolean;
}

/**
 * iOS-style navigation bar with a large title that collapses on scroll.
 *
 * The compact title fades in exactly as the large one fades out, and the
 * hairline separator only appears once content has scrolled under the bar —
 * both are load-bearing native cues. A static header with a centred title is
 * the single clearest tell that a screen was designed for the web.
 */
export function NavBar({
  title,
  eyebrow,
  onBack,
  action,
  scrollY,
  compact,
  themeToggle = true,
}: NavBarProps) {
  const colors = useColors();
  const { scheme, setMode } = useTheme();
  const s = styles();

  const compactTitleStyle = useAnimatedStyle(() => {
    if (!scrollY || compact) return { opacity: compact ? 1 : 0 };
    return {
      opacity: interpolate(scrollY.value, [COLLAPSE * 0.6, COLLAPSE], [0, 1], Extrapolation.CLAMP),
    };
  });

  const largeTitleStyle = useAnimatedStyle(() => {
    if (!scrollY) return {};
    return {
      opacity: interpolate(scrollY.value, [0, COLLAPSE * 0.8], [1, 0], Extrapolation.CLAMP),
      transform: [
        {
          translateY: interpolate(scrollY.value, [0, COLLAPSE], [0, -8], Extrapolation.CLAMP),
        },
      ],
    };
  });

  const hairlineStyle = useAnimatedStyle(() => {
    if (!scrollY) return { opacity: compact ? 1 : 0 };
    return {
      opacity: interpolate(scrollY.value, [0, COLLAPSE * 0.5], [0, 1], Extrapolation.CLAMP),
    };
  });

  return (
    <View style={[s.wrap, { backgroundColor: colors.background }]}>
      <View style={s.bar}>
        <View style={s.side}>
          {onBack && (
            <Pressable
              onPress={() => {
                tapFeedback();
                onBack();
              }}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel="ກັບຄືນ"
              style={s.backBtn}
            >
              <Feather
                name="chevron-left"
                size={26}
                color={colors.primaryText}
                style={s.backIcon}
              />
              <Text variant="callout" tone="primary" numberOfLines={1}>
                ກັບຄືນ
              </Text>
            </Pressable>
          )}
        </View>

        <Animated.View style={[s.compactTitle, compactTitleStyle]} pointerEvents="none">
          <Text variant="subhead" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>

        <View style={[s.side, s.sideRight]}>
          {themeToggle && (
            <Pressable
              testID="proto-theme-toggle"
              onPress={() => {
                tapFeedback();
                setMode(scheme === "dark" ? "light" : "dark");
              }}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={
                scheme === "dark" ? "ປ່ຽນເປັນໂໝດສະຫວ່າງ" : "ປ່ຽນເປັນໂໝດມືດ"
              }
            >
              <Feather
                name={scheme === "dark" ? "sun" : "moon"}
                size={19}
                color={colors.mutedForeground}
              />
            </Pressable>
          )}
          {action && (
            <Pressable
              onPress={() => {
                tapFeedback();
                action.onPress();
              }}
              hitSlop={HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={action.label}
            >
              <Feather name={action.icon} size={21} color={colors.primaryText} />
            </Pressable>
          )}
        </View>
      </View>

      {!compact && (
        <Animated.View style={[s.large, largeTitleStyle]}>
          {eyebrow ? (
            <Text variant="footnote" tone="muted">
              {eyebrow}
            </Text>
          ) : null}
          <Text variant="title1" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
      )}

      <Animated.View
        style={[s.hairline, { backgroundColor: colors.border }, hairlineStyle]}
      />
    </View>
  );
}

/** Header height a scroll view must clear when the bar is overlaid. */
export const NAV_BAR_HEIGHT = Platform.OS === "web" ? 44 : 48;

// Colors are applied inline in this file, so the factory needs no palette.
const styles = () =>
  StyleSheet.create({
    wrap: { zIndex: 10 },
    bar: {
      height: NAV_BAR_HEIGHT,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: spacing.md,
    },
    // Fixed-width sides keep the compact title optically centred regardless of
    // how wide the back label or trailing action happens to be.
    side: { width: 88, justifyContent: "center" },
    sideRight: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: spacing.lg,
    },
    backBtn: { flexDirection: "row", alignItems: "center" },
    backIcon: { marginLeft: -6, marginRight: -2 },
    compactTitle: { flex: 1, alignItems: "center" },
    large: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
      gap: 1,
    },
    hairline: {
      height: StyleSheet.hairlineWidth,
      width: "100%",
    },
  });
