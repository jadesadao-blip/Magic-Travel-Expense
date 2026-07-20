import { Feather } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Sheet } from "@/components/proto/native/Sheet";
import { Button, Text } from "@/components/ui";
import { HIT_SLOP, radii, spacing } from "@/constants/theme";
import { useColors } from "@/hooks/useColors";
import { tapFeedback } from "@/utils/haptics";
import {
  LAO_MONTHS_FULL,
  LAO_WEEKDAYS,
  buildMonthGrid,
  daysBetween,
  formatLao,
  isBetween,
  isRangeEnd,
  nightsInRange,
  parseIso,
  selectInRange,
  todayIso,
  type DateRange,
  type IsoDate,
} from "@/utils/calendar";

/**
 * Month-grid date picker, in Lao.
 *
 * Hand-built rather than pulled from a package: the community pickers ship
 * their own theming and English month names, and the app needs Lao labels that
 * follow the light/dark palette. The grid and range logic live in
 * `utils/calendar.ts` and are unit-tested; this file only draws them.
 *
 * Two modes — a single date for an expense, or a start/end range for a trip.
 */

/** Range picker used by the trip form. */
export function DateRangeSheet({
  visible,
  value,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  value: DateRange;
  onCancel: () => void;
  onConfirm: (range: DateRange) => void;
}) {
  const colors = useColors();
  const [draft, setDraft] = useState<DateRange>(value);
  const [cursor, setCursor] = useState(() => parseIso(value.start ?? todayIso()));
  const s = styles();

  // Re-seed each time the sheet opens so a cancelled edit does not leak into
  // the next one.
  React.useEffect(() => {
    if (visible) {
      setDraft(value);
      setCursor(parseIso(value.start ?? todayIso()));
    }
  }, [visible, value]);

  const complete = Boolean(draft.start && draft.end);
  const dayCount = complete ? daysBetween(draft.start!, draft.end!) : 0;

  return (
    <Sheet visible={visible} onDismiss={onCancel} height={0.82}>
      <View style={s.sheet}>
        <View style={[s.header, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onCancel} hitSlop={HIT_SLOP} accessibilityRole="button">
            <Text variant="callout" tone="primary">
              ຍົກເລີກ
            </Text>
          </Pressable>
          <View style={s.headerCenter}>
            <Text variant="subhead">ເລືອກວັນທີ</Text>
            <Text variant="micro" tone="muted">
              {draft.start && !draft.end
                ? "ເລືອກວັນສິ້ນສຸດ"
                : complete
                  ? `${dayCount} ວັນ · ພັກ ${nightsInRange(draft)} ຄືນ`
                  : "ເລືອກວັນເລີ່ມ"}
            </Text>
          </View>
          <View style={s.headerSide} />
        </View>

        <MonthGrid
          cursor={cursor}
          onCursor={setCursor}
          isSelected={(iso) => Boolean(isRangeEnd(iso, draft))}
          isInRange={(iso) => isBetween(iso, draft)}
          onPick={(iso) => setDraft((d) => selectInRange(d, iso))}
        />

        <View style={[s.footer, { borderTopColor: colors.border }]}>
          {complete && (
            <View style={s.summary}>
              <Text variant="footnote" tone="muted">
                {formatLao(draft.start!, { withYear: false })} – {formatLao(draft.end!)}
              </Text>
            </View>
          )}
          <Button
            label={complete ? `ຢືນຢັນ · ${dayCount} ວັນ` : "ເລືອກວັນສິ້ນສຸດກ່ອນ"}
            size="lg"
            fullWidth
            disabled={!complete}
            testID="proto-confirm-dates"
            onPress={() => onConfirm(draft)}
          />
        </View>
      </View>
    </Sheet>
  );
}

/** Single-date picker used by the expense form. */
export function DateSheet({
  visible,
  value,
  onCancel,
  onConfirm,
  hint,
}: {
  visible: boolean;
  value: IsoDate;
  onCancel: () => void;
  onConfirm: (iso: IsoDate) => void;
  hint?: string;
}) {
  const colors = useColors();
  const [draft, setDraft] = useState<IsoDate>(value);
  const [cursor, setCursor] = useState(() => parseIso(value));
  const s = styles();

  React.useEffect(() => {
    if (visible) {
      setDraft(value);
      setCursor(parseIso(value));
    }
  }, [visible, value]);

  return (
    <Sheet visible={visible} onDismiss={onCancel} height={0.78}>
      <View style={s.sheet}>
        <View style={[s.header, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onCancel} hitSlop={HIT_SLOP} accessibilityRole="button">
            <Text variant="callout" tone="primary">
              ຍົກເລີກ
            </Text>
          </Pressable>
          <View style={s.headerCenter}>
            <Text variant="subhead">ເລືອກວັນທີ</Text>
            <Text variant="micro" tone="muted" numberOfLines={1}>
              {hint ?? formatLao(draft)}
            </Text>
          </View>
          <View style={s.headerSide} />
        </View>

        <MonthGrid
          cursor={cursor}
          onCursor={setCursor}
          isSelected={(iso) => iso === draft}
          isInRange={() => false}
          onPick={setDraft}
        />

        <View style={[s.footer, { borderTopColor: colors.border }]}>
          <Button
            label={`ຢືນຢັນ · ${formatLao(draft)}`}
            size="lg"
            fullWidth
            testID="proto-confirm-date"
            onPress={() => onConfirm(draft)}
          />
        </View>
      </View>
    </Sheet>
  );
}

function MonthGrid({
  cursor,
  onCursor,
  isSelected,
  isInRange,
  onPick,
}: {
  cursor: Date;
  onCursor: (d: Date) => void;
  isSelected: (iso: IsoDate) => boolean;
  isInRange: (iso: IsoDate) => boolean;
  onPick: (iso: IsoDate) => void;
}) {
  const colors = useColors();
  const s = styles();
  const cells = buildMonthGrid(cursor.getFullYear(), cursor.getMonth());
  const today = todayIso();

  const shift = (months: number) => {
    tapFeedback();
    onCursor(new Date(cursor.getFullYear(), cursor.getMonth() + months, 1));
  };

  return (
    <View style={s.calendar}>
      <View style={s.monthBar}>
        <Pressable
          onPress={() => shift(-1)}
          hitSlop={HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="ເດືອນກ່ອນ"
          style={[s.monthBtn, { backgroundColor: colors.secondary }]}
        >
          <Feather name="chevron-left" size={18} color={colors.foreground} />
        </Pressable>
        <Text variant="bodyStrong">
          {LAO_MONTHS_FULL[cursor.getMonth()]} {cursor.getFullYear()}
        </Text>
        <Pressable
          onPress={() => shift(1)}
          hitSlop={HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="ເດືອນຖັດໄປ"
          style={[s.monthBtn, { backgroundColor: colors.secondary }]}
        >
          <Feather name="chevron-right" size={18} color={colors.foreground} />
        </Pressable>
      </View>

      <View style={s.weekdays}>
        {LAO_WEEKDAYS.map((w, i) => (
          <View key={`${w}-${i}`} style={s.cell}>
            <Text variant="micro" tone="muted">
              {w}
            </Text>
          </View>
        ))}
      </View>

      <View style={s.grid}>
        {cells.map((cell) => {
          const selected = isSelected(cell.iso);
          const inRange = isInRange(cell.iso);
          const isToday = cell.iso === today;
          return (
            <Pressable
              key={cell.iso}
              testID={`proto-day-${cell.iso}`}
              accessibilityRole="button"
              accessibilityLabel={formatLao(cell.iso)}
              accessibilityState={{ selected }}
              onPress={() => {
                tapFeedback();
                onPick(cell.iso);
              }}
              style={[s.cell, inRange && { backgroundColor: colors.primarySoft }]}
            >
              <View
                style={[
                  s.dayDot,
                  selected && { backgroundColor: colors.primary },
                  !selected && isToday && { borderWidth: 1, borderColor: colors.primaryBorder },
                ]}
              >
                <Text
                  variant="footnote"
                  numeric
                  style={{
                    color: selected
                      ? colors.primaryForeground
                      : cell.inMonth
                        ? colors.foreground
                        : colors.mutedForeground,
                    // Padding days stay visible but recede, so the month's
                    // shape is legible without them competing for taps.
                    opacity: cell.inMonth ? 1 : 0.35,
                  }}
                >
                  {cell.day}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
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
    calendar: { flex: 1, paddingHorizontal: spacing.md, paddingTop: spacing.md },
    monthBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: spacing.sm,
      paddingBottom: spacing.md,
    },
    monthBtn: {
      width: 36,
      height: 36,
      borderRadius: radii.pill,
      alignItems: "center",
      justifyContent: "center",
    },
    weekdays: { flexDirection: "row", paddingBottom: spacing.xs },
    grid: { flexDirection: "row", flexWrap: "wrap" },
    // Seven columns; the fraction keeps rows aligned without measuring.
    cell: {
      width: `${100 / 7}%`,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    dayDot: {
      width: 36,
      height: 36,
      borderRadius: radii.pill,
      alignItems: "center",
      justifyContent: "center",
    },
    footer: {
      padding: spacing.lg,
      gap: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    summary: { alignItems: "center" },
  });
