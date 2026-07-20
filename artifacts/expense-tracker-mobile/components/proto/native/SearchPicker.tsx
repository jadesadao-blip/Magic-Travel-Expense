import { Feather } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Sheet } from "@/components/proto/native/Sheet";
import { Text } from "@/components/ui";
import { HIT_SLOP, MIN_TOUCH_TARGET, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";

/**
 * Searchable single-select sheet.
 *
 * Replaces the chip rows the form used for projects and destinations. Chips are
 * fine for four options and unusable for forty: they wrap into a wall, there is
 * no way to find a known item, and the selected one scrolls out of view. This
 * scales to any list length and costs one extra tap.
 */

export interface PickerOption {
  /** Stable identity. */
  value: string;
  label: string;
  /** Second line — a code, a currency, a department. */
  detail?: string;
  /** Leading glyph, e.g. a flag emoji or a country code. */
  prefix?: string;
  /** Extra text matched by the search box but not displayed. */
  keywords?: string;
}

export function SearchPickerSheet({
  visible,
  title,
  placeholder,
  options,
  value,
  onCancel,
  onSelect,
  /** Shown above the list when nothing is typed. */
  recentLabel,
}: {
  visible: boolean;
  title: string;
  placeholder: string;
  options: readonly PickerOption[];
  value: string | null;
  onCancel: () => void;
  onSelect: (option: PickerOption) => void;
  recentLabel?: string;
}) {
  const colors = useColors();
  const [query, setQuery] = useState("");
  const s = styles();

  React.useEffect(() => {
    if (visible) setQuery("");
  }, [visible]);

  const q = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      q === ""
        ? options
        : options.filter((o) =>
            [o.label, o.detail, o.keywords, o.value]
              .filter(Boolean)
              .some((f) => f!.toLowerCase().includes(q)),
          ),
    [options, q],
  );

  return (
    <Sheet visible={visible} onDismiss={onCancel} height={0.86}>
      <View style={s.sheet}>
        <View style={[s.header, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onCancel} hitSlop={HIT_SLOP} accessibilityRole="button">
            <Text variant="callout" tone="primary">
              ຍົກເລີກ
            </Text>
          </Pressable>
          <View style={s.headerCenter}>
            <Text variant="subhead" numberOfLines={1}>
              {title}
            </Text>
            <Text variant="micro" tone="muted">
              {results.length} ລາຍການ
            </Text>
          </View>
          <View style={s.headerSide} />
        </View>

        <View style={s.searchWrap}>
          <View style={[s.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="search" size={16} color={colors.mutedForeground} />
            <TextInput
              testID="proto-picker-search"
              value={query}
              onChangeText={setQuery}
              placeholder={placeholder}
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
          {recentLabel && q === "" ? (
            <Text variant="micro" tone="muted" style={s.groupLabel}>
              {recentLabel.toUpperCase()}
            </Text>
          ) : null}

          {results.length === 0 ? (
            <View style={s.empty}>
              <Feather name="search" size={24} color={colors.mutedForeground} />
              <Text variant="callout" tone="muted">
                ບໍ່ພົບ “{query}”
              </Text>
            </View>
          ) : (
            results.map((o) => {
              const on = o.value === value;
              return (
                <Pressable
                  key={o.value}
                  testID={`proto-option-${o.value}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    tapFeedback();
                    onSelect(o);
                  }}
                  style={({ pressed }) => [
                    s.row,
                    {
                      backgroundColor: on
                        ? colors.primarySoft
                        : pressed
                          ? colors.accent
                          : colors.card,
                      borderColor: on ? colors.primaryBorder : colors.border,
                    },
                  ]}
                >
                  {o.prefix ? (
                    <View style={[s.prefix, { backgroundColor: colors.secondary }]}>
                      <Text variant="micro" tone="muted">
                        {o.prefix}
                      </Text>
                    </View>
                  ) : null}
                  <View style={s.rowText}>
                    <Text variant="callout" numberOfLines={1}>
                      {o.label}
                    </Text>
                    {o.detail ? (
                      <Text variant="micro" tone="muted" numberOfLines={1}>
                        {o.detail}
                      </Text>
                    ) : null}
                  </View>
                  {on ? <Feather name="check" size={18} color={colors.primaryText} /> : null}
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

/** Row that opens a `SearchPickerSheet`, showing the current selection. */
export function PickerField({
  label,
  value,
  detail,
  icon,
  onPress,
  testID,
}: {
  label: string;
  value: string;
  detail?: string;
  icon: React.ComponentProps<typeof Feather>["name"];
  onPress: () => void;
  testID?: string;
}) {
  const colors = useColors();
  const s = styles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      style={({ pressed }) => [
        s.field,
        { backgroundColor: colors.card, borderColor: colors.border },
        pressed && { backgroundColor: colors.accent },
      ]}
    >
      <Feather name={icon} size={17} color={colors.primaryText} />
      <View style={s.rowText}>
        <Text variant="callout" numberOfLines={1}>
          {value}
        </Text>
        {detail ? (
          <Text variant="micro" tone="muted" numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Feather name="chevron-right" size={17} color={colors.mutedForeground} />
    </Pressable>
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
    groupLabel: { letterSpacing: 0.6, paddingBottom: spacing.xs },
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
    prefix: {
      minWidth: 30,
      paddingHorizontal: spacing.xs,
      paddingVertical: 3,
      borderRadius: radii.xs,
      alignItems: "center",
    },
    field: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    empty: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing["4xl"] },
  });
