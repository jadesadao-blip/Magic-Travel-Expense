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
import { LAO_PROVINCES } from "@/constants/laoProvinces";
import {
  getCurrencyOptions,
  getDefaultRate,
  getCurrencySymbol,
  DEFAULT_RATE_TABLE,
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

/**
 * Live-format a numeric field as the user types: insert thousands separators in
 * the integer part while preserving an in-progress decimal (trailing dot, any
 * number of decimal digits). Strips any non-numeric characters and collapses
 * multiple dots so the comma/decimal mark always renders immediately rather than
 * only on blur.
 */
function formatLiveNumber(value: string): string {
  let cleaned = value.replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    cleaned =
      cleaned.slice(0, firstDot + 1) +
      cleaned.slice(firstDot + 1).replace(/\./g, "");
  }
  if (cleaned === "") return "";
  const [intPart, decPart] = cleaned.split(".");
  const intFormatted =
    intPart === "" ? "0" : Number(intPart).toLocaleString("en-US");
  return cleaned.includes(".") ? `${intFormatted}.${decPart ?? ""}` : intFormatted;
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
  const [destType, setDestType] = useState<"international" | "domestic">("international");
  const [pickerVisible, setPickerVisible] = useState(false);
  const [provincePickerVisible, setProvincePickerVisible] = useState(false);
  const [startDate, setStartDate] = useState(todayString());
  const [endDate, setEndDate] = useState(todayString());
  const [budgetCurrency, setBudgetCurrency] = useState("LAK");
  const [budgetRate, setBudgetRate] = useState("");
  // Extra (non-base) currencies the trip will also use, each with its own
  // editable rate. All rows are submitted alongside the base currency's rate so
  // every configured currency is offered when recording expenses.
  const [extraCurrencies, setExtraCurrencies] = useState<
    { currency: string; rate: string }[]
  >([]);
  // Index of the extra-currency row whose currency picker is open (null = closed).
  const [extraPickerIndex, setExtraPickerIndex] = useState<number | null>(null);
  // Cash brought, entered per configured currency (base + additional). Keyed
  // by currency code; values are display strings with thousands separators.
  const [cashAmounts, setCashAmounts] = useState<Record<string, string>>({});
  // Optional credit card: when enabled, its per-currency spending limit is
  // captured alongside the cash and stored as the plan's credit budget.
  const [hasCreditCard, setHasCreditCard] = useState(false);
  const [creditAmounts, setCreditAmounts] = useState<Record<string, string>>({});
  const [currencyNudgeDismissed, setCurrencyNudgeDismissed] = useState(false);

  const flagOpacity = useRef(new Animated.Value(0)).current;

  const selectedDest =
    destType === "international"
      ? DESTINATION_LIST.find((d) => d.label === destination) ?? null
      : null;

  // Destination country code drives the currency options (base set + the
  // destination's own currency). Domestic (within-Laos) plans always resolve
  // to "LA"; null when no destination selected.
  const selectedCode =
    destType === "domestic" ? "LA" : selectedDest?.code ?? null;
  const currencyOptions = getCurrencyOptions(selectedCode);
  const isForeign = budgetCurrency !== "LAK";

  // One cash row per configured currency: the base currency first, then every
  // additional currency row. Amounts typed for currencies that later get
  // removed are kept in state but never submitted (rows derive from this list).
  const cashCurrencies = [
    budgetCurrency,
    ...extraCurrencies.map((c) => c.currency),
  ].filter((code, i, arr) => arr.indexOf(code) === i);

  function setCashFor(code: string, value: string) {
    setCashAmounts((prev) => ({ ...prev, [code]: formatLiveNumber(value) }));
  }

  // Apply a foreign currency, seeding the editable rate from the default table.
  function selectBudgetCurrency(next: string) {
    if (next === budgetCurrency) return;
    // The base cash field's typed value follows the base-currency switch (the
    // visible input keeps its text), unless the target currency already has
    // its own amount from a previous visit.
    setCashAmounts((prev) => {
      const moving = (prev[budgetCurrency] ?? "").trim();
      if (moving === "" || (prev[next] ?? "").trim() !== "") return prev;
      const copy = { ...prev, [next]: prev[budgetCurrency] };
      delete copy[budgetCurrency];
      return copy;
    });
    setBudgetCurrency(next);
    if (next === "LAK") {
      setBudgetRate("");
    } else {
      const def = getDefaultRate(next);
      setBudgetRate(def > 0 ? formatThousands(String(def)) : "");
    }
    // Never keep a duplicate extra row for the newly-picked base currency.
    setExtraCurrencies((prev) => prev.filter((c) => c.currency !== next));
  }

  // Full pool of currencies offered for extra rows: destination currency and
  // the base set first (via getCurrencyOptions), then every other currency in
  // the built-in rate table. LAK is excluded — it's always available at 1:1.
  const extraCurrencyPool = [
    ...currencyOptions,
    ...Object.keys(DEFAULT_RATE_TABLE),
  ].filter((code, i, arr) => code !== "LAK" && arr.indexOf(code) === i);

  function extraChoicesFor(index: number): string[] {
    const used = new Set([
      budgetCurrency,
      ...extraCurrencies.filter((_, i) => i !== index).map((c) => c.currency),
    ]);
    return extraCurrencyPool.filter(
      (code) => !used.has(code) || code === extraCurrencies[index]?.currency,
    );
  }

  function addExtraCurrency() {
    const used = new Set([
      budgetCurrency,
      ...extraCurrencies.map((c) => c.currency),
    ]);
    const next = extraCurrencyPool.find((code) => !used.has(code));
    if (!next) return;
    const def = getDefaultRate(next);
    setExtraCurrencies((prev) => [
      ...prev,
      { currency: next, rate: def > 0 ? formatThousands(String(def)) : "" },
    ]);
  }

  function changeExtraCurrency(index: number, next: string) {
    const def = getDefaultRate(next);
    setExtraCurrencies((prev) =>
      prev.map((row, i) =>
        i === index
          ? { currency: next, rate: def > 0 ? formatThousands(String(def)) : "" }
          : row,
      ),
    );
  }

  function changeExtraRate(index: number, value: string) {
    setExtraCurrencies((prev) =>
      prev.map((row, i) =>
        i === index ? { ...row, rate: formatLiveNumber(value) } : row,
      ),
    );
  }

  function removeExtraCurrency(index: number) {
    setExtraCurrencies((prev) => prev.filter((_, i) => i !== index));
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
    setDestType("international");
    setDestination(label);
    setPickerVisible(false);
    Animated.timing(flagOpacity, {
      toValue: 0.08,
      duration: 500,
      useNativeDriver: true,
    }).start();
  }

  function selectDomestic() {
    setDestType("domestic");
    setDestination("");
    setPickerVisible(false);
    Animated.timing(flagOpacity, {
      toValue: 0.08,
      duration: 500,
      useNativeDriver: true,
    }).start();
  }

  function clearDestination() {
    setDestType("international");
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
    // YYYY-MM-DD strings compare correctly lexicographically.
    if (endDate < startDate) {
      showAlert(t.errorTitle, t.editPlanEndBeforeStart);
      return;
    }
    // Parse the per-currency cash rows: only currently-configured currencies
    // are submitted, and blank/zero rows are dropped.
    const cashEntries: { currency: string; amount: number }[] = [];
    for (const code of cashCurrencies) {
      const raw = (cashAmounts[code] ?? "").trim();
      if (raw === "") continue;
      const n = Number(raw.replace(/,/g, ""));
      if (Number.isFinite(n) && n > 0) cashEntries.push({ currency: code, amount: n });
    }
    const hasCash = (cashAmounts[budgetCurrency] ?? "").trim() !== "";
    const hasCreditEntry =
      hasCreditCard &&
      Object.values(creditAmounts).some((v) => v.replace(/,/g, "").trim() !== "");
    const rateNum = isForeign ? Number(budgetRate.replace(/,/g, "")) : 1;
    // A foreign rate is required whenever total cash (or a credit limit) would
    // be converted to kip; otherwise the value is silently dropped.
    if (
      isForeign &&
      (hasCash || hasCreditEntry) &&
      (!Number.isFinite(rateNum) || rateNum <= 0)
    ) {
      showAlert(t.errorTitle, t.errorRate);
      return;
    }

    const sendRate = isForeign && Number.isFinite(rateNum) && rateNum > 0;

    // Every extra currency row must carry a valid positive rate.
    const extraRates: { currency: string; rate: number }[] = [];
    for (const row of extraCurrencies) {
      const n = Number(row.rate.replace(/,/g, ""));
      if (!Number.isFinite(n) || n <= 0) {
        showAlert(t.errorTitle, t.rateInvalidFor(row.currency));
        return;
      }
      if (row.currency !== budgetCurrency) {
        extraRates.push({ currency: row.currency, rate: n });
      }
    }

    // Base currency's rate first (when foreign), then the extra rows.
    const rateRows = [
      ...(sendRate ? [{ currency: budgetCurrency, rate: rateNum }] : []),
      ...extraRates,
    ];

    // Cash is entered per currency; the server derives the stored kip
    // equivalent from these rows using the submitted rates. When the base
    // currency is foreign without a usable rate its cash row is blocked above,
    // so every submitted entry always has a matching rate (LAK is 1:1).

    // Credit limit rows are entered per currency (base + extras); the server
    // derives the kip-equivalent total from the plan's exchange rates.
    const creditRows: { currency: string; amount: number }[] = [];
    if (hasCreditCard) {
      for (const code of cashCurrencies) {
        const raw = (creditAmounts[code] ?? "").replace(/,/g, "").trim();
        if (raw === "") continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n <= 0) {
          showAlert(t.errorTitle, t.invalidBudget);
          return;
        }
        creditRows.push({ currency: code, amount: n });
      }
    }

    try {
      const res = await createTrip({
        data: {
          tripName: tripName.trim(),
          destination: destination.trim() || null,
          startDate,
          endDate,
          // Only mark a foreign base currency when we also have a valid rate to
          // store, so the plan always has a displayable kip equivalent.
          ...(sendRate ? { baseCurrency: budgetCurrency } : {}),
          ...(cashEntries.length > 0 ? { cashAmounts: cashEntries } : {}),
          ...(creditRows.length > 0 ? { creditCardAmounts: creditRows } : {}),
          ...(rateRows.length > 0 ? { exchangeRates: rateRows } : {}),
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
      <ScrollView showsVerticalScrollIndicator={false}
        contentContainerStyle={[s.scroll, { paddingBottom: bottomPad + 32 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View>
          <Text style={s.screenTitle}>{t.newTitle}</Text>
          <Text style={s.screenSubtitle}>{t.newSubtitle}</Text>
        </View>

        <View style={s.card}>
          {(selectedDest || destType === "domestic") && (
            <Animated.View
              style={[s.flagOverlay, { opacity: flagOpacity }]}
              pointerEvents="none"
            >
              <Text style={s.flagEmoji}>
                {destType === "domestic" ? "🇱🇦" : selectedDest?.emoji}
              </Text>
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
              {destType === "domestic" ? (
                <>
                  <Text style={s.flagInRow}>🇱🇦</Text>
                  <Text style={[s.pickerText, { color: colors.foreground }]} numberOfLines={1}>
                    {t.destinationDomestic}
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
              ) : selectedDest ? (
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
            {destType === "domestic" && (
              <Pressable
                style={({ pressed }) => [s.input, s.pickerRow, pressed && { opacity: 0.7 }]}
                onPress={() => setProvincePickerVisible(true)}
                testID="external-province"
                accessibilityRole="button"
              >
                <Text
                  style={[
                    s.pickerText,
                    { color: destination ? colors.foreground : colors.mutedForeground },
                  ]}
                  numberOfLines={1}
                >
                  {destination || t.selectProvince}
                </Text>
                <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
              </Pressable>
            )}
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

          {/* Additional currencies with their own editable rates */}
          <View style={s.field}>
            <Text style={s.label}>{t.additionalCurrenciesLabel}</Text>
            <Text style={s.cardSubtitle}>{t.additionalCurrenciesHint}</Text>
            {extraCurrencies.map((row, idx) => (
              <View key={`${row.currency}-${idx}`} style={s.extraRow}>
                <Pressable
                  style={({ pressed }) => [s.extraCurrencyBtn, pressed && { opacity: 0.7 }]}
                  onPress={() => setExtraPickerIndex(idx)}
                  testID={`external-extra-currency-${idx}`}
                  accessibilityRole="button"
                >
                  <Text style={s.extraCurrencyText}>{row.currency}</Text>
                  <Feather name="chevron-down" size={14} color={colors.mutedForeground} />
                </Pressable>
                <Text style={s.extraEq}>1 {row.currency} =</Text>
                <TextInput
                  style={[s.input, { flex: 1, minWidth: 0 }]}
                  value={row.rate}
                  onChangeText={(v) => changeExtraRate(idx, v)}
                  placeholder={t.ratePlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  testID={`external-extra-rate-${idx}`}
                />
                <Text style={s.extraEq}>₭</Text>
                <Pressable
                  onPress={() => removeExtraCurrency(idx)}
                  hitSlop={8}
                  testID={`external-remove-extra-currency-${idx}`}
                >
                  <Feather name="trash-2" size={16} color={colors.destructive} />
                </Pressable>
              </View>
            ))}
            <Pressable
              style={({ pressed }) => [s.addCurrencyBtn, pressed && { opacity: 0.7 }]}
              onPress={addExtraCurrency}
              testID="external-add-currency"
              accessibilityRole="button"
            >
              <Feather name="plus" size={15} color={colors.primaryText} />
              <Text style={s.addCurrencyText}>{t.addCurrency}</Text>
            </Pressable>
          </View>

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

          {/* Total cash brought, one row per configured currency */}
          <View style={s.field}>
            <Text style={s.label}>{t.totalCashLabel}</Text>
            {cashCurrencies.map((code) => (
              <View key={code} style={s.row}>
                <TextInput
                  style={[s.input, { flex: 1 }]}
                  value={cashAmounts[code] ?? ""}
                  onChangeText={(v) => setCashFor(code, v)}
                  onBlur={() =>
                    setCashAmounts((prev) => ({
                      ...prev,
                      [code]: formatThousands(prev[code] ?? ""),
                    }))
                  }
                  placeholder={t.totalCashPlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  testID={
                    code === budgetCurrency
                      ? "external-total-cash"
                      : `external-total-cash-${code}`
                  }
                />
                <View style={s.cashSymbol}>
                  <Text style={s.cashSymbolText}>
                    {getCurrencySymbol(code)} {code}
                  </Text>
                </View>
              </View>
            ))}
            <Text style={s.cardSubtitle}>{t.totalCashHint}</Text>
          </View>

          {/* Optional credit card with a per-currency spending limit */}
          <View style={s.field}>
            <Pressable
              style={s.toggleRow}
              onPress={() => setHasCreditCard((v) => !v)}
              testID="external-credit-card-toggle"
            >
              <View style={[s.checkbox, hasCreditCard && s.checkboxOn]}>
                {hasCreditCard && (
                  <Feather name="check" size={13} color={colors.primaryForeground} />
                )}
              </View>
              <Text style={s.label}>{t.creditCardToggle}</Text>
            </Pressable>
            {hasCreditCard && (
              <View style={{ gap: 8 }}>
                {Array.from(
                  new Set([budgetCurrency, ...extraCurrencies.map((r) => r.currency)]),
                ).map((code) => (
                  <View key={code} style={s.row}>
                    <TextInput
                      style={[s.input, { flex: 1 }]}
                      value={creditAmounts[code] ?? ""}
                      onChangeText={(v) =>
                        setCreditAmounts((prev) => ({
                          ...prev,
                          [code]: v.replace(/[^0-9.]/g, ""),
                        }))
                      }
                      onBlur={() =>
                        setCreditAmounts((prev) => ({
                          ...prev,
                          [code]: formatThousands(prev[code] ?? ""),
                        }))
                      }
                      placeholder={t.totalCashPlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="decimal-pad"
                      testID={
                        code === budgetCurrency
                          ? "external-credit-limit"
                          : `external-credit-limit-${code}`
                      }
                    />
                    <View style={s.cashSymbol}>
                      <Text style={s.cashSymbolText}>{getCurrencySymbol(code)}</Text>
                    </View>
                  </View>
                ))}
                <Text style={s.cardSubtitle}>{t.creditLimitHint}</Text>
              </View>
            )}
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
            <FlatList showsVerticalScrollIndicator={false}
              data={DESTINATION_LIST}
              keyExtractor={(item) => item.code}
              style={s.pickerList}
              ListHeaderComponent={
                <>
                  <TouchableOpacity
                    style={[
                      s.pickerItem,
                      destType === "domestic" && { backgroundColor: colors.primarySoft },
                    ]}
                    onPress={selectDomestic}
                    activeOpacity={0.7}
                    testID="external-destination-domestic"
                  >
                    <Text style={s.pickerItemEmoji}>🇱🇦</Text>
                    <Text
                      style={[
                        s.pickerItemLabel,
                        destType === "domestic" && {
                          color: colors.primaryText,
                          fontFamily: "NotoSansLao_700Bold",
                        },
                      ]}
                    >
                      {t.destinationDomestic}
                    </Text>
                    {destType === "domestic" && (
                      <Feather name="check" size={16} color={colors.primaryText} style={{ marginLeft: "auto" }} />
                    )}
                  </TouchableOpacity>
                  <View style={{ height: 1, backgroundColor: colors.border }} />
                </>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    s.pickerItem,
                    item.label === destination && { backgroundColor: colors.primarySoft },
                  ]}
                  onPress={() => selectDestination(item.label)}
                  activeOpacity={0.7}
                >
                  <Text style={s.pickerItemEmoji}>{item.emoji}</Text>
                  <Text
                    style={[
                      s.pickerItemLabel,
                      item.label === destination && { color: colors.primaryText, fontFamily: "NotoSansLao_700Bold" },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.label === destination && (
                    <Feather name="check" size={16} color={colors.primaryText} style={{ marginLeft: "auto" }} />
                  )}
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border }} />}
            />
          </View>
        </View>
      </Modal>

      {/* Province picker (domestic destination) */}
      <Modal
        visible={provincePickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setProvincePickerVisible(false)}
      >
        <View style={s.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setProvincePickerVisible(false)} />
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.selectProvince}</Text>
            <FlatList showsVerticalScrollIndicator={false}
              data={LAO_PROVINCES}
              keyExtractor={(item) => item}
              style={s.pickerList}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    s.pickerItem,
                    item === destination && { backgroundColor: colors.primarySoft },
                  ]}
                  onPress={() => {
                    setDestination(item);
                    setProvincePickerVisible(false);
                  }}
                  activeOpacity={0.7}
                  testID={`external-province-item-${item}`}
                >
                  <Text
                    style={[
                      s.pickerItemLabel,
                      item === destination && { color: colors.primaryText, fontFamily: "NotoSansLao_700Bold" },
                    ]}
                  >
                    {item}
                  </Text>
                  {item === destination && (
                    <Feather name="check" size={16} color={colors.primaryText} style={{ marginLeft: "auto" }} />
                  )}
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border }} />}
            />
          </View>
        </View>
      </Modal>

      {/* Extra-currency picker */}
      <Modal
        visible={extraPickerIndex !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setExtraPickerIndex(null)}
      >
        <View style={s.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setExtraPickerIndex(null)} />
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHandle} />
            <Text style={s.modalTitle}>{t.additionalCurrenciesLabel}</Text>
            <FlatList showsVerticalScrollIndicator={false}
              data={extraPickerIndex !== null ? extraChoicesFor(extraPickerIndex) : []}
              keyExtractor={(item) => item}
              style={s.pickerList}
              renderItem={({ item }) => {
                const selected =
                  extraPickerIndex !== null &&
                  extraCurrencies[extraPickerIndex]?.currency === item;
                return (
                  <TouchableOpacity
                    style={[
                      s.pickerItem,
                      selected && { backgroundColor: colors.primarySoft },
                    ]}
                    onPress={() => {
                      if (extraPickerIndex !== null) {
                        changeExtraCurrency(extraPickerIndex, item);
                      }
                      setExtraPickerIndex(null);
                    }}
                    activeOpacity={0.7}
                    testID={`external-extra-currency-option-${item}`}
                  >
                    <Text
                      style={[
                        s.pickerItemLabel,
                        selected && { color: colors.primaryText, fontFamily: "NotoSansLao_700Bold" },
                      ]}
                    >
                      {item} ({getCurrencySymbol(item)})
                    </Text>
                    {selected && (
                      <Feather name="check" size={16} color={colors.primaryText} style={{ marginLeft: "auto" }} />
                    )}
                  </TouchableOpacity>
                );
              }}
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
      borderColor: colors.primaryBorder,
      backgroundColor: colors.primarySoft,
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
      color: colors.primaryText,
    },
    extraRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    extraCurrencyBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.muted,
      borderRadius: colors.radius,
      paddingHorizontal: 10,
      minHeight: 48,
    },
    extraCurrencyText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    extraEq: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    addCurrencyBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: colors.primaryBorder,
      borderRadius: colors.radius,
      paddingVertical: 10,
    },
    addCurrencyText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.primaryText,
    },
    cashSymbol: {
      width: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    toggleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 2,
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    checkboxOn: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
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
      backgroundColor: colors.overlay,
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
