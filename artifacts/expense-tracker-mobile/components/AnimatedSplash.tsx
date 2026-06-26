import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { useColors } from "@/hooks/useColors";
import { landing } from "@/constants/strings";
import appIcon from "../assets/icon.png";

/**
 * One-shot animated splash that plays on cold launch before the auth flow.
 *
 * Sequence: logo fades in + scales 0.3 → 1.0, the title slides up and fades
 * in, the tagline fades in, then the whole screen fades out and calls
 * `onFinish`. Mounted as a full-screen overlay so the app underneath is ready
 * by the time the fade-out completes.
 */
export function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const colors = useColors();

  const logoOpacity = useSharedValue(0);
  const logoScale = useSharedValue(0.3);
  const titleOpacity = useSharedValue(0);
  const titleTranslate = useSharedValue(16);
  const taglineOpacity = useSharedValue(0);
  const screenOpacity = useSharedValue(1);

  useEffect(() => {
    logoOpacity.value = withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) });
    logoScale.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.back(1.4)) });

    titleOpacity.value = withDelay(450, withTiming(1, { duration: 400 }));
    titleTranslate.value = withDelay(
      450,
      withTiming(0, { duration: 450, easing: Easing.out(Easing.cubic) }),
    );

    taglineOpacity.value = withDelay(800, withTiming(1, { duration: 400 }));

    screenOpacity.value = withDelay(
      1700,
      withTiming(0, { duration: 400, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(onFinish)();
      }),
    );

    // Safety net: if the Reanimated worklet callback never fires (e.g. on
    // certain web/headless environments), call onFinish after the total
    // animation duration + a small buffer so the overlay never gets stuck.
    const safety = setTimeout(onFinish, 2600);
    return () => clearTimeout(safety);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const screenStyle = useAnimatedStyle(() => ({ opacity: screenOpacity.value }));
  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: titleOpacity.value,
    transform: [{ translateY: titleTranslate.value }],
  }));
  const taglineStyle = useAnimatedStyle(() => ({ opacity: taglineOpacity.value }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.container, { backgroundColor: colors.background }, screenStyle]}
    >
      <View style={styles.center}>
        <Animated.View style={[styles.glow, { backgroundColor: colors.primary }, logoStyle]} />
        <Animated.Image source={appIcon} style={[styles.logo, logoStyle]} resizeMode="cover" />
        <Animated.Text style={[styles.title, { color: colors.foreground }, titleStyle]}>
          {landing.title}
        </Animated.Text>
        <Animated.Text style={[styles.tagline, { color: colors.mutedForeground }, taglineStyle]}>
          {landing.splashTagline}
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", justifyContent: "center", zIndex: 1000 },
  center: { alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
  glow: {
    position: "absolute",
    top: -28,
    width: 160,
    height: 160,
    borderRadius: 80,
    opacity: 0.18,
  },
  logo: {
    width: 104,
    height: 104,
    borderRadius: 24,
    marginBottom: 28,
  },
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 24,
    textAlign: "center",
    lineHeight: 32,
  },
  tagline: {
    fontFamily: "NotoSansLao_400Regular",
    fontSize: 13,
    textAlign: "center",
    marginTop: 10,
    lineHeight: 20,
  },
});
