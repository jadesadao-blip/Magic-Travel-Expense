import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";

import { NavBar } from "@/components/proto/native/NavBar";
import { STATUS, kip, kipShort, type MockTrip, type Status } from "@/components/proto/mockData";
import { Button, ProgressBar, Text } from "@/components/ui";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { successFeedback, tapFeedback, warningFeedback } from "@/utils/haptics";

/**
 * Travel list and approval queue — one screen.
 *
 * They were separate before, which meant a manager checked two places for the
 * same records and the same trip rendered differently in each. They are the
 * same list with a different filter, so this is one screen with a status
 * filter; the approve/reject actions simply appear on the rows the current
 * user can act on.
 */

type FilterKey = "all" | Status;

const FILTERS: readonly { key: FilterKey; label: string }[] = [
  { key: "all", label: "ທັງໝົດ" },
  { key: "ACTIVE", label: "ກຳລັງເດີນທາງ" },
  { key: "SUBMITTED", label: "ລໍຖ້າອະນຸມັດ" },
  { key: "APPROVED", label: "ລໍຖ້າຈ່າຍຄືນ" },
  { key: "REJECTED", label: "ຕ້ອງແກ້ໄຂ" },
  { key: "CLEARED", label: "ຈົບແລ້ວ" },
];

/** Status colour for the card's dot. Keyed off the tone the status declares. */
function statusColor(
  tone: (typeof STATUS)[Status]["tone"],
  colors: ReturnType<typeof useColors>,
): string {
  switch (tone) {
    case "info":
      return colors.infoText;
    case "warning":
      return colors.warningText;
    case "success":
      return colors.successText;
    case "destructive":
      return colors.destructiveText;
    default:
      return colors.mutedForeground;
  }
}

