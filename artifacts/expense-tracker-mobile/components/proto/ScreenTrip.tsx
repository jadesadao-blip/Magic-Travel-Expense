import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { NavBar } from "@/components/proto/native/NavBar";

import {
  Badge,
  Button,
  Card,
  ListRow,
  ProgressBar,
  SectionHeader,
  SegmentedControl,
  StatTile,
  Text,
} from "@/components/ui";
import { STATUS, kip, kipShort, type MockTrip } from "@/components/proto/mockData";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

type Tab = "list" | "budget" | "money";

/**
 * Trip detail.
 *
 * WHAT CHANGED vs the shipped screen
 * ──────────────────────────────────
 * The real screen stacks the ledger card, per-diem section, category summary,
 * day timeline, settlement banner, and status history into one 2,600-line
 * scroll. Everything is visible, so nothing is findable.
 *
 * Here the same content is split three ways by the question being asked:
 *   ລາຍການ  — "what did I spend?"      (the daily job)
 *   ງົບປະມານ — "am I within budget?"    (the weekly check)
 *   ເງິນ     — "who owes whom?"          (the end-of-trip reckoning)
 *
 * The primary action stays pinned to the bottom so it is reachable by thumb
 * and never scrolls away.
 */
export function ScreenTrip({ trip, onBack, onAdd }: {
  trip: MockTrip;
  onBack: () => void;
  onAdd: () => void;
}) {
  const colors = useColors();
  const [tab, setTab] = useState<Tab>("list");
  const s = styles(colors);

  const left = trip.budgetLak - trip.spentLak;
  const over = left < 0;
  const st = STATUS[trip.status];

  const byDay = trip.expenses.reduce<Record<number, typeof trip.expenses>>((acc, e) => {
    (acc[e.day] ??= []).push(e);
    return acc;
  }, {});
  const days = Object.keys(byDay).map(Number).sort((a, b) => b - a);

  return (
    <View style={s.screen}>
      {/* No theme toggle on a pushed detail screen — the back button and the
          title already own the bar, and the toggle is one tap away on the tab
          it was reached from. */}
      <NavBar title={trip.name} onBack={onBack} compact themeToggle={false} />

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Text variant="footnote" tone="muted" numberOfLines={1}>
          {trip.place} · {trip.dates}
        </Text>
        {/* Status is stated once, at the top, with the next step attached —
            rather than as a bare enum badge the reader must decode. */}
        <Card style={s.statusCard}>
          <View style={s.statusRow}>
            <Badge label={st.label} tone={st.tone} solid />
            <Text variant="micro" tone="muted">
              {trip.days} ວັນ · {trip.people} ຄົນ
            </Text>
          </View>
          <Text variant="footnote" tone="muted">
            {st.next}
          </Text>
        </Card>

        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: "list", label: "ລາຍການ" },
            { value: "budget", label: "ງົບປະມານ" },
            { value: "money", label: "ເງິນ" },
          ]}
        />

        {tab === "list" && (
          <>
            {days.length === 0 ? (
              <Card style={s.emptyCard}>
                <Text variant="callout" tone="muted" style={s.center}>
                  ຍັງບໍ່ມີລາຍຈ່າຍ
                </Text>
                <Text variant="footnote" tone="muted" style={s.center}>
                  ກົດ “ເພີ່ມລາຍຈ່າຍ” ຂ້າງລຸ່ມ ເພື່ອບັນທຶກລາຍການທຳອິດ
                </Text>
              </Card>
            ) : (
              days.map((day) => (
                <View key={day}>
                  {/* Was "ໄທມ໌ລາຍ" — a transliteration of "timeline". */}
                  <SectionHeader
                    title={`ວັນທີ ${day} · ${byDay[day][0].date}`}
                    meta={kip(byDay[day].reduce((a, e) => a + e.amountLak, 0))}
                  />
                  <Card padded={false} style={s.listCard}>
                    {byDay[day].map((e, i, arr) => (
                      <ListRow
                        key={e.id}
                        title={e.title}
                        subtitle={`${e.category} · ${e.paid}`}
                        value={kip(e.amountLak)}
                        valueCaption={e.foreign}
                        valueTone={e.overBudget ? "destructive" : "default"}
                        divided={i < arr.length - 1}
                        onPress={() => {}}
                        leading={
                          <View style={[s.icon, { backgroundColor: colors.secondary }]}>
                            <Feather name={e.icon} size={16} color={colors.mutedForeground} />
                          </View>
                        }
                      />
                    ))}
                  </Card>
                </View>
              ))
            )}
          </>
        )}

        {tab === "budget" && (
          <>
            <View style={s.tiles}>
              <StatTile label="ໃຊ້ໄປແລ້ວ" value={kipShort(trip.spentLak)} icon="trending-up" />
              <StatTile
                label={over ? "ໃຊ້ເກີນງົບ" : "ຍັງໃຊ້ໄດ້"}
                value={kipShort(Math.abs(left))}
                icon={over ? "alert-triangle" : "check-circle"}
                tone={over ? "destructive" : "success"}
              />
            </View>

            <Card style={s.stack}>
              <View style={s.between}>
                <Text variant="footnote">ງົບປະມານທັງໝົດ</Text>
                <Text variant="footnote" numeric>
                  {kip(trip.budgetLak)}
                </Text>
              </View>
              <ProgressBar value={trip.spentLak} total={trip.budgetLak} height={8} />
              <Text variant="micro" tone="muted">
                ໃຊ້ໄປ {Math.round((trip.spentLak / trip.budgetLak) * 100)}% ຂອງງົບປະມານ
              </Text>
            </Card>

            <SectionHeader title="ແຍກຕາມໝວດ" />
            <Card padded={false} style={s.listCard}>
              {[
                { name: "ຄ່າທີ່ພັກ", spent: 3_600_000, budget: 4_000_000 },
                { name: "ຄ່າອາຫານ", spent: 1_850_000, budget: 2_500_000 },
                { name: "ຄ່າພາຫະນະ", spent: 1_720_000, budget: 1_500_000 },
                { name: "ຄ່າຮັບຮອງ", spent: 1_250_000, budget: 4_000_000 },
              ].map((c, i, arr) => {
                const isOver = c.spent > c.budget;
                return (
                  <View
                    key={c.name}
                    style={[
                      s.catRow,
                      i < arr.length - 1 && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: colors.separator,
                      },
                    ]}
                  >
                    <View style={s.between}>
                      <Text variant="callout">{c.name}</Text>
                      <Text
                        variant="footnote"
                        numeric
                        tone={isOver ? "destructive" : "default"}
                      >
                        {kipShort(c.spent)} / {kipShort(c.budget)}
                      </Text>
                    </View>
                    <ProgressBar value={c.spent} total={c.budget} />
                    {isOver && (
                      <Text variant="micro" tone="destructive">
                        ເກີນ {kip(c.spent - c.budget)}
                      </Text>
                    )}
                  </View>
                );
              })}
            </Card>
          </>
        )}

        {tab === "money" && (
          <>
            {/* The old "ສະສາງ" / "ເງິນແຮ" card, restated as a plain sentence
                about who pays whom. The arithmetic is unchanged. */}
            <Card style={s.stack}>
              <Text variant="caption" tone="muted">
                ສະຫຼຸບເງິນ
              </Text>
              <View style={s.between}>
                <Text variant="callout">ເງິນເບີກລ່ວງໜ້າ</Text>
                <Text variant="callout" numeric>
                  {kip(trip.advanceLak)}
                </Text>
              </View>
              <View style={s.between}>
                <Text variant="callout">ໃຊ້ໄປແລ້ວ</Text>
                <Text variant="callout" numeric>
                  −{kip(trip.spentLak)}
                </Text>
              </View>
              <View style={[s.divider, { backgroundColor: colors.separator }]} />
              <View style={s.between}>
                <Text variant="bodyStrong">
                  {trip.advanceLak >= trip.spentLak ? "ຕ້ອງສົ່ງເງິນຄືນບໍລິສັດ" : "ບໍລິສັດຕ້ອງຈ່າຍຄືນທ່ານ"}
                </Text>
                <Text
                  variant="title3"
                  numeric
                  tone={trip.advanceLak >= trip.spentLak ? "warning" : "success"}
                >
                  {kip(Math.abs(trip.advanceLak - trip.spentLak))}
                </Text>
              </View>
            </Card>

            <Card style={s.stack}>
              <Text variant="caption" tone="muted">
                ອັດຕາແລກປ່ຽນທີ່ໃຊ້
              </Text>
              {[
                ["USD", "1 $ = 22,000 ₭"],
                ["THB", "1 ฿ = 620 ₭"],
                ["CNY", "1 ¥ = 3,050 ₭"],
              ].map(([code, rate]) => (
                <View key={code} style={s.between}>
                  <Text variant="footnote">{code}</Text>
                  <Text variant="footnote" tone="muted" numeric>
                    {rate}
                  </Text>
                </View>
              ))}
              <Text variant="micro" tone="muted">
                ອັດຕານີ້ຖືກບັນທຶກໄວ້ຕອນສ້າງແຜນ ແລະ ຈະບໍ່ປ່ຽນອີກ
              </Text>
            </Card>
          </>
        )}
      </ScrollView>

      {/* Pinned so the daily action never scrolls out of thumb reach. */}
      <View style={[s.bar, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
        <Button
          label="ເພີ່ມລາຍຈ່າຍ"
          size="lg"
          fullWidth
          onPress={onAdd}
          icon={<Feather name="plus" size={18} color={colors.primaryForeground} />}
        />
      </View>
    </View>
  );
}

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: spacing["4xl"] },
    statusCard: { gap: spacing.sm },
    statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    listCard: { paddingHorizontal: spacing.lg },
    emptyCard: { gap: spacing.xs, paddingVertical: spacing["2xl"] },
    center: { textAlign: "center" },
    icon: {
      width: 32,
      height: 32,
      borderRadius: radii.sm,
      alignItems: "center",
      justifyContent: "center",
    },
    tiles: { flexDirection: "row", gap: spacing.sm },
    stack: { gap: spacing.sm },
    between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    catRow: { paddingVertical: spacing.md, gap: spacing.xs },
    divider: { height: StyleSheet.hairlineWidth, marginVertical: spacing.xs },
    bar: {
      padding: spacing.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
  });
