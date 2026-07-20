import { Feather } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ListRow,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatTile,
  Text,
} from "@/components/ui";
import { PROTOTYPE_ENABLED } from "@/constants/prototype";
import { palettes, radii, spacing, typography, type Palette } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { useTheme, type ThemeMode } from "@/theme/ThemeProvider";

/**
 * Design-system prototype gallery.
 *
 * WHY THIS EXISTS
 * ───────────────
 * Every real screen sits behind Clerk sign-in and a live API, so reviewing the
 * UI used to mean provisioning a database and authenticating. This route
 * renders the entire visual language from static data at `/prototype` — no
 * auth, no network — so the design can be reviewed, and both color schemes
 * compared, in a browser or on a device.
 *
 * It is also the only place the light/dark switch can be exercised without an
 * account, which matters because a real OS appearance change is the one thing
 * a headless browser cannot simulate faithfully.
 *
 * DEV ONLY: guarded by `__DEV__` so it is unreachable in a production build.
 */

const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Token groups rendered as swatches, in the order a reader should learn them. */
const SWATCH_GROUPS: readonly { title: string; tokens: readonly (keyof Palette)[] }[] = [
  {
    title: "Surfaces",
    tokens: ["background", "surface", "card", "secondary", "muted", "accent", "skeleton"],
  },
  {
    title: "Ink",
    tokens: ["foreground", "subtleForeground", "mutedForeground", "cardForeground"],
  },
  {
    title: "Brand — fill vs ink",
    tokens: ["primary", "primaryForeground", "primaryText", "primarySoft", "primaryBorder"],
  },
  {
    title: "Semantic fills",
    tokens: ["destructive", "success", "warning", "info"],
  },
  {
    title: "Semantic ink",
    tokens: ["destructiveText", "successText", "warningText", "infoText"],
  },
  {
    title: "Semantic tints",
    tokens: ["destructiveSoft", "successSoft", "warningSoft", "infoSoft"],
  },
  {
    title: "Trip status",
    tokens: [
      "statusDraft",
      "statusActive",
      "statusSubmitted",
      "statusApproved",
      "statusRejected",
      "statusCleared",
    ],
  },
  {
    title: "Lines",
    tokens: ["border", "separator", "input", "ring"],
  },
];

