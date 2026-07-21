import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";

import { NavBar } from "@/components/proto/native/NavBar";
import { InsetGroup, InsetRow } from "@/components/proto/native/InsetList";
import {
  DOMESTIC_RATES,
  OVERSEAS_HOTEL_GUIDE,
  OVERSEAS_MEAL,
} from "@/components/proto/budgetEngine";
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

const LEVEL_TITLES: Record<number, string> = {
  1: "ຜູ້ຊ່ວຍ / ຄົນຂັບລົດ",
  2: "ພະນັກງານຊັ້ນຕົ້ນ",
  3: "ພະນັກງານອາວຸໂສ",
  4: "ຜູ້ຈັດການ",
  5: "ຫົວໜ້າພະແນກ",
  6: "ຜູ້ອຳນວຍການ",
  7: "ຮອງປະທານ",
  8: "ປະທານ",
};

// Derived from the engine so the reference table can never disagree with what
// the create-trip form actually computes.
const DOMESTIC = Object.entries(DOMESTIC_RATES).map(([lvl, r]) => {
  const level = Number(lvl);
  return {
    level: `L${level} · ${LEVEL_TITLES[level]}`,
    perDiem: r.perDiem,
    hotel: r.hotel,
    room: level >= 7 ? "ຫ້ອງດ່ຽວ" : "ຫ້ອງລວມ",
  };
});

// Meal now depends on level tier, so each row shows the L1→L8 range; the hotel
// column is the reference figure, with the actual price entered per trip.
const OVERSEAS = Object.keys(OVERSEAS_MEAL).map((country) => {
  const tiers = OVERSEAS_MEAL[country];
  return {
    country,
    mealLow: tiers[0],
    mealHigh: tiers[tiers.length - 1],
    hotel: OVERSEAS_HOTEL_GUIDE[country],
  };
});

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
    title: "ກົດ 70% (ເມື່ອປະທານຮ່ວມເດີນທາງ)",
    body: "ພາຍໃນ: ທຸກຄົນທີ່ບໍ່ແມ່ນປະທານ ຄິດ 70%. ຕ່າງປະເທດ: ຜູ້ຍິງທຸກຄົນ (ລວມປະທານຍິງ) ຄິດ 70%.",
  },
  {
    icon: "moon",
    title: "ການນັບວັນ ແລະ ຄືນ",
    body: "ອັດຕາກິນນັບທັງມື້ໄປ ແລະ ມື້ກັບ (ວັນສິ້ນສຸດ − ວັນເລີ່ມ + 1). ຄ່າທີ່ພັກນັບເປັນຄືນ (ວັນ − 1).",
  },
  {
    icon: "home",
    title: "ຫ້ອງພັກ",
    body: "L7–L8 ຫ້ອງດ່ຽວ. L1–L6 ຫ້ອງລວມ 2 ຄົນ/ຫ້ອງ ແຍກຕາມເພດ. ພາຍໃນຄິດຕາມລະດັບສູງສຸດໃນຫ້ອງ; ຕ່າງປະເທດໃສ່ລາຄາ USD ເອງ.",
  },
  {
    icon: "clock",
    title: "ກຳນົດສົ່ງ",
    body: "ສົ່ງຂໍອະນຸມັດພາຍໃນ 7 ວັນ ຫຼັງກັບຈາກການເດີນທາງ. ເມື່ອສົ່ງແລ້ວ/ອະນຸມັດ/ສະສາງ ຈະແກ້ໄຂຄ່າໃຊ້ຈ່າຍບໍ່ໄດ້.",
  },
  {
    icon: "alert-triangle",
    title: "ບໍ່ມີໃບບິນ ແລະ ເກີນງົບ",
    body: "ລາຍການບໍ່ມີໃບບິນຕ້ອງໃສ່ໝາຍເຫດ ແລະ ບໍ່ເກີນວົງເງິນທີ່ກຳນົດ. ໝວດທີ່ເກີນງົບຕ້ອງມີຄຳອະທິບາຍ.",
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
                <Text variant="micro" tone="muted" style={s.col}>
                  ອາຫານ (L1–L8)
                </Text>
                <Text variant="micro" tone="muted" style={s.colNarrow}>
                  ທີ່ພັກ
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
                  <Text variant="footnote" numeric style={s.col}>
                    ${r.mealLow}–${r.mealHigh}
                  </Text>
                  <Text variant="footnote" numeric tone="muted" style={s.colNarrow}>
                    ~${r.hotel}
                  </Text>
                </View>
              ))}
            </View>
            <Text variant="micro" tone="muted" style={s.note}>
              ອາຫານເປັນ USD/ຄົນ/ວັນ ແຍກຕາມລະດັບ (L1 ຫາ L8). ຄ່າທີ່ພັກເປັນຄ່າອ້າງອີງ — ຕອນສ້າງແຜນຕ້ອງໃສ່ລາຄາຫ້ອງຕົວຈິງເປັນ USD. ປະເທດອື່ນໃຊ້ຕາຕະລາງສຳຮອງ.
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
