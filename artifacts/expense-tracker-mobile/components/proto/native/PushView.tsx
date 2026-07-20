import React, { useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Easing,
} from "react-native-reanimated";

import { useColors } from "@/hooks/useColors";

/**
 * Slides a detail screen in from the trailing edge, the way a native stack
 * pushes.
 *
 * Instant screen swaps are one of the strongest tells that a UI is a web page:
 * on a phone, motion is what tells you whether you went deeper into a hierarchy
 * or sideways within it. `Easing.out(cubic)` approximates the platform's
 * decelerating push curve — a linear or spring-bounced slide reads as a
 * web animation library rather than as navigation.
 */
export function PushView({
  visible,
  children,
}: {
  visible: boolean;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const progress = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, {
      duration: visible ? 300 : 240,
      easing: Easing.out(Easing.cubic),
    });
  }, [visible, progress]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: `${(1 - progress.value) * 100}%` }],
    // Skip compositing entirely once fully dismissed.
    opacity: progress.value === 0 ? 0 : 1,
  }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: colors.background },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}
