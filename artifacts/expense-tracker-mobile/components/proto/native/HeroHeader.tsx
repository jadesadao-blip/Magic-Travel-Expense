import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/ui";
import { HERO_GRADIENT } from "@/constants/accents";
import { HIT_SLOP, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface HeroAction {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
  /** Small count bubble on the button, e.g. unread notifications. */
  badge?: number;
}

/**
 * Deep gradient header with the greeting and circular action buttons.
 *
 * The content sheet below is drawn with a large top radius that overlaps this
 * band, so the header reads as a layer *behind* the content rather than a bar
 * stacked above it. That overlap is most of what separates this from a web page
 * header, and it gives the screen a fixed anchor while the content scrolls.
 *
 * Text here is always white: the gradient is dark in both schemes, so this is
 * one of the few places a fixed ink color is correct rather than a token.
 */
export function HeroHeader({
  title,
  subtitle,
  greeting,
  meta,
  onBack,
  actions = [],
}: {
  title: string;
  subtitle?: string;
  /** Personal line under the title block. */
  greeting?: string;
  /** Small line under the greeting — role, department, date. */
  meta?: string;
  onBack?: () => void;
  actions?: readonly HeroAction[];
}) {
  const colors = useColors();
  const s = styles();

  return (
    <LinearGradient
      colors={HERO_GRADIENT[colors.scheme]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.hero}
    >
      <View style={s.topRow}>
        {onBack ? (
          <Pressable
            onPress={() => {
              tapFeedback();
              onBack();
            }}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="ກັບຄືນ"
            style={s.circleBtn}
          >
            <Feather name="arrow-left" size={19} color="#FFFFFF" />
          </Pressable>
        ) : null}

        <View style={s.titleBlock}>
          <Text variant="title2" numberOfLines={1} style={s.onHero}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="footnote" numberOfLines={1} style={s.onHeroDim}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {actions.map((a) => (
          <Pressable
            key={a.label}
            onPress={() => {
              tapFeedback();
              a.onPress();
            }}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            style={s.circleBtn}
          >
            <Feather name={a.icon} size={18} color="#FFFFFF" />
            {a.badge ? (
              <View style={[s.badge, { backgroundColor: colors.destructive }]}>
                <Text variant="micro" style={s.badgeText}>
                  {a.badge > 9 ? "9+" : a.badge}
                </Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>

      {greeting ? (
        <View style={s.greetBlock}>
          <Text variant="title3" numberOfLines={1} style={s.onHero}>
            {greeting}
          </Text>
          {meta ? (
            <Text variant="footnote" numberOfLines={1} style={s.onHeroDim}>
              {meta}
            </Text>
          ) : null}
        </View>
      ) : null}
    </LinearGradient>
  );
}

/** How far the content sheet pulls up over the hero. */
export const HERO_OVERLAP = spacing["2xl"];

const styles = () =>
  StyleSheet.create({
    hero: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      // The sheet below overlaps by HERO_OVERLAP, so pad the bottom by that
      // much again or the greeting sits under it.
      paddingBottom: HERO_OVERLAP + spacing.lg,
      gap: spacing.lg,
    },
    topRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    titleBlock: { flex: 1, minWidth: 0 },
    circleBtn: {
      width: 40,
      height: 40,
      borderRadius: radii.pill,
      alignItems: "center",
      justifyContent: "center",
      // Translucent white reads as "on the gradient" at any gradient stop,
      // which a solid fill would not.
      backgroundColor: "rgba(255, 255, 255, 0.16)",
    },
    onHero: { color: "#FFFFFF" },
    onHeroDim: { color: "rgba(255, 255, 255, 0.72)" },
    greetBlock: { gap: 1 },
    badge: {
      position: "absolute",
      top: 2,
      right: 2,
      minWidth: 15,
      height: 15,
      borderRadius: radii.pill,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 3,
    },
    badgeText: { color: "#FFFFFF", fontSize: 9 },
  });