export default function PrototypeScreen() {
  const colors = useColors();
  const { mode, scheme, setMode } = useTheme();
  const insets = useSafeAreaInsets();
  const [chip, setChip] = useState("all");
  const [progress, setProgress] = useState(0.42);

  // Keeping the gallery out of production builds means it can stay generous
  // and un-optimized without any shipping cost.
  if (!PROTOTYPE_ENABLED) return <Redirect href="/" />;

  const s = styles(colors);

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={[
        s.content,
        { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing["4xl"] },
      ]}
      testID="prototype-screen"
    >
      <Text variant="display">Design system</Text>
      <Text variant="footnote" tone="muted">
        Magic Travel Expense · mobile · rendering the {scheme} scheme
      </Text>

      <View style={s.themeSwitch}>
        <SegmentedControl
          testID="prototype-theme"
          value={mode}
          onChange={setMode}
          options={THEME_OPTIONS.map((o) => ({ ...o, testID: `prototype-theme-${o.value}` }))}
        />
      </View>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Color tokens" meta={`${Object.keys(palettes[scheme]).length} tokens`} />
      {SWATCH_GROUPS.map((group) => (
        <View key={group.title} style={s.group}>
          <Text variant="caption" tone="muted" style={s.groupTitle}>
            {group.title}
          </Text>
          <Card padded={false} style={s.swatchCard}>
            {group.tokens.map((token, i) => (
              <View
                key={token}
                style={[
                  s.swatchRow,
                  i < group.tokens.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                  },
                ]}
              >
                <View style={[s.swatch, { backgroundColor: palettes[scheme][token] }]} />
                <Text variant="footnote" style={s.swatchName} numberOfLines={1}>
                  {token}
                </Text>
                <Text variant="micro" tone="muted" numeric>
                  {palettes[scheme][token]}
                </Text>
              </View>
            ))}
          </Card>
        </View>
      ))}

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Typography" meta={`${Object.keys(typography).length} steps`} />
      <Card>
        {(Object.keys(typography) as (keyof typeof typography)[]).map((variant) => (
          <View key={variant} style={s.typeRow}>
            <Text variant={variant} numberOfLines={1}>
              ບັນທຶກຄ່າໃຊ້ຈ່າຍ Aa
            </Text>
            <Text variant="micro" tone="muted" numeric>
              {variant} · {typography[variant].fontSize}/{typography[variant].lineHeight}
            </Text>
          </View>
        ))}
        <View style={s.typeRow}>
          <Text variant="title2" numeric>
            1,250,000 ₭
          </Text>
          <Text variant="micro" tone="muted">
            numeric · Inter tabular figures
          </Text>
        </View>
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Buttons" />
      <Card style={s.stack}>
        {(["primary", "secondary", "outline", "ghost", "destructive"] as const).map((variant) => (
          <View key={variant} style={s.row}>
            <Button label={variant} variant={variant} size="sm" />
            <Button label={variant} variant={variant} size="md" />
          </View>
        ))}
        <View style={s.row}>
          <Button label="Loading" loading />
          <Button label="Disabled" disabled />
        </View>
        <Button
          label="Full width · large"
          size="lg"
          fullWidth
          icon={<Feather name="plus" size={16} color={colors.primaryForeground} />}
        />
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Badges" />
      <Card style={s.stack}>
        <Text variant="caption" tone="muted">
          Soft (default)
        </Text>
        <View style={s.wrap}>
          {(["neutral", "primary", "success", "warning", "destructive", "info"] as const).map(
            (tone) => (
              <Badge key={tone} label={tone} tone={tone} />
            ),
          )}
        </View>
        <Text variant="caption" tone="muted">
          Solid
        </Text>
        <View style={s.wrap}>
          {(["neutral", "primary", "success", "warning", "destructive", "info"] as const).map(
            (tone) => (
              <Badge key={tone} label={tone} tone={tone} solid />
            ),
          )}
        </View>
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Chips" />
      <Card>
        <View style={s.wrap}>
          {[
            { key: "all", label: "ທັງໝົດ", count: 24 },
            { key: "draft", label: "ຮ່າງ", count: 3 },
            { key: "active", label: "ກຳລັງດຳເນີນ", count: 8 },
            { key: "submitted", label: "ສົ່ງແລ້ວ", count: 5 },
          ].map((c) => (
            <Chip
              key={c.key}
              label={c.label}
              count={c.count}
              selected={chip === c.key}
              onPress={() => setChip(c.key)}
            />
          ))}
          <Chip label="Disabled" disabled />
        </View>
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Stat tiles" />
      <View style={s.row}>
        <StatTile label="ໃຊ້ໄປແລ້ວ" value="8.4M" unit="₭" icon="trending-up" caption="of 12.0M" />
        <StatTile label="ຍັງເຫຼືອ" value="3.6M" unit="₭" icon="credit-card" tone="success" />
      </View>
      <View style={[s.row, s.rowGap]}>
        <StatTile label="ເກີນງົບ" value="1.2M" unit="₭" icon="alert-triangle" tone="destructive" />
        <StatTile label="ວັນເດີນທາງ" value="7" unit="ວັນ" icon="calendar" tone="primary" />
      </View>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Budget progress" actionLabel="Cycle" onAction={() => setProgress((p) => (p >= 1.2 ? 0.2 : p + 0.25))} />
      <Card style={s.stack}>
        {[
          { label: "Under budget", value: 0.45 },
          { label: "Near limit (≥85%)", value: 0.9 },
          { label: "Over budget", value: 1.25 },
          { label: "Interactive", value: progress },
        ].map((p) => (
          <View key={p.label} style={s.progressRow}>
            <View style={s.progressLabel}>
              <Text variant="footnote">{p.label}</Text>
              <Text variant="micro" tone="muted" numeric>
                {Math.round(p.value * 100)}%
              </Text>
            </View>
            <ProgressBar value={p.value} total={1} />
          </View>
        ))}
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="List rows" />
      <Card padded={false} style={s.listCard}>
        <ListRow
          title="ອາຫານທ່ຽງ"
          subtitle="12 ມິຖຸນາ · ເງິນສົດ"
          value="250,000 ₭"
          valueCaption="฿1,700"
          divided
          leading={<Feather name="coffee" size={18} color={colors.mutedForeground} />}
          onPress={() => {}}
        />
        <ListRow
          title="ໂຮງແຮມ"
          subtitle="12–14 ມິຖຸນາ · ບັດເຄຣດິດ"
          value="1,800,000 ₭"
          valueCaption="$82.00"
          divided
          leading={<Feather name="home" size={18} color={colors.mutedForeground} />}
          onPress={() => {}}
        />
        <ListRow
          title="ເກີນງົບປະມານ"
          subtitle="ໝວດ: ພາຫະນະ"
          value="+420,000 ₭"
          valueTone="destructive"
          leading={<Feather name="alert-circle" size={18} color={colors.destructiveText} />}
        />
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Trip status" />
      <Card padded={false} style={s.listCard}>
        {(
          [
            ["DRAFT", "statusDraft"],
            ["ACTIVE", "statusActive"],
            ["SUBMITTED", "statusSubmitted"],
            ["APPROVED", "statusApproved"],
            ["REJECTED", "statusRejected"],
            ["CLEARED", "statusCleared"],
          ] as const
        ).map(([status, token], i, arr) => (
          <ListRow
            key={status}
            title={status}
            subtitle={palettes[scheme][token]}
            divided={i < arr.length - 1}
            leading={
              <View style={[s.statusDot, { backgroundColor: palettes[scheme][token] }]} />
            }
          />
        ))}
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Empty state" />
      <Card padded={false}>
        <EmptyState
          icon="map"
          title="ຍັງບໍ່ມີການເດີນທາງ"
          description="ສ້າງແຜນການເດີນທາງທຳອິດຂອງທ່ານ ເພື່ອເລີ່ມບັນທຶກຄ່າໃຊ້ຈ່າຍ."
          actionLabel="ສ້າງແຜນໃໝ່"
          onAction={() => {}}
        />
      </Card>

      {/* ---------------------------------------------------------------- */}
      <SectionHeader title="Spacing & radii" />
      <Card style={s.stack}>
        <Text variant="caption" tone="muted">
          Spacing (4pt scale)
        </Text>
        <View style={s.wrap}>
          {(Object.keys(spacing) as (keyof typeof spacing)[]).map((k) => (
            <View key={k} style={s.metric}>
              <View style={[s.metricBar, { width: spacing[k], backgroundColor: colors.primary }]} />
              <Text variant="micro" tone="muted" numeric>
                {k} {spacing[k]}
              </Text>
            </View>
          ))}
        </View>
        <Text variant="caption" tone="muted">
          Radii
        </Text>
        <View style={s.wrap}>
          {(Object.keys(radii) as (keyof typeof radii)[]).map((k) => (
            <View key={k} style={s.metric}>
              <View
                style={[
                  s.radiusBox,
                  { borderRadius: radii[k], borderColor: colors.primaryBorder },
                ]}
              />
              <Text variant="micro" tone="muted" numeric>
                {k} {radii[k]}
              </Text>
            </View>
          ))}
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: spacing.lg, gap: 0 },
    themeSwitch: { marginTop: spacing.lg },
    group: { marginBottom: spacing.md },
    groupTitle: { marginBottom: spacing.xs },
    swatchCard: { paddingHorizontal: spacing.md },
    swatchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingVertical: spacing.sm + 2,
    },
    swatch: {
      width: 34,
      height: 34,
      borderRadius: radii.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    swatchName: { flex: 1, minWidth: 0 },
    typeRow: {
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.separator,
      gap: 2,
    },
    stack: { gap: spacing.md },
    row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    rowGap: { marginTop: spacing.sm },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
    listCard: { paddingHorizontal: spacing.lg },
    progressRow: { gap: spacing.xs },
    progressLabel: { flexDirection: "row", justifyContent: "space-between" },
    statusDot: { width: 12, height: 12, borderRadius: radii.pill },
    metric: { alignItems: "center", gap: spacing.xs, minWidth: 52 },
    metricBar: { height: 16, borderRadius: 2, minWidth: 2 },
    radiusBox: { width: 34, height: 34, borderWidth: 2 },
  });