export function ScreenTravel({
  trips,
  onOpen,
  onApprove,
  onReject,
  onNewTrip,
}: {
  trips: readonly MockTrip[];
  onOpen: (trip: MockTrip) => void;
  onApprove: (tripId: string) => void;
  onReject: (tripId: string) => void;
  onNewTrip: () => void;
}) {
  const colors = useColors();
  const [filter, setFilter] = useState<FilterKey>("all");
  const [query, setQuery] = useState("");
  const scrollY = useSharedValue(0);
  const s = styles();

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  const q = query.trim().toLowerCase();
  const visible = trips.filter(
    (t) =>
      (filter === "all" || t.status === filter) &&
      (q === "" || t.name.toLowerCase().includes(q) || t.place.toLowerCase().includes(q)),
  );

  // The filter row and the header total describe the *same* set, so the header
  // is computed from `visible` rather than from all trips.
  const shownTotal = visible.reduce((sum, t) => sum + t.spentLak, 0);

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <NavBar
        title="ການເດີນທາງ"
        eyebrow={`${visible.length} ລາຍການ · ${kip(shownTotal)}`}
        scrollY={scrollY}
        action={{ icon: "plus", label: "ສ້າງໃໝ່", onPress: onNewTrip }}
      />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={[s.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="search" size={16} color={colors.mutedForeground} />
          <TextInput
            testID="proto-search"
            value={query}
            onChangeText={setQuery}
            placeholder="ຄົ້ນຫາຊື່ແຜນ ຫຼື ປາຍທາງ…"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primaryText}
            style={[s.searchInput, { color: colors.foreground }]}
          />
          {query ? (
            <Pressable accessibilityRole="button" accessibilityLabel="ລຶບ" onPress={() => setQuery("")}>
              <Feather name="x" size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pills}>
          {FILTERS.map((f) => {
            const on = filter === f.key;
            const count =
              f.key === "all" ? trips.length : trips.filter((t) => t.status === f.key).length;
            return (
              <Pressable
                key={f.key}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tapFeedback();
                  setFilter(f.key);
                }}
                style={[
                  s.pill,
                  {
                    backgroundColor: on ? colors.primary : colors.card,
                    borderColor: on ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  variant="caption"
                  numberOfLines={1}
                  style={{ color: on ? colors.primaryForeground : colors.mutedForeground }}
                >
                  {f.label}
                </Text>
                <Text
                  variant="micro"
                  numeric
                  style={{ color: on ? colors.primaryForeground : colors.mutedForeground }}
                >
                  {count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {visible.length === 0 ? (
          <View style={s.empty}>
            <Feather name="inbox" size={28} color={colors.mutedForeground} />
            <Text variant="callout" tone="muted">
              ບໍ່ພົບລາຍການ
            </Text>
          </View>
        ) : (
          visible.map((trip) => {
            const left = trip.budgetLak - trip.spentLak;
            const over = left < 0;
            const st = STATUS[trip.status];
            const actionable = trip.status === "SUBMITTED";
            return (
              <View
                key={trip.id}
                style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    tapFeedback();
                    onOpen(trip);
                  }}
                  style={s.cardBody}
                >
                  {/* Title line: the trip, and its state as quiet text rather
                      than a coloured pill. The status colour is carried by the
                      dot alone, which is enough at this size. */}
                  <View style={s.cardHead}>
                    <View style={s.flex}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {trip.name}
                      </Text>
                      <Text variant="footnote" tone="muted" numberOfLines={1}>
                        {trip.place} · {trip.dates}
                      </Text>
                    </View>
                    <View style={s.statusChip}>
                      <View style={[s.statusDot, { backgroundColor: statusColor(st.tone, colors) }]} />
                      <Text variant="micro" tone="muted" numberOfLines={1}>
                        {st.label}
                      </Text>
                    </View>
                  </View>

                  {/* One figure carries the card. Three equal columns read as a
                      spreadsheet and made the reader do the comparison; the
                      budget and percentage are context, not peers. */}
                  <View style={s.moneyRow}>
                    <View style={s.moneyMain}>
                      <Text variant="title2" numeric numberOfLines={1}>
                        {kipShort(trip.spentLak)}
                      </Text>
                      <Text variant="micro" tone="muted" numberOfLines={1}>
                        ຈາກ {kipShort(trip.budgetLak)}
                      </Text>
                    </View>
                    <View style={s.moneySide}>
                      <Text
                        variant="subhead"
                        numeric
                        tone={over ? "destructive" : "default"}
                        numberOfLines={1}
                      >
                        {over ? "+" : ""}
                        {kipShort(Math.abs(left))}
                      </Text>
                      <Text variant="micro" tone="muted" numberOfLines={1}>
                        {over ? "ເກີນງົບ" : "ຍັງເຫຼືອ"}
                      </Text>
                    </View>
                  </View>

                  <ProgressBar value={trip.spentLak} total={trip.budgetLak} height={3} />

                  <Text variant="micro" tone="muted" numberOfLines={1}>
                    {trip.people} ຄົນ · {trip.days} ວັນ
                  </Text>

                  {trip.note ? (
                    <View style={[s.note, { backgroundColor: colors.destructiveSoft }]}>
                      <Text variant="micro" tone="destructive" numberOfLines={2}>
                        {trip.note}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>

                {actionable && (
                  <View style={[s.actions, { borderTopColor: colors.separator }]}>
                    <Button
                      label="ສົ່ງກັບໄປແກ້"
                      variant="outline"
                      size="sm"
                      style={s.flex}
                      onPress={() => {
                        warningFeedback();
                        onReject(trip.id);
                      }}
                    />
                    <Button
                      label="ອະນຸມັດ"
                      size="sm"
                      style={s.flex}
                      onPress={() => {
                        successFeedback();
                        onApprove(trip.id);
                      }}
                    />
                  </View>
                )}
              </View>
            );
          })
        )}
      </Animated.ScrollView>
    </View>
  );
}

const styles = () =>
  StyleSheet.create({
    screen: { flex: 1 },
    content: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing["4xl"],
      gap: spacing.md,
    },
    flex: { flex: 1, minWidth: 0 },
    search: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      height: 44,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    searchInput: { flex: 1, minWidth: 0, fontFamily: "NotoSansLao_400Regular", fontSize: 15 },
    pills: { gap: spacing.sm, paddingRight: spacing.lg },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
    },
    card: {
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      overflow: "hidden",
    },
    // Generous, even padding and a single gap value — the previous card mixed
    // four different spacings, which is what made it read as cramped.
    cardBody: { padding: spacing.lg, gap: spacing.md },
    cardHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
    statusChip: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 1 },
    statusDot: { width: 7, height: 7, borderRadius: 4 },
    moneyRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.md },
    moneyMain: { flex: 1, minWidth: 0, gap: 1 },
    moneySide: { alignItems: "flex-end", gap: 1 },
    note: { padding: spacing.sm, borderRadius: radii.sm },
    actions: {
      flexDirection: "row",
      gap: spacing.sm,
      padding: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    empty: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing["4xl"] },
  });
