import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";

import { InsetGroup, InsetRow } from "@/components/proto/native/InsetList";
import { NavBar } from "@/components/proto/native/NavBar";
import { SegmentedControl, Text } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { useTheme, type ThemeMode } from "@/theme/ThemeProvider";

const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: "system", label: "ຕາມລະບົບ" },
  { value: "light", label: "ສະຫວ່າງ" },
  { value: "dark", label: "ມືດ" },
];

/**
 * Settings, as a native grouped table view.
 *
 * The theme switcher lives here rather than floating above the app. In the
 * previous prototype it sat in a permanent bar at the top of every screen,
 * which is both un-native and misleading — a reviewer reasonably read it as
 * part of the product.
 */
export function ScreenSettings({ onOpenWords }: { onOpenWords: () => void }) {
  const colors = useColors();
  const { mode, setMode } = useTheme();
  const scrollY = useSharedValue(0);
  const s = styles(colors);

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  return (
    <View style={s.screen}>
      {/* This screen already carries the full three-way control below, so a
          second toggle in the bar would be redundant. */}
      <NavBar title="ຕັ້ງຄ່າ" scrollY={scrollY} themeToggle={false} />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={[s.profile, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[s.avatar, { backgroundColor: colors.primary }]}>
            <Text variant="title2" style={{ color: colors.primaryForeground }}>
              ສ
            </Text>
          </View>
          <View style={s.flex}>
            <Text variant="bodyStrong">ສົມສະໜຸກ ວົງໄຊ</Text>
            <Text variant="footnote" tone="muted">
              ພະນັກງານ · ຝ່າຍຂາຍ
            </Text>
          </View>
        </View>

        <InsetGroup header="ການສະແດງຜົນ" footer="ເລືອກ “ຕາມລະບົບ” ເພື່ອປ່ຽນຕາມເຄື່ອງອັດຕະໂນມັດ">
          <View style={s.themeRow}>
            <Text variant="callout" style={s.themeLabel}>
              ຮູບແບບສີ
            </Text>
            <SegmentedControl value={mode} onChange={setMode} options={THEME_OPTIONS} />
          </View>
          <InsetRow title="ພາສາ" icon="globe" detail="ລາວ" onPress={() => {}} />
        </InsetGroup>

        <InsetGroup header="ບັນຊີ">
          <InsetRow title="ຂໍ້ມູນສ່ວນຕົວ" icon="user" onPress={() => {}} />
          <InsetRow title="ການແຈ້ງເຕືອນ" icon="bell" detail="ເປີດ" onPress={() => {}} />
          <InsetRow title="ຄວາມປອດໄພ" icon="lock" onPress={() => {}} />
        </InsetGroup>

        <InsetGroup header="ກ່ຽວກັບຕົວຢ່າງນີ້">
          <InsetRow
            title="ຄຳສັບທີ່ສະເໜີປ່ຽນ"
            subtitle="ຄຳທີ່ອ່ານແລ້ວບໍ່ເຂົ້າໃຈ"
            icon="book-open"
            onPress={onOpenWords}
            testID="proto-open-words"
          />
          <InsetRow title="ຮຸ່ນ" detail="ຕົວຢ່າງ 0.2" chevron={false} />
        </InsetGroup>

        <Text variant="micro" tone="muted" style={s.note}>
          ນີ້ແມ່ນຕົວຢ່າງລະບົບ ໃຊ້ຂໍ້ມູນຈຳລອງ · ບໍ່ໄດ້ເຊື່ອມຕໍ່ຖານຂໍ້ມູນຈິງ
        </Text>
      </Animated.ScrollView>
    </View>
  );
}

const styles = (colors: ReturnType<typeof useColors>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing["4xl"],
      gap: spacing.xl,
    },
    flex: { flex: 1, minWidth: 0 },
    profile: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
    },
    avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
    themeRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm },
    themeLabel: { marginBottom: 2 },
    note: { textAlign: "center" },
  });
