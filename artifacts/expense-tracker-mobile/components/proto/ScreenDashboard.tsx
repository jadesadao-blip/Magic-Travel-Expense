import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { BarChart, DonutChart, RankedBars } from "@/components/proto/charts/Charts";
import { HeroHeader, HERO_OVERLAP } from "@/components/proto/native/HeroHeader";
import { MONTH_SHORT, buildDashboard } from "@/components/proto/analytics";
import { kip, kipShort, type MockTrip } from "@/components/proto/mockData";
import { ProgressBar, Text } from "@/components/ui";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { useTheme } from "@/theme/ThemeProvider";
import { tapFeedback } from "@/utils/haptics";

/**
 * Dashboard — the finance/manager overview.
 *
 * Every figure comes from `buildDashboard()`, which derives from the same trip
 * list the other screens render, so no card can contradict another. Each
 * summary shows a count *and* an amount: "how many" and "how much" are
 * different questions and both get asked.
 */
export function ScreenDashboard({
  trips,
  onSeeTrips,
  onNewTrip,
}: {
  trips: readonly MockTrip[];
  onSeeTrips: () => void;
  onNewTrip: () => void;
}) {
  const colors = useColors();
  const { scheme, setMode } = useTheme();
  const d = buildDashboard(trips);
  const s = styles();

  const used = d.budgetLak ? d.spent.amountLak / d.budgetLak : 0;

  const CARDS = [
    {
      label: "ຕ້ອງດຳເນີນການ",
      icon: "alert-circle" as const,
      totals: d.needsAction,
      tone: "primary" as const,
    },
    {
      label: "ລໍຖ້າອະນຸມັດ",
      icon: "clock" as const,
      totals: d.awaitingApproval,
      tone: "warning" as const,
    },
    {
      label: "ລໍຖ້າຈ່າຍຄືນ",
      icon: "credit-card" as const,
      totals: d.awaitingPayment,
      tone: "info" as const,
    },
    {
      label: "ຈ່າຍຄືນແລ້ວ",
      icon: "check-circle" as const,
      totals: d.settled,
      tone: "success" as const,
    },
  ];

  const toneColor = {
    primary: colors.primaryText,
    warning: colors.warningText,
    info: colors.infoText,
    success: colors.successText,
  };

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <HeroHeader
        title="ພາບລວມ"
        subtitle="ຄ່າໃຊ້ຈ່າຍການເດີນທາງ · ປີ 2026"
        greeting="ສະບາຍດີ, ສົມສະໜຸກ"
        meta="ພະນັກງານ · ຝ່າຍການເງິນ"
        actions={[
          // Theme toggle lives in the header, not only in Settings: it is the
          // control people reach for most often on a phone (walking outdoors,
          // reading in bed) and burying it three taps deep made reviewers
          // conclude the app had no light mode at all.
          {
            icon: scheme === "dark" ? "sun" : "moon",
            label: scheme === "dark" ? "ປ່ຽນເປັນໂໝດສະຫວ່າງ" : "ປ່ຽນເປັນໂໝດມືດ",
            onPress: () => setMode(scheme === "dark" ? "light" : "dark"),
          },
          { icon: "bell", label: "ການແຈ້ງເຕືອນ", onPress: () => {}, badge: d.needsAction.count },
        ]}
      />

      <View style={[s.sheet, { backgroundColor: colors.background }]}>
        <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          {/* Headline: total spend against total budget. */}
          <View style={[s.headline, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text variant="caption" tone="muted">
              ໃຊ້ຈ່າຍທັງໝົດ
            </Text>
            <View style={s.headlineRow}>
              <Text variant="display" numeric>
                {kipShort(d.spent.amountLak)}
              </Text>
              <Text variant="footnote" tone="muted">
                {d.spent.count} ການເດີນທາງ
              </Text>
            </View>
            <ProgressBar value={d.spent.amountLak} total={d.budgetLak} height={8} />
            <View style={s.between}>
              <Text variant="micro" tone="muted">
                ຈາກງົບ {kip(d.budgetLak)}
              </Text>
              <Text variant="micro" tone={used > 1 ? "destructive" : "muted"} numeric>
                {Math.round(used * 100)}%
              </Text>
            </View>
            {d.overBudget.count > 0 && (
              <View style={[s.warnRow, { backgroundColor: colors.destructiveSoft }]}>
                <Feather name="alert-triangle" size={13} color={colors.destructiveText} />
                <Text variant="micro" tone="destructive" style={s.flex}>
                  ເກີນງົບ {d.overBudget.count} ລາຍການ · {kip(d.overBudget.amountLak)}
                </Text>
              </View>
            )}
          </View>

          {/* Status cards — count and amount together. */}
          <View style={s.grid}>
            {CARDS.map((c) => (
              <Pressable
                key={c.label}
                accessibilityRole="button"
                onPress={() => {
                  tapFeedback();
                  onSeeTrips();
                }}
                style={({ pressed }) => [
                  s.card,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  pressed && { backgroundColor: colors.accent },
                ]}
              >
                <View style={s.cardHead}>
                  <Feather name={c.icon} size={14} color={toneColor[c.tone]} />
                  <Text variant="micro" tone="muted" numberOfLines={1} style={s.flex}>
                    {c.label}
                  </Text>
                </View>
                <Text variant="title1" numeric style={{ color: toneColor[c.tone] }}>
                  {c.totals.count}
                </Text>
                <Text variant="footnote" numeric numberOfLines={1}>
                  {kipShort(c.totals.amountLak)}
                </Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            testID="proto-new-trip"
            accessibilityRole="button"
            onPress={() => {
              tapFeedback();
              onNewTrip();
            }}
            style={({ pressed }) => [
              s.cta,
              { backgroundColor: colors.primary },
              pressed && { opacity: 0.85 },
            ]}
          >
            <Feather name="plus" size={18} color={colors.primaryForeground} />
            <Text variant="bodyStrong" style={{ color: colors.primaryForeground }}>
              ສ້າງແຜນເດີນທາງໃໝ່
            </Text>
          </Pressable>

          <Section title="ລາຍຈ່າຍລາຍເດືອນ" meta="ປີ 2026">
            <BarChart
              data={MONTH_SHORT.map((label, i) => ({ label, value: d.monthly[i] }))}
              format={kipShort}
            />
          </Section>

          <Section title="ແຍກຕາມປະເພດຄ່າໃຊ້ຈ່າຍ" meta={`${d.byCategory.length} ປະເພດ`}>
            <DonutChart
              data={d.byCategory.slice(0, 5).map((c) => ({
                label: c.label,
                value: c.amountLak,
                count: c.count,
              }))}
              total={d.spent.amountLak}
              centerLabel="ລວມ"
              format={kipShort}
            />
          </Section>

          <Section title="ແຍກຕາມປະເທດປາຍທາງ" meta={`${d.byCountry.length} ປະເທດ`}>
            <RankedBars
              data={d.byCountry.map((c) => ({
                label: c.label,
                value: c.amountLak,
                count: c.count,
                accent: c.domestic ? colors.success : colors.info,
              }))}
              format={kipShort}
            />
            <View style={s.splitRow}>
              <SplitTile
                label="ພາຍໃນປະເທດ"
                totals={d.domestic}
                total={d.spent.amountLak}
                accent={colors.success}
              />
              <SplitTile
                label="ຕ່າງປະເທດ"
                totals={d.overseas}
                total={d.spent.amountLak}
                accent={colors.info}
              />
            </View>
          </Section>
        </ScrollView>
      </View>
    </View>
  );
}

function Section({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: string;
  children: React.ReactNode;
}) {
  const colors = useColors();
  const s = styles();
  return (
    <View style={[s.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={s.between}>
        <Text variant="subhead">{title}</Text>
        {meta ? (
          <Text variant="micro" tone="muted">
            {meta}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function SplitTile({
  label,
  totals,
  total,
  accent,
}: {
  label: string;
  totals: { count: number; amountLak: number };
  total: number;
  accent: string;
}) {
  const colors = useColors();
  const s = styles();
  const pct = total ? Math.round((totals.amountLak / total) * 100) : 0;
  return (
    <View style={[s.splitTile, { backgroundColor: colors.secondary }]}>
      <View style={s.cardHead}>
        <View style={[s.dot, { backgroundColor: accent }]} />
        <Text variant="micro" tone="muted" numberOfLines={1} style={s.flex}>
          {label}
        </Text>
        <Text variant="micro" tone="muted" numeric>
          {pct}%
        </Text>
      </View>
      <Text variant="title3" numeric>
        {kipShort(totals.amountLak)}
      </Text>
      <Text variant="micro" tone="muted" numeric>
        {totals.count} ການເດີນທາງ
      </Text>
    </View>
  );
}

const styles = () =>
  StyleSheet.create({
    screen: { flex: 1 },
    sheet: {
      flex: 1,
      marginTop: -HERO_OVERLAP,
      borderTopLeftRadius: radii["2xl"],
      borderTopRightRadius: radii["2xl"],
    },
    content: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing["5xl"],
      gap: spacing.md,
    },
    flex: { flex: 1, minWidth: 0 },
    between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    headline: {
      borderRadius: radii.xl,
      borderWidth: StyleSheet.hairlineWidth,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    headlineRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
    warnRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 2,
      padding: spacing.sm,
      borderRadius: radii.sm,
    },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    card: {
      width: "47.8%",
      flexGrow: 1,
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      padding: spacing.md,
      gap: 2,
    },
    cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 2 },
    cta: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm,
      paddingVertical: spacing.lg,
      borderRadius: radii.lg,
    },
    section: {
      borderRadius: radii.xl,
      borderWidth: StyleSheet.hairlineWidth,
      padding: spacing.lg,
      gap: spacing.md,
    },
    splitRow: { flexDirection: "row", gap: spacing.sm },
    splitTile: { flex: 1, borderRadius: radii.md, padding: spacing.md, gap: 2 },
    dot: { width: 8, height: 8, borderRadius: 4 },
  });
