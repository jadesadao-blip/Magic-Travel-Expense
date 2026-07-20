import { Feather } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Sheet } from "@/components/proto/native/Sheet";
import type { Participant } from "@/components/proto/budgetEngine";
import { Badge, Button, SegmentedControl, Text } from "@/components/ui";
import { HIT_SLOP, MIN_TOUCH_TARGET, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback, successFeedback } from "@/utils/haptics";

/**
 * Traveller picker: searchable staff directory plus external guests.
 *
 * The form previously listed every employee as a stack of checkboxes, which
 * works for six people and not for six hundred, and offered no way to include
 * someone outside the company at all — despite guests being costed by the
 * budget engine.
 *
 * A guest is stored as a `Participant` with `isGuest` and an equivalent
 * employee level, so per-diem and room assignment treat them like anyone else.
 */
export function ParticipantSheet({
  visible,
  staff,
  selected,
  guests,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  staff: readonly Participant[];
  /** Selected staff ids. */
  selected: readonly string[];
  /** Guests already added. */
  guests: readonly Participant[];
  onCancel: () => void;
  onConfirm: (next: { staffIds: string[]; guests: Participant[] }) => void;
}) {
  const colors = useColors();
  const [tab, setTab] = useState<"staff" | "guest">("staff");
  const [query, setQuery] = useState("");
  const [pickedIds, setPickedIds] = useState<string[]>([...selected]);
  const [draftGuests, setDraftGuests] = useState<Participant[]>([...guests]);
  const [guestName, setGuestName] = useState("");
  const [guestLevel, setGuestLevel] = useState(3);
  const s = styles();

  React.useEffect(() => {
    if (visible) {
      setPickedIds([...selected]);
      setDraftGuests([...guests]);
      setQuery("");
      setTab("staff");
      setGuestName("");
    }
  }, [visible, selected, guests]);

  const q = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      q === ""
        ? staff
        : staff.filter((p) =>
            [p.name, `l${p.level}`, `ລະດັບ ${p.level}`].some((f) =>
              f.toLowerCase().includes(q),
            ),
          ),
    [staff, q],
  );

  const total = pickedIds.length + draftGuests.length;

  const toggle = (id: string) => {
    tapFeedback();
    setPickedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const addGuest = () => {
    const name = guestName.trim();
    if (!name) return;
    successFeedback();
    setDraftGuests((g) => [
      ...g,
      { id: `g${Date.now()}`, name, level: guestLevel, gender: "UNSPECIFIED", isGuest: true },
    ]);
    setGuestName("");
  };

  return (
    <Sheet visible={visible} onDismiss={onCancel} height={0.88}>
      <View style={s.sheet}>
        <View style={[s.header, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onCancel} hitSlop={HIT_SLOP} accessibilityRole="button">
            <Text variant="callout" tone="primary">
              ຍົກເລີກ
            </Text>
          </Pressable>
          <View style={s.headerCenter}>
            <Text variant="subhead">ຜູ້ຮ່ວມເດີນທາງ</Text>
            <Text variant="micro" tone="muted">
              ເລືອກແລ້ວ {total} ຄົນ
            </Text>
          </View>
          <View style={s.headerSide} />
        </View>

        <View style={s.tabs}>
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: "staff", label: "ພະນັກງານ", testID: "proto-tab-staff" },
              { value: "guest", label: "ແຂກພາຍນອກ", testID: "proto-tab-guest" },
            ]}
          />
        </View>

        {tab === "staff" ? (
          <>
            <View style={s.searchWrap}>
              <View style={[s.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="search" size={16} color={colors.mutedForeground} />
                <TextInput
                  testID="proto-staff-search"
                  value={query}
                  onChangeText={setQuery}
                  placeholder="ຄົ້ນຫາຊື່ ຫຼື ລະດັບ…"
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primaryText}
                  autoCorrect={false}
                  style={[s.searchInput, { color: colors.foreground }]}
                />
                {query ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="ລຶບຄຳຄົ້ນຫາ"
                    hitSlop={HIT_SLOP}
                    onPress={() => setQuery("")}
                  >
                    <Feather name="x" size={16} color={colors.mutedForeground} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            <ScrollView
              contentContainerStyle={s.list}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {results.length === 0 ? (
                <View style={s.empty}>
                  <Text variant="callout" tone="muted">
                    ບໍ່ພົບ “{query}”
                  </Text>
                </View>
              ) : (
                results.map((p) => {
                  const on = pickedIds.includes(p.id);
                  return (
                    <Pressable
                      key={p.id}
                      testID={`proto-staff-${p.id}`}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      onPress={() => toggle(p.id)}
                      style={[
                        s.row,
                        {
                          backgroundColor: on ? colors.primarySoft : colors.card,
                          borderColor: on ? colors.primaryBorder : colors.border,
                        },
                      ]}
                    >
                      <Feather
                        name={on ? "check-square" : "square"}
                        size={18}
                        color={on ? colors.primaryText : colors.mutedForeground}
                      />
                      <View style={s.rowText}>
                        <Text variant="callout" numberOfLines={1}>
                          {p.name}
                        </Text>
                        <Text variant="micro" tone="muted">
                          ລະດັບ {p.level}
                          {p.level >= 8 ? " · ປະທານ" : p.level >= 7 ? " · ຫ້ອງດ່ຽວ" : ""}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </>
        ) : (
          <ScrollView
            contentContainerStyle={s.list}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Text variant="micro" tone="muted">
              ແຂກພາຍນອກຄິດເບ້ຍລ້ຽງ ແລະ ຫ້ອງພັກຕາມລະດັບທຽບເທົ່າທີ່ເລືອກ
            </Text>

            <TextInput
              testID="proto-guest-name"
              value={guestName}
              onChangeText={setGuestName}
              placeholder="ຊື່ແຂກ"
              placeholderTextColor={colors.mutedForeground}
              selectionColor={colors.primaryText}
              style={[
                s.input,
                { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
              ]}
            />

            <Text variant="caption" tone="muted">
              ລະດັບທຽບເທົ່າ
            </Text>
            <View style={s.levels}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((lv) => (
                <Pressable
                  key={lv}
                  accessibilityRole="button"
                  accessibilityState={{ selected: guestLevel === lv }}
                  onPress={() => {
                    tapFeedback();
                    setGuestLevel(lv);
                  }}
                  style={[
                    s.level,
                    {
                      backgroundColor: guestLevel === lv ? colors.primary : colors.card,
                      borderColor: guestLevel === lv ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    variant="callout"
                    numeric
                    style={{
                      color:
                        guestLevel === lv ? colors.primaryForeground : colors.mutedForeground,
                    }}
                  >
                    {lv}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Button
              label="ເພີ່ມແຂກ"
              variant="outline"
              fullWidth
              disabled={guestName.trim() === ""}
              testID="proto-add-guest"
              onPress={addGuest}
            />

            {draftGuests.length > 0 && (
              <>
                <Text variant="caption" tone="muted" style={s.groupLabel}>
                  ແຂກທີ່ເພີ່ມແລ້ວ
                </Text>
                {draftGuests.map((g) => (
                  <View
                    key={g.id}
                    style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <Feather name="user-plus" size={17} color={colors.mutedForeground} />
                    <View style={s.rowText}>
                      <Text variant="callout" numberOfLines={1}>
                        {g.name}
                      </Text>
                      <Text variant="micro" tone="muted">
                        ລະດັບທຽບເທົ່າ {g.level}
                      </Text>
                    </View>
                    <Badge label="ແຂກ" tone="info" />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`ລຶບ ${g.name}`}
                      hitSlop={HIT_SLOP}
                      onPress={() => setDraftGuests((list) => list.filter((x) => x.id !== g.id))}
                    >
                      <Feather name="x" size={17} color={colors.mutedForeground} />
                    </Pressable>
                  </View>
                ))}
              </>
            )}
          </ScrollView>
        )}

        <View style={[s.footer, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
          <Button
            label={total > 0 ? `ຢືນຢັນ · ${total} ຄົນ` : "ເລືອກຢ່າງໜ້ອຍ 1 ຄົນ"}
            size="lg"
            fullWidth
            disabled={total === 0}
            testID="proto-confirm-people"
            onPress={() => onConfirm({ staffIds: pickedIds, guests: draftGuests })}
          />
        </View>
      </View>
    </Sheet>
  );
}

const styles = () =>
  StyleSheet.create({
    sheet: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    headerCenter: { flex: 1, alignItems: "center" },
    headerSide: { width: 56 },
    tabs: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    searchWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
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
    list: { padding: spacing.lg, gap: spacing.sm },
    groupLabel: { paddingTop: spacing.md },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      minHeight: MIN_TOUCH_TARGET,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    rowText: { flex: 1, minWidth: 0, gap: 1 },
    input: {
      height: 46,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.md,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 16,
    },
    levels: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    level: {
      width: 44,
      height: 44,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: "center",
      justifyContent: "center",
    },
    empty: { alignItems: "center", paddingVertical: spacing["4xl"] },
    footer: {
      padding: spacing.lg,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
  });
