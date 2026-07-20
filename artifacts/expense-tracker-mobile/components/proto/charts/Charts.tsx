import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";

import { Text } from "@/components/ui";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

/**
 * Charts for the dashboard.
 *
 * Hand-drawn with `react-native-svg` rather than a charting library: these are
 * two fixed shapes with no interaction, and every RN chart package would add
 * megabytes plus its own theming system to fight with. Both read from the
 * theme, so they invert correctly in light mode.
 */

/** Series colours. Brand first, then hues chosen to stay distinct in both schemes. */
export function seriesColors(colors: ReturnType<typeof useColors>): string[] {
  return [
    colors.primary,
    colors.info,
    "#A855F7",
    colors.success,
    colors.warning,
    colors.mutedForeground,
  ];
}

export interface BarDatum {
  label: string;
  value: number;
}

/**
 * Monthly spend. Bars are drawn against the largest month rather than a fixed
 * ceiling, so a quiet year still reads — and the peak month is labelled so the
 * scale is never ambiguous.
 */
export function BarChart({
  data,
  height = 140,
  format,
}: {
  data: readonly BarDatum[];
  height?: number;
  format: (value: number) => string;
}) {
  const colors = useColors();
  const s = styles();
  const max = Math.max(...data.map((d) => d.value), 1);
  const peak = data.reduce((a, b) => (b.value > a.value ? b : a), data[0]);

  return (
    <View style={s.block}>
      <View style={[s.bars, { height }]}>
        {data.map((d) => {
          const ratio = d.value / max;
          return (
            <View key={d.label} style={s.barSlot}>
              <View
                style={[
                  s.bar,
                  {
                    // A 2px floor keeps empty months visible as a baseline
                    // rather than vanishing, which would read as missing data.
                    height: Math.max(2, ratio * (height - 18)),
                    backgroundColor: d.value > 0 ? colors.primary : colors.secondary,
                  },
                ]}
              />
              <Text variant="micro" tone="muted" numberOfLines={1} style={s.barLabel}>
                {d.label}
              </Text>
            </View>
          );
        })}
      </View>
      <Text variant="micro" tone="muted">
        ສູງສຸດ: {peak.label} · {format(peak.value)}
      </Text>
    </View>
  );
}

export interface SliceDatum {
  label: string;
  value: number;
  count?: number;
}

/**
 * Category breakdown. The centre carries the total, so the ring answers "of
 * what?" without a separate caption, and the legend gives the exact figures a
 * ring cannot convey.
 */
export function DonutChart({
  data,
  total,
  centerLabel,
  format,
  size = 132,
}: {
  data: readonly SliceDatum[];
  total: number;
  centerLabel: string;
  format: (value: number) => string;
  size?: number;
}) {
  const colors = useColors();
  const palette = seriesColors(colors);
  const s = styles();

  const stroke = 22;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const arcs = data.map((d, i) => {
    const share = total > 0 ? d.value / total : 0;
    const arc = {
      color: palette[i % palette.length],
      length: share * circumference,
      offset,
      share,
    };
    offset += arc.length;
    return arc;
  });

  return (
    <View style={s.donutRow}>
      <View>
        <Svg width={size} height={size}>
          {/* Rotated so the first slice starts at 12 o'clock. */}
          <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={colors.secondary}
              strokeWidth={stroke}
              fill="none"
            />
            {arcs.map((a, i) => (
              <Circle
                key={i}
                cx={size / 2}
                cy={size / 2}
                r={r}
                stroke={a.color}
                strokeWidth={stroke}
                fill="none"
                strokeDasharray={`${a.length} ${circumference - a.length}`}
                strokeDashoffset={-a.offset}
              />
            ))}
          </G>
        </Svg>
        <View style={[StyleSheet.absoluteFill, s.donutCenter]}>
          <Text variant="caption" numeric numberOfLines={1}>
            {format(total)}
          </Text>
          <Text variant="micro" tone="muted" numberOfLines={1}>
            {centerLabel}
          </Text>
        </View>
      </View>

      <View style={s.legend}>
        {data.map((d, i) => (
          <View key={d.label} style={s.legendRow}>
            <View style={[s.dot, { backgroundColor: palette[i % palette.length] }]} />
            <Text variant="footnote" numberOfLines={1} style={s.legendLabel}>
              {d.label}
            </Text>
            <Text variant="micro" tone="muted" numeric>
              {total > 0 ? Math.round((d.value / total) * 100) : 0}%
            </Text>
            <Text variant="footnote" numeric numberOfLines={1}>
              {format(d.value)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Horizontal ranked bars — used for spend by destination, where the labels are
 * words rather than dates and a vertical axis would truncate them.
 */
export function RankedBars({
  data,
  format,
}: {
  data: readonly { label: string; value: number; count: number; accent?: string }[];
  format: (value: number) => string;
}) {
  const colors = useColors();
  const s = styles();
  const max = Math.max(...data.map((d) => d.value), 1);

  return (
    <View style={s.ranked}>
      {data.map((d) => (
        <View key={d.label} style={s.rankRow}>
          <View style={s.rankHead}>
            <Text variant="footnote" numberOfLines={1} style={s.legendLabel}>
              {d.label}
            </Text>
            <Text variant="micro" tone="muted" numeric>
              {d.count} ລາຍການ
            </Text>
            <Text variant="footnote" numeric>
              {format(d.value)}
            </Text>
          </View>
          <View style={[s.track, { backgroundColor: colors.secondary }]}>
            <View
              style={[
                s.fill,
                {
                  width: `${(d.value / max) * 100}%`,
                  backgroundColor: d.accent ?? colors.primary,
                },
              ]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Shared by the charts above; no palette needed since colours are passed in. */
const styles = () =>
  StyleSheet.create({
    block: { gap: spacing.sm },
    bars: { flexDirection: "row", alignItems: "flex-end", gap: 3 },
    barSlot: { flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 4 },
    bar: { width: "100%", borderRadius: 3, minHeight: 2 },
    barLabel: { fontSize: 9 },
    donutRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
    donutCenter: { alignItems: "center", justifyContent: "center" },
    legend: { flex: 1, minWidth: 0, gap: spacing.sm },
    legendRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 2 },
    legendLabel: { flex: 1, minWidth: 0 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    ranked: { gap: spacing.md },
    rankRow: { gap: spacing.xs },
    rankHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    track: { height: 6, borderRadius: radii.pill, overflow: "hidden" },
    fill: { height: 6, borderRadius: radii.pill },
  });
