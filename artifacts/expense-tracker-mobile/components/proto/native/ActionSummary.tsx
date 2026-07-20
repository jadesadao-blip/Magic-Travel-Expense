import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/ui";
import { accents } from "@/constants/accents";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

export interface SummaryTile {
  /** The figure — kept as a string so callers control formatting. */
  value: string;
  label: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  /** Status line under the label, rendered with a coloured dot. */
  status?: string;
  statusTone?: "urgent" | "warning" | "ok";
  /** Quiet caption at the bottom of the tile. */
  caption?: string;
  onPress?: () => void;
}

/**
 * Headline count plus a 2×2 grid of categorical tiles.
 *
 * This is the layout that makes the screen scannable: one number answers "how
 * much is on me", and the four tiles break it down without the reader parsing a
 * list. Each tile is a different accent so the eye can return to the same one
 * across sessions — position and colour together, not colour alone.
 */
export function ActionSummary({
  total,
  totalLabel,
  tiles,
  footerLabel,
  onFooterPress,
}: {
  total: string;
  totalLabel: string;
  tiles: readonly SummaryTile[];
  footerLabel?: string;
  onFooterPress?: () => void;
}) {
  const colors = useColors();
  const palette = accents(colors.scheme);
  const s = styles();

  const dotColor = (tone: SummaryTile["statusTone"]) =>
    tone === "urgent" ? colors.destructive : tone === "warning" ? colors.warning : colors.success;

  return (
    <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={s.totalRow}>
        <Text variant="display" numeric style={{ color: colors.primaryText }}>
          {total}
        </Text>
        <Text variant="bodyStrong" style={s.totalLabel}>
          {totalLabel}
        </Text>
      </View>

      <View style={s.grid}>
        {tiles.map((tile, i) => {
          const accent = palette[i % palette.length];
          const body = (
            <>
              <View style={s.tileTop}>
                <View style={[s.chip, { backgroundColor: accent.chip }]}>
                  <Feather name={tile.icon} size={16} color={accent.ink} />
                </View>
                <Text variant="title1" numeric style={{ color: accent.ink }}>
                  {tile.value}
                </Text>
              </View>
              <Text variant="subhead" numberOfLines={1}>
                {tile.label}
              </Text>
              {tile.status ? (
                <View style={s.statusRow}>
                  <View style={[s.dot, { backgroundColor: dotColor(tile.statusTone) }]} />
                  <Text
                    variant="micro"
                    numberOfLines={1}
                    style={[s.flex, { color: dotColor(tile.statusTone) }]}
                  >
                    {tile.status}
                  </Text>
                </View>
              ) : null}
              {tile.caption ? (
                <Text variant="micro" tone="muted" numberOfLines={1}>
                  {tile.caption}
                </Text>
              ) : null}
            </>
          );

          const tileStyle = [s.tile, { backgroundColor: accent.fill }];

          return tile.onPress ? (
            <Pressable
              key={tile.label}
              accessibilityRole="button"
              onPress={() => {
                tapFeedback();
                tile.onPress?.();
              }}
              style={({ pressed }) => [...tileStyle, pressed && s.pressed]}
            >
              {body}
            </Pressable>
          ) : (
            <View key={tile.label} style={tileStyle}>
              {body}
            </View>
          );
        })}
      </View>

      {footerLabel && onFooterPress ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            tapFeedback();
            onFooterPress();
          }}
          style={({ pressed }) => [
            s.footer,
            { backgroundColor: colors.secondary },
            pressed && s.pressed,
          ]}
        >
          <Text variant="subhead" style={{ color: colors.primaryText }}>
            {footerLabel}
          </Text>
          <Feather name="chevron-right" size={16} color={colors.primaryText} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = () =>
  StyleSheet.create({
    card: {
      borderRadius: radii.xl,
      borderWidth: StyleSheet.hairlineWidth,
      padding: spacing.lg,
      gap: spacing.lg,
    },
    totalRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
    totalLabel: { flex: 1, minWidth: 0 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
    tile: {
      // Two per row with one `spacing.md` gap between them.
      width: "47.6%",
      flexGrow: 1,
      borderRadius: radii.lg,
      padding: spacing.md,
      gap: spacing.xs,
    },
    tileTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    chip: {
      width: 32,
      height: 32,
      borderRadius: radii.sm,
      alignItems: "center",
      justifyContent: "center",
    },
    statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
    dot: { width: 6, height: 6, borderRadius: 3 },
    flex: { flex: 1, minWidth: 0 },
    footer: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderRadius: radii.md,
    },
    pressed: { opacity: 0.7 },
  });
