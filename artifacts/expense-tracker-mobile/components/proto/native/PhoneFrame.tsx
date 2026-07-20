import { Feather } from "@expo/vector-icons";
import React from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";

import { Text } from "@/components/ui";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

/** iPhone 14 logical resolution — the reference device for this design. */
const FRAME_W = 390;
const FRAME_H = 844;

/**
 * Constrains the prototype to a real phone viewport when it is being reviewed
 * in a desktop browser.
 *
 * WHY THIS EXISTS
 * ───────────────
 * The single biggest reason the prototype read as "a website" was that it
 * stretched to whatever width the browser window happened to be. No native app
 * is 700px wide. Pinning the canvas to 390×844, drawing a device bezel around
 * it, and adding the status bar and home indicator restores the proportions the
 * layout was actually designed against — text measure, tap-target ratios, and
 * how much content fits before a fold all become truthful.
 *
 * On a real device (or a narrow browser) this renders nothing but its children:
 * the OS already supplies the frame, and a fake one would be absurd.
 */
export function PhoneFrame({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  const { width, height } = useWindowDimensions();

  // Only dress the window when there is clearly room around a phone-sized
  // canvas — i.e. someone is reviewing on a laptop.
  const isDesktopWeb = Platform.OS === "web" && width > FRAME_W + 80 && height > 600;

  if (!isDesktopWeb) return <>{children}</>;

  const s = styles(colors);

  return (
    <View style={s.stage}>
      <View style={s.bezel}>
        <View style={s.screen}>
          <StatusBar />
          <View style={s.body}>{children}</View>
          <HomeIndicator />
        </View>
      </View>
      <Text variant="micro" style={s.caption}>
        ຕົວຢ່າງລະບົບ · iPhone 390 × 844
      </Text>
    </View>
  );
}

/** Faux OS status bar. Static values — a live clock would be noise in review. */
function StatusBar() {
  const colors = useColors();
  const s = styles(colors);
  return (
    <View style={s.statusBar}>
      <Text variant="micro" style={s.clock}>
        9:41
      </Text>
      <View style={s.notch} />
      <View style={s.statusIcons}>
        <Feather name="wifi" size={12} color={colors.foreground} />
        <Feather name="battery" size={13} color={colors.foreground} />
      </View>
    </View>
  );
}

function HomeIndicator() {
  const colors = useColors();
  const s = styles(colors);
  return (
    <View style={s.homeArea}>
      <View style={s.homeBar} />
    </View>
  );
}

/** Safe-area insets the frame simulates, so screens can pad correctly on web. */
export const FRAME_INSETS = { top: 44, bottom: 24 };

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    stage: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      // A neutral stage so the device reads as an object sitting on a surface,
      // independent of whichever scheme the app itself is rendering.
      backgroundColor: colors.scheme === "dark" ? "#141414" : "#E8E8E4",
      gap: spacing.md,
      paddingVertical: spacing.xl,
    },
    bezel: {
      width: FRAME_W + 16,
      height: FRAME_H + 16,
      borderRadius: 56,
      padding: 8,
      backgroundColor: "#0B0B0B",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: 0.35,
      shadowRadius: 40,
      elevation: 20,
    },
    screen: {
      flex: 1,
      borderRadius: 48,
      overflow: "hidden",
      backgroundColor: colors.background,
    },
    body: { flex: 1 },
    statusBar: {
      height: FRAME_INSETS.top,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.sm,
    },
    clock: { color: colors.foreground, width: 60 },
    notch: {
      width: 96,
      height: 26,
      borderRadius: radii.pill,
      backgroundColor: "#000000",
    },
    statusIcons: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      width: 60,
      justifyContent: "flex-end",
    },
    homeArea: {
      height: FRAME_INSETS.bottom,
      alignItems: "center",
      justifyContent: "center",
    },
    homeBar: {
      width: 134,
      height: 5,
      borderRadius: radii.pill,
      backgroundColor: colors.foreground,
      opacity: 0.35,
    },
    caption: { color: colors.scheme === "dark" ? "#6B6B6B" : "#8A8A82" },
  });
