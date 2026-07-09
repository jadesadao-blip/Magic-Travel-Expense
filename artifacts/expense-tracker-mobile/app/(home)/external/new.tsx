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

  async function handleSubmit() {
    if (!tripName.trim()) {
      showAlert(t.errorTitle, t.errorNameRequired);
      return;
    }
    if (!startDate || !endDate) {
      showAlert(t.errorTitle, t.errorDateRequired);
      return;
    }
    const hasCash = totalCash.trim() !== "";
    const rateNum = isForeign ? Number(budgetRate.replace(/,/g, "")) : 1;
    // A foreign rate is required whenever total cash would be converted to kip;
    // otherwise the value is silently dropped.
    if (
      isForeign &&
      hasCash &&
      (!Number.isFinite(rateNum) || rateNum <= 0)
    ) {
      showAlert(t.errorTitle, t.errorRate);
      return;
    }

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
        <View>
          <Text style={s.screenTitle}>{t.newTitle}</Text>
          <Text style={s.screenSubtitle}>{t.newSubtitle}</Text>
        </View>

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
            <View style={{ flex: 1, minWidth: 0 }}>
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
            <View style={{ flex: 1, minWidth: 0 }}>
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

        <View style={s.hintCard} testID="external-plan-later-hint">
          <Feather name="info" size={16} color={colors.mutedForeground} />
          <Text style={s.hintText}>{t.planLaterHint}</Text>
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
    screenSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 4,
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
    cardSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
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
    hintCard: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: colors.border,
      backgroundColor: colors.muted,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    hintText: {
      flex: 1,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      lineHeight: 19,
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
