import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";

import { NavBar } from "@/components/proto/native/NavBar";
import { InsetGroup, InsetRow } from "@/components/proto/native/InsetList";
import { SegmentedControl, Text } from "@/components/ui";
import { radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";

/**
 * Policy reference — the rates and rules that govern a claim.
 *
 * These live in the admin console on the web today, which means the person who
 * actually needs them (someone deciding whether a hotel is claimable, at 9pm,
 * in another country) cannot see them. Read-only here on purpose: this is the
 * rulebook, and editing belongs with whoever owns the policy.
 *
 * Figures mirror the shape of `employee_levels` and `overseas_allowances`.
 */

type Tab = "domestic" | "overseas" | "rules";

const DOMESTIC = [
  { level: "ລະດັບ 1–2", perDiem: 120_000, hotel: 250_000, room: "ຫ້ອງລວມ" },
  { level: "ລະດັບ 3–4", perDiem: 150_000, hotel: 350_000, room: "ຫ້ອງລວມ" },
  { level: "ລະດັບ 5–6", perDiem: 200_000, hotel: 500_000, room: "ຫ້ອງດ່ຽວ" },
  { level: "ລະດັບ 7", perDiem: 250_000, hotel: 700_000, room: "ຫ້ອງດ່ຽວ" },
  { level: "ປະທານ (8)", perDiem: 300_000, hotel: 1_000_000, room: "ຫ້ອງດ່ຽວ" },
];

const OVERSEAS = [
  { country: "ໄທ", meal: 35, hotel: 60, transport: 15 },
  { country: "ຫວຽດນາມ", meal: 35, hotel: 65, transport: 15 },
  { country: "ຈີນ", meal: 45, hotel: 90, transport: 20 },
  { country: "ສິງກະໂປ", meal: 60, hotel: 130, transport: 25 },
  { country: "ຍີ່ປຸ່ນ", meal: 70, hotel: 150, transport: 30 },
];

const RULES: readonly { icon: React.ComponentProps<typeof Feather>["name"]; title: string; body: string }[] = [
  {
    icon: "dollar-sign",
    title: "ສະກຸນເງິນຫຼັກ",
    body: "ທຸກລາຍການຄິດເປັນກີບ (LAK). ອັດຕາແລກປ່ຽນຖືກບັນທຶກໄວ້ຕອນສ້າງແຜນ ແລະ ບໍ່ປ່ຽນຕາມພາຍຫຼັງ.",
  },
  {
    icon: "file-text",
    title: "ໃບບິນ",
    body: "ລາຍຈ່າຍເກີນ 200,000 ₭ ຕ້ອງມີໃບບິນແນບ. ຕໍ່າກວ່ານັ້ນໃຊ້ໃບບັນທຶກແທນໄດ້.",
  },
  {
    icon: "percent",
    title: "ປະທານ",
    body: "ຜູ້ບໍລິຫານລະດັບປະທານ ຄິດເບ້ຍລ້ຽງ 70% ຂອງອັດຕາປົກກະຕິ ເມື່ອມີການລ້ຽງຮັບຮອງແລ້ວ.",
  },
  {
    icon: "clock",
    title: "ກຳນົດສົ່ງ",
    body: "ສົ່ງຂໍອະນຸມັດພາຍໃນ 7 ວັນ ຫຼັງກັບຈາກການເດີນທາງ.",
  },
  {
    icon: "alert-triangle",
    title: "ເກີນງົບ",
    body: "ລາຍຈ່າຍທີ່ເກີນງົບໝວດໃດໜຶ່ງ ຕ້ອງມີຄຳອະທິບາຍ ຈຶ່ງຈະຜ່ານການອະນຸມັດ.",
  },
];

export function ScreenPolicy() {
  const colors = useColors();
  const [tab, setTab] = useState<Tab>("domestic");
  const scrollY = useSharedValue(0);
  const s = styles();

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  const money = (n: number) => `${n.toLocaleString("en-US")} ₭`;

  return (
    <View style={[s.screen, { backgroundColor: colors.background }]}>
      <NavBar title="ລະບຽບ ແລະ ອັດຕາ" eyebrow="ອ້າງອີງ" scrollY={scrollY} />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: "domestic", label: "ພາຍໃນ" },
            { value: "overseas", label: "ຕ່າງປະເທດ" },
            { value: "rules", label: "ເງື່ອນໄຂ" },
          ]}
        />

        {tab === "domestic" && (
          <View style={[s.table, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[s.rowHead, { borderBottomColor: colors.border }]}>
              <Text variant="micro" tone="muted" style={s.colWide}>
                ລະດັບ
              </Text>
              <Text variant="micro" tone="muted" style={s.col}>
                ເບ້ຍລ້ຽງ/ວັນ
              </Text>
              <Text variant="micro" tone="muted" style={s.col}>
                ທີ່ພັກ/ຄືນ
              </Text>
            </View>
            {DOMESTIC.map((r, i) => (
              <View
                key={r.level}
                style={[
                  s.row,
                  i < DOMESTIC.length - 1 && { borderBottomColor: colors.separator, borderBottomWidth: StyleSheet.hairlineWidth },
                ]}
              >
                <View style={s.colWide}>
                  <Text variant="footnote" numberOfLines={1}>
                    {r.level}
                  </Text>
                  <Text variant="micro" tone="muted" numberOfLines={1}>
                    {r.room}
                  </Text>
                </View>
                <Text variant="footnote" numeric style={s.col}>
                  {money(r.perDiem)}
                </Text>
                <Text variant="footnote" numeric style={s.col}>
                  {money(r.hotel)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {tab === "overseas" && (
          <>
            <View style={[s.table, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[s.rowHead, { borderBottomColor: colors.border }]}>
                <Text variant="micro" tone="muted" style={s.colWide}>
                  ປະເທດ
                </Text>
                <Text variant="micro" tone="muted" style={s.colNarrow}>
                  ອາຫານ
                </Text>
                <Text variant="micro" tone="muted" style={s.colNarrow}>
                  ທີ່ພັກ
                </Text>
                <Text variant="micro" tone="muted" style={s.colNarrow}>
                  ເດີນທາງ
                </Text>
              </View>
              {OVERSEAS.map((r, i) => (
                <View
                  key={r.country}
                  style={[
                    s.row,
                    i < OVERSEAS.length - 1 && { borderBottomColor: colors.separator, borderBottomWidth: StyleSheet.hairlineWidth },
                  ]}
                >
                  <Text variant="footnote" numberOfLines={1} style={s.colWide}>
                    {r.country}
                  </Text>
                  <Text variant="footnote" numeric style={s.colNarrow}>
                    ${r.meal}
                  </Text>
                  <Text variant="footnote" numeric style={s.colNarrow}>
                    ${r.hotel}
                  </Text>
                  <Text variant="footnote" numeric style={s.colNarrow}>
                    ${r.transport}
                  </Text>
                </View>
              ))}
            </View>
            <Text variant="micro" tone="muted" style={s.note}>
              ອັດຕາຕ່າງປະເທດເປັນ USD ຕໍ່ຄົນຕໍ່ວັນ ແລະ ຄິດເປັນກີບຕາມອັດຕາທີ່ບັນທຶກໄວ້ໃນແຜນ
            </Text>
          </>
        )}

        {tab === "rules" && (
          <InsetGroup footer="ອ້າງອີງຈາກລະບຽບບໍລິສັດ ສະບັບ 2026">
            {RULES.map((r) => (
              <InsetRow key={r.title} title={r.title} subtitle={r.body} icon={r.icon} chevron={false} />
            ))}
          </InsetGroup>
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
    table: {
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      overflow: "hidden",
    },
    rowHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    colWide: { flex: 1.4, minWidth: 0 },
    col: { flex: 1, minWidth: 0, textAlign: "right" },
    colNarrow: { flex: 0.7, minWidth: 0, textAlign: "right" },
    note: { paddingHorizontal: spacing.xs },
  });
