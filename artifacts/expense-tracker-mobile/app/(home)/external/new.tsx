import {
  useCreateExternalTrip,
  getListExternalTripsQueryKey,
  ApiError,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { showAlert } from "@/utils/alert";
import { todayString } from "@/utils/date";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";
import { DESTINATION_LIST } from "@/constants/destinations";
import {
  getCurrencyOptions,
  getDefaultRate,
  getCurrencySymbol,
} from "@workspace/currency";

interface ActivityRow {
  name: string;
  plannedAmount: string;
  dayNumber?: number | null;
}

function formatThousands(value: string): string {
  const stripped = value.replace(/,/g, "");
  const num = parseFloat(stripped);
  if (!Number.isFinite(num)) return value;
  if (stripped.includes(".")) {
    const [intPart, decPart] = stripped.split(".");
    return `${Number(intPart).toLocaleString("en-US")}.${decPart}`;
  }
  return num.toLocaleString("en-US");
}

function getDayCount(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`).getTime();
  const e = new Date(`${end}T00:00:00`).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

function fmtDateShort(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export default function ExternalTripNew() {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const s = makeStyles(colors);

  const { mutateAsync: createTrip, isPending } = useCreateExternalTrip();

  const [tripName, setTripName] = useState("");
  const [destination, setDestination] = useState("");
  const [pickerVisible, setPickerVisible] = useState(false);
  const [startDate, setStartDate] = useState(todayString());
  const [endDate, setEndDate] = useState(todayString());
  const nameInputs = useRef<Record<number, TextInput | null>>({});
  const [activities, setActivities] = useState<ActivityRow[]>([
    { name: "", plannedAmount: "" },
  ]);
  const [splitByDay, setSplitByDay] = useState(false);
  const [budgetCurrency, setBudgetCurrency] = useState("LAK");
  const [budgetRate, setBudgetRate] = useState("");
  const [totalCash, setTotalCash] = useState("");
  const [currencyNudgeDismissed, setCurrencyNudgeDismissed] = useState(false);

  const flagOpacity = useRef(new Animated.Value(0)).current;

  const selectedDest = DESTINATION_LIST.find((d) => d.label === destination) ?? null;

  // Destination country code drives the currency options (base set + the
  // destination's own currency). Null when no destination selected.
  const selectedCode = selectedDest?.code ?? null;
  const currencyOptions = getCurrencyOptions(selectedCode);
  const currencySymbol = getCurrencySymbol(budgetCurrency);
  const isForeign = budgetCurrency !== "LAK";

  // Apply a foreign currency, seeding the editable rate from the default table.
  function selectBudgetCurrency(next: string) {
    setBudgetCurrency(next);
    if (next === "LAK") {
      setBudgetRate("");
    } else {
      const def = getDefaultRate(next);
      setBudgetRate(def > 0 ? formatThousands(String(def)) : "");
    }
  }

  // When the destination changes such that the previously-picked currency is no
  // longer offered, fall back to LAK so the picker never shows a stale value.
  useEffect(() => {
    if (!currencyOptions.includes(budgetCurrency)) {
      setBudgetCurrency("LAK");
      setBudgetRate("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCode]);

  function selectDestination(label: string) {
    setDestination(label);
    setPickerVisible(false);
    Animated.timing(flagOpacity, {
      toValue: 0.08,
      duration: 500,
      useNativeDriver: true,
    }).start();
  }

  function clearDestination() {
    setDestination("");
    Animated.timing(flagOpacity, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }

  const formatDateInput = (text: string) => {
    const clean = text.replace(/\D/g, "");
    if (clean.length <= 4) return clean;
    if (clean.length <= 6) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  };

  function updateActivity(i: number, patch: Partial<ActivityRow>) {
    setActivities((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
  }

  function addActivity(dayNumber?: number | null) {
    setActivities((prev) => [...prev, { name: "", plannedAmount: "", dayNumber: dayNumber ?? null }]);
  }

  function handleToggleSplitByDay(on: boolean) {
    setSplitByDay(on);
    if (!on) {
      setActivities((prev) => prev.map((a) => ({ ...a, dayNumber: null })));
    } else {
      setActivities((prev) =>
        prev.map((a) => (a.dayNumber == null ? { ...a, dayNumber: 1 } : a)),
      );
    }
  }

  function removeActivity(i: number) {
    setActivities((prev) => prev.filter((_, idx) => idx !== i));
  }

  function focusRow(i: number) {
    requestAnimationFrame(() => nameInputs.current[i]?.focus());
  }

  function applySuggestion(key: string, label: string, dayNumber?: number | null) {
    if (key === "other") {
      setActivities((prev) => {
        focusRow(prev.length);
        return [...prev, { name: "", plannedAmount: "", dayNumber: dayNumber ?? null }];
      });
      return;
    }
    const existingIdx = activities.findIndex(
      (a) => a.name.trim() === label && (dayNumber == null || a.dayNumber === dayNumber),
    );
    if (existingIdx >= 0) {
      focusRow(existingIdx);
      return;
    }
    const emptyIdx = activities.findIndex(
      (a) => a.name.trim() === "" && (dayNumber == null || a.dayNumber === dayNumber),
    );
    if (emptyIdx >= 0) {
      updateActivity(emptyIdx, { name: label });
      focusRow(emptyIdx);
    } else {
      setActivities((prev) => {
        focusRow(prev.length);
        return [...prev, { name: label, plannedAmount: "", dayNumber: dayNumber ?? null }];
      });
    }
  }

  const hasDates =
    !!startDate && !!endDate && endDate >= startDate && startDate.length === 10;
  const dayCount = hasDates ? getDayCount(startDate, endDate) : 0;

  async function handleSubmit() {
    if (!tripName.trim()) {
      showAlert(t.errorTitle, t.errorNameRequired);
      return;
    }
    if (!startDate || !endDate) {
      showAlert(t.errorTitle, t.errorDateRequired);
      return;
    }
    const hasBudgets = activities.some(
      (a) => a.name.trim().length > 0 && a.plannedAmount.trim() !== "",
    );
    const hasCash = totalCash.trim() !== "";
    const rateNum = isForeign ? Number(budgetRate.replace(/,/g, "")) : 1;
    // A foreign rate is required whenever any amount (activity budget OR total
    // cash) would be converted to kip; otherwise the value is silently dropped.
    if (
      isForeign &&
      (hasBudgets || hasCash) &&
      (!Number.isFinite(rateNum) || rateNum <= 0)
    ) {
      showAlert(t.errorTitle, t.errorRate);
      return;
    }
    const cleanActivities = activities
      .filter((a) => a.name.trim().length > 0)
      .map((a) => {
        const raw =
          a.plannedAmount.trim() === ""
            ? null
            : Number(a.plannedAmount.replace(/,/g, ""));
        return {
          name: a.name.trim(),
          plannedAmount: raw === null ? null : raw * rateNum,
          dayNumber: a.dayNumber ?? null,
        };
      });

    const sendRate = isForeign && Number.isFinite(rateNum) && rateNum > 0;

    // Total cash is entered in the selected budget currency; store it in kip so
    // it stays comparable to expenses regardless of the currency it was typed in.
    const cashRaw =
      totalCash.trim() === "" ? null : Number(totalCash.replace(/,/g, ""));
    const totalCashLak =
      cashRaw != null && Number.isFinite(cashRaw) && cashRaw > 0
        ? cashRaw * rateNum
        : null;

    try {
      const res = await createTrip({
        data: {
          tripName: tripName.trim(),
          destination: destination.trim() || null,
          startDate,
          endDate,
          ...(sendRate ? { baseCurrency: budgetCurrency } : {}),
          activities: cleanActivities,
          ...(totalCashLak != null ? { totalCash: totalCashLak } : {}),
          ...(sendRate
            ? { exchangeRates: [{ currency: budgetCurrency, rate: rateNum }] }
            : {}),
        },
      });
      await queryClient.invalidateQueries({
        queryKey: getListExternalTripsQueryKey(),
      });
      router.replace(`/(home)/external/${res.id}` as never);
    } catch (e) {
      const isConflict = e instanceof ApiError && e.status === 409;
      showAlert(t.errorTitle, isConflict ? t.errorConflict : t.errorCreateFailed);
    }
  }

  // Build day-sectioned activity map
  const dayActivitiesByDay = new Map<number, { row: ActivityRow; idx: number }[]>();
  const generalActivities: { row: ActivityRow; idx: number }[] = [];
  activities.forEach((row, idx) => {
    if (splitByDay && row.dayNumber != null) {
      const list = dayActivitiesByDay.get(row.dayNumber) ?? [];
      list.push({ row, idx });
      dayActivitiesByDay.set(row.dayNumber, list);
    } else {
      generalActivities.push({ row, idx });
    }
  });

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[s.scroll, { paddingBottom: bottomPad + 32 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={s.screenTitle}>{t.newTitle}</Text>

        <View style={s.card}>
          {selectedDest && (
            <Animated.View
              style={[s.flagOverlay, { opacity: flagOpacity }]}
              pointerEvents="none"
            >
              <Text style={s.flagEmoji}>{selectedDest.emoji}</Text>
            </Animated.View>
          )}

          <View style={s.field}>
            <Text style={s.label}>{t.nameLabel}</Text>
            <TextInput
              style={s.input}
              value={tripName}
              onChangeText={setTripName}
              placeholder={t.namePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              testID="external-trip-name"
            />
          </View>

          <View style={s.field}>
            <Text style={s.label}>{t.destinationLabel}</Text>
            <Pressable
              style={({ pressed }) => [s.input, s.pickerRow, pressed && { opacity: 0.7 }]}
              onPress={() => setPickerVisible(true)}
              testID="external-destination"
              accessibilityRole="button"
            >
              {selectedDest ? (
                <>
                  <Text style={s.flagInRow}>{selectedDest.emoji}</Text>
                  <Text style={[s.pickerText, { color: colors.foreground }]} numberOfLines={1}>
                    {selectedDest.label}
                  </Text>
                  <Pressable
                    onPress={clearDestination}
                    hitSlop={8}
                    style={{ marginLeft: "auto" }}
                    accessibilityLabel="Clear destination"
                  >
                    <Feather name="x" size={16} color={colors.mutedForeground} />
                  </Pressable>
                </>
              ) : (
                <Text style={[s.pickerText, { color: colors.mutedForeground }]}>
                  {t.destinationPlaceholder}
                </Text>
              )}
            </Pressable>
          </View>

          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{t.startDateLabel}</Text>
              <TextInput
                style={s.input}
                value={startDate}
                onChangeText={(v) => setStartDate(formatDateInput(v))}
                placeholder={t.datePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                maxLength={10}
                testID="external-start-date"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{t.endDateLabel}</Text>
              <TextInput
                style={s.input}
                value={endDate}
                onChangeText={(v) => setEndDate(formatDateInput(v))}
                placeholder={t.datePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                maxLength={10}
                testID="external-end-date"
              />
            </View>
          </View>

          {/* Budget currency + estimated rate */}
          <View style={s.field}>
            <Text style={s.label}>{t.budgetCurrencyLabel}</Text>
            <View style={s.chipWrap}>
              {currencyOptions.map((code) => (
                <Pressable
                  key={code}
                  style={({ pressed }) => [
                    s.chip,
                    budgetCurrency === code && { backgroundColor: colors.primary, borderColor: colors.primary },
                    pressed && { opacity: 0.7 },
                  ]}
                  onPress={() => selectBudgetCurrency(code)}
                  testID={`external-budget-currency-${code}`}
                >
                  <Text style={[s.chipText, budgetCurrency === code && { color: colors.primaryForeground }]}>
                    {code} ({getCurrencySymbol(code)})
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {isForeign && (
            <View style={s.field}>
              <Text style={s.label}>{t.rateLabel(budgetCurrency)}</Text>
              <TextInput
                style={s.input}
                value={budgetRate}
                onChangeText={(v) => setBudgetRate(v.replace(/[^0-9.]/g, ""))}
                onBlur={() => setBudgetRate((v) => formatThousands(v))}
                placeholder={t.ratePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad"
                testID="external-budget-rate"
              />
              <Text style={s.cardSubtitle}>{t.budgetCurrencyHint}</Text>
            </View>
          )}

          {!currencyNudgeDismissed && (
            <View style={s.nudge} testID="external-currency-nudge">
              <Text style={s.nudgeText}>{t.nudgeCurrency}</Text>
              <Pressable
                onPress={() => setCurrencyNudgeDismissed(true)}
                hitSlop={8}
                testID="external-dismiss-currency-nudge"
              >
                <Text style={s.nudgeDismiss}>{t.nudgeDismiss}</Text>
              </Pressable>
            </View>
          )}

          {/* Total cash brought */}
          <View style={s.field}>
            <Text style={s.label}>{t.totalCashLabel}</Text>
            <View style={s.row}>
              <TextInput
                style={[s.input, { flex: 1 }]}
                value={totalCash}
                onChangeText={(v) => setTotalCash(v.replace(/[^0-9.]/g, ""))}
                onBlur={() => setTotalCash((v) => formatThousands(v))}
                placeholder={t.totalCashPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad"
                testID="external-total-cash"
              />
              <View style={s.cashSymbol}>
                <Text style={s.cashSymbolText}>{currencySymbol}</Text>
              </View>
            </View>
            <Text style={s.cardSubtitle}>{t.totalCashHint}</Text>
          </View>
        </View>

        <View style={s.card}>
          <View style={s.activityHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{t.activitiesTitle}</Text>
              <Text style={s.cardSubtitle}>{t.activitiesSubtitle}</Text>
            </View>
            {!splitByDay && (
              <Pressable
                style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.7 }]}
                onPress={() => addActivity()}
                testID="external-add-activity-row"
              >
                <Feather name="plus" size={16} color={colors.primary} />
                <Text style={s.addBtnText}>{t.addActivity}</Text>
              </Pressable>
            )}
          </View>

          {/* Split by day toggle — only when dates are valid */}
          {hasDates && (
            <Pressable
              style={s.toggleRow}
              onPress={() => handleToggleSplitByDay(!splitByDay)}
              testID="external-split-by-day-toggle"
            >
              <View
                style={[
                  s.toggleCheckbox,
                  splitByDay && { backgroundColor: colors.primary, borderColor: colors.primary },
                ]}
              >
                {splitByDay && (
                  <Feather name="check" size={12} color={colors.primaryForeground} />
                )}
              </View>
              <Text style={s.toggleLabel}>{t.splitByDay}</Text>
            </Pressable>
          )}

          {splitByDay && dayCount > 0 ? (
            /* Day-sectioned activities */
            <View style={{ gap: 16 }}>
              {Array.from({ length: dayCount }, (_, i) => {
                const dn = i + 1;
                const dateStr = addDays(startDate, i);
                const items = dayActivitiesByDay.get(dn) ?? [];
                return (
                  <View key={dn} style={{ gap: 8 }}>
                    <Text style={s.daySectionHeader}>
                      {t.daySection(dn, fmtDateShort(dateStr))}
                    </Text>
                    {/* Suggestions for this day */}
                    <View style={s.chipWrap}>
                      {t.activitySuggestions.map((sug) => (
                        <Pressable
                          key={sug.key}
                          style={({ pressed }) => [s.chip, pressed && { opacity: 0.6 }]}
                          onPress={() => applySuggestion(sug.key, sug.label, dn)}
                          testID={`external-activity-suggestion-${sug.key}-day${dn}`}
                        >
                          <Text style={s.chipText}>{sug.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    {/* Activity rows for this day */}
                    {items.map(({ row, idx }) => (
                      <View key={idx} style={s.activityRow}>
                        <TextInput
                          ref={(el) => { nameInputs.current[idx] = el; }}
                          style={[s.input, { flex: 1 }]}
                          value={row.name}
                          onChangeText={(v) => updateActivity(idx, { name: v })}
                          placeholder={t.activityNamePlaceholder}
                          placeholderTextColor={colors.mutedForeground}
                          testID={`external-activity-name-${idx}`}
                        />
                        <TextInput
                          style={[s.input, { width: 100 }]}
                          value={row.plannedAmount}
                          onChangeText={(v) =>
                            updateActivity(idx, { plannedAmount: v.replace(/[^0-9.]/g, "") })
                          }
                          placeholder={t.activityBudgetPlaceholder}
                          placeholderTextColor={colors.mutedForeground}
                          keyboardType="decimal-pad"
                          testID={`external-activity-amount-${idx}`}
                        />
                        {activities.length > 1 && (
                          <Pressable
                            style={({ pressed }) => [s.removeBtn, pressed && { opacity: 0.6 }]}
                            onPress={() => removeActivity(idx)}
                            hitSlop={6}
                            testID={`external-remove-activity-${idx}`}
                          >
                            <Feather name="trash-2" size={16} color={colors.destructive} />
                          </Pressable>
                        )}
                      </View>
                    ))}
                    <Pressable
                      style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.7 }]}
                      onPress={() => addActivity(dn)}
                      testID={`external-add-activity-row-day${dn}`}
                    >
                      <Feather name="plus" size={14} color={colors.primary} />
                      <Text style={s.addBtnText}>{t.addActivity}</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : (
            /* Normal activity list */
            <>
              <Text style={s.suggestLabel}>{t.activitySuggestionsLabel}</Text>
              <View style={s.chipWrap}>
                {t.activitySuggestions.map((sug) => (
                  <Pressable
                    key={sug.key}
                    style={({ pressed }) => [s.chip, pressed && { opacity: 0.6 }]}
                    onPress={() => applySuggestion(sug.key, sug.label)}
                    testID={`external-activity-suggestion-${sug.key}`}
                  >
                    <Text style={s.chipText}>{sug.label}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={{ gap: 10 }}>
                {activities.map((a, i) => (
                  <View key={i} style={s.activityRow}>
                    <TextInput
                      ref={(el) => {
                        nameInputs.current[i] = el;
                      }}
                      style={[s.input, { flex: 1 }]}
                      value={a.name}
                      onChangeText={(v) => updateActivity(i, { name: v })}
                      placeholder={t.activityNamePlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      testID={`external-activity-name-${i}`}
                    />
                    <TextInput
                      style={[s.input, { width: 110 }]}
                      value={a.plannedAmount}
                      onChangeText={(v) =>
                        updateActivity(i, { plannedAmount: v.replace(/[^0-9.]/g, "") })
                      }
                      placeholder={t.activityBudgetPlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="decimal-pad"
                      testID={`external-activity-amount-${i}`}
                    />
                    {activities.length > 1 && (
                      <Pressable
                        style={({ pressed }) => [s.removeBtn, pressed && { opacity: 0.6 }]}
                        onPress={() => removeActivity(i)}
                        hitSlop={6}
                        testID={`external-remove-activity-${i}`}
                      >
                        <Feather name="trash-2" size={16} color={colors.destructive} />
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            </>
          )}
        </View>

        <Pressable
          style={({ pressed }) => [
            s.submitBtn,
            isPending && s.disabled,
            pressed && { opacity: 0.85 },
          ]}
          onPress={handleSubmit}
          disabled={isPending}
          testID="external-submit-trip"
        >
          {isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={s.submitText}>{t.createTrip}</Text>
          )}
        </Pressable>
      </ScrollView>

      <Modal
        visible={pickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={s.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPickerVisible(false)} />
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.destinationLabel}</Text>
            <FlatList
              data={DESTINATION_LIST}
              keyExtractor={(item) => item.code}
              style={s.pickerList}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    s.pickerItem,
                    item.label === destination && { backgroundColor: colors.primary + "18" },
                  ]}
                  onPress={() => selectDestination(item.label)}
                  activeOpacity={0.7}
                >
                  <Text style={s.pickerItemEmoji}>{item.emoji}</Text>
                  <Text
                    style={[
                      s.pickerItemLabel,
                      item.label === destination && { color: colors.primary, fontFamily: "NotoSansLao_700Bold" },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.label === destination && (
                    <Feather name="check" size={16} color={colors.primary} style={{ marginLeft: "auto" }} />
                  )}
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border }} />}
            />
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    scroll: { padding: 20, gap: 16 },
    screenTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 24,
      color: colors.foreground,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 14,
      overflow: "hidden",
    },
    flagOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
      pointerEvents: "none",
    },
    flagEmoji: {
      fontSize: 160,
      textAlign: "center",
    },
    field: { gap: 8 },
    row: { flexDirection: "row", gap: 12 },
    label: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    input: {
      minHeight: 48,
      backgroundColor: colors.input,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
    },
    pickerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    flagInRow: {
      fontSize: 20,
    },
    pickerText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      flex: 1,
    },
    activityHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    cardTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
    },
    cardSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    addBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
    addBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.primary,
    },
    suggestLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.muted,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    chipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    nudge: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.primary + "33",
      backgroundColor: colors.primary + "0D",
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    nudgeText: {
      flex: 1,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    nudgeDismiss: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.primary,
    },
    cashSymbol: {
      width: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    cashSymbolText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.mutedForeground,
    },
    toggleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    toggleCheckbox: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    toggleLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    daySectionHeader: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      color: colors.mutedForeground,
      textTransform: "uppercase",
      letterSpacing: 0.5,
      paddingBottom: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    activityRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    removeBtn: {
      width: 40,
      height: 40,
      borderRadius: colors.radiusInput,
      alignItems: "center",
      justifyContent: "center",
    },
    submitBtn: {
      height: 52,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
    },
    submitText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    disabled: { opacity: 0.5 },
    modalOverlay: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.45)",
    },
    modalSheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingTop: 12,
      maxHeight: "75%",
    },
    modalHandle: {
      width: 36,
      height: 4,
      backgroundColor: colors.border,
      borderRadius: 2,
      alignSelf: "center",
      marginBottom: 12,
    },
    modalTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      paddingHorizontal: 16,
      paddingBottom: 10,
    },
    pickerList: {
      flexGrow: 0,
    },
    pickerItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    pickerItemEmoji: {
      fontSize: 24,
    },
    pickerItemLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.foreground,
      flex: 1,
    },
  });
}
