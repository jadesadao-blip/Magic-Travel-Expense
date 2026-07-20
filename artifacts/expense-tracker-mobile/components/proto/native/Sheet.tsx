import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { motion, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

/**
 * Modal sheet that slides up over the whole app, tab bar included.
 *
 * Presenting data entry as a sheet rather than a tab is the native contract for
 * "this is a task you finish or abandon". It is why the previous version felt
 * wrong: the add-expense form lived in a tab, so the tab bar stayed visible and
 * offered three ways to silently abandon a half-typed expense.
 *
 * The scrim also dims the parent, which is the cue that the screen underneath
 * is suspended rather than merely scrolled away.
 */
export function Sheet({
  visible,
  onDismiss,
  children,
  /** Fraction of the screen the sheet covers. */
  height = 0.94,
}: {
  visible: boolean;
  onDismiss: () => void;
  children: React.ReactNode;
  height?: number;
}) {
  const colors = useColors();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = visible
      ? withSpring(1, { ...motion.spring, damping: 22 })
      : withTiming(0, { duration: motion.fast });
  }, [visible, progress]);

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    // Fully removed from the tree when closed so it cannot swallow taps.
    pointerEvents: progress.value > 0.01 ? "auto" : "none",
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: `${(1 - progress.value) * 100}%` }],
  }));

  if (!visible) return null;

  const s = styles(colors);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrimStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel="ປິດ"
          accessibilityRole="button"
          onPress={onDismiss}
        />
      </Animated.View>

      <Animated.View
        style={[
          s.sheet,
          { height: `${height * 100}%`, backgroundColor: colors.background },
          sheetStyle,
        ]}
      >
        <View style={s.grabberArea}>
          <View style={[s.grabber, { backgroundColor: colors.mutedForeground }]} />
        </View>
        <View style={s.body}>{children}</View>
      </Animated.View>
    </View>
  );
}

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    scrim: { backgroundColor: colors.overlay },
    sheet: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      borderTopLeftRadius: radii["2xl"],
      borderTopRightRadius: radii["2xl"],
      overflow: "hidden",
    },
    grabberArea: { alignItems: "center", paddingTop: spacing.sm, paddingBottom: spacing.xs },
    grabber: { width: 36, height: 5, borderRadius: radii.pill, opacity: 0.4 },
    body: { flex: 1 },
  });
