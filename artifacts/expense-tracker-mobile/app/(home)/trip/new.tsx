import {
  useCreateTrip,
  useListTemplates,
  useUpdateCurrentUser,
  getListTripsQueryKey,
  getGetCurrentUserQueryKey,
  BASE_CURRENCIES,
  EXCHANGE_RATE_CURRENCIES,
  customFetch,
} from "@workspace/api-client-react";
import type { CategoryInput, ExchangeRate, CurrentUser } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { AndroidActionSheet } from "@/components/AndroidActionSheet";
import { showAlert } from "@/utils/alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { PressableScale } from "@/components/PressableScale";
import { DEFAULT_EXCHANGE_RATES } from "@/constants/exchangeRates";

type Step = "form" | "preview";

interface EmployeeOption {
  id: number;
  fullName: string;
  employeeCode: string | null;
  role: string;
  perDiemRate: number;
  accommodationRate: number;
  levelNumber: number | null;
  gender?: "MALE" | "FEMALE" | "UNSPECIFIED";
}

interface EmployeeLevel {
  levelNumber: number;
  levelName: string;
  perDiemRate: number;
  accommodationRate: number;
}

interface ParticipantDraft {
  key: string;
  userId: number | null;
  userName: string;
  role: string;
  perDiemRate: number;
  accommodationRate: number;
  levelNumber: number | null;
  isExternalGuest: boolean;
  gender?: "MALE" | "FEMALE" | "UNSPECIFIED";
}

let participantKeySeq = 0;
function emptyParticipant(): ParticipantDraft {
  return {
    key: `p-${++participantKeySeq}`,
    userId: null,
    userName: "",
    role: "",
    perDiemRate: 0,
    accommodationRate: 0,
    levelNumber: null,
    isExternalGuest: false,
  };
}

const DEFAULT_USD_RATE = DEFAULT_EXCHANGE_RATES.USD;

const FALLBACK_RATES: ExchangeRate[] = [{ currency: "USD", rate: DEFAULT_USD_RATE }];

function ensureUsdDefault(rates: ExchangeRate[]): ExchangeRate[] {
  const usdIdx = rates.findIndex((r) => r.currency === "USD");
  if (usdIdx === -1) return [{ currency: "USD", rate: DEFAULT_USD_RATE }, ...rates];
  if (!(rates[usdIdx].rate > 0)) {
    const next = [...rates];
    next[usdIdx] = { ...next[usdIdx], rate: DEFAULT_USD_RATE };
    return next;
  }
  return rates;
}

function initialExchangeRates(cachedUser: unknown): ExchangeRate[] {
  const saved = (cachedUser as Record<string, unknown> | undefined)?.defaultExchangeRates;
  if (Array.isArray(saved) && saved.length > 0) {
    return ensureUsdDefault(saved as ExchangeRate[]);
  }
  return FALLBACK_RATES;
}

export default function NewTripScreen() {
  const colors = useColors();
  const newTrip = useI18n().t.newTrip;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();

  const cachedUser = queryClient.getQueryData<CurrentUser>(getGetCurrentUserQueryKey());

  const { data: templates } = useListTemplates();
  const { mutateAsync: createTrip, isPending } = useCreateTrip();
  const { mutateAsync: updateUser } = useUpdateCurrentUser();

  const [step, setStep] = useState<Step>("form");
  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startDateError, setStartDateError] = useState("");
  const [endDateError, setEndDateError] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [previewCategories, setPreviewCategories] = useState<CategoryInput[]>([]);
  const [previewedTemplateId, setPreviewedTemplateId] = useState<string | null>(null);

  const [participants, setParticipants] = useState<ParticipantDraft[]>([]);
  const [participantPickerIndex, setParticipantPickerIndex] = useState<number | null>(null);
  const [participantPickerVisible, setParticipantPickerVisible] = useState(false);
  const [levelPickerIndex, setLevelPickerIndex] = useState<number | null>(null);
  const [levelPickerVisible, setLevelPickerVisible] = useState(false);

  const { data: employeeList = [], isLoading: _empLoading } = useQuery<EmployeeOption[]>({
    queryKey: ["/api/users/list"],
    queryFn: () => customFetch<EmployeeOption[]>("/api/users/list"),
  });

  const { data: employeeLevels = [] } = useQuery<EmployeeLevel[]>({
    queryKey: ["/api/users/levels"],
    queryFn: () => customFetch<EmployeeLevel[]>("/api/users/levels"),
  });

  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>(() =>
    initialExchangeRates(cachedUser),
  );
  const [rawRateStrings, setRawRateStrings] = useState<string[]>(() =>
    initialExchangeRates(cachedUser).map((r) =>
      r.rate > 0 ? String(r.rate) : "",
    ),
  );
  const [rateErrors, setRateErrors] = useState<string[]>(() =>
    initialExchangeRates(cachedUser).map(() => ""),
  );

  const availableCurrencies = EXCHANGE_RATE_CURRENCIES.filter(
    (c) => !exchangeRates.some((r) => r.currency === c),
  );

  const [pickerRowIndex, setPickerRowIndex] = useState<number | null>(null);
  const [androidPickerVisible, setAndroidPickerVisible] = useState(false);

  const currenciesForRow = (rowIndex: number) =>
    EXCHANGE_RATE_CURRENCIES.filter(
      (c) => !exchangeRates.some((r, j) => j !== rowIndex && r.currency === c),
    );

  const handleChangeCurrency = (rowIndex: number, newCurrency: string) => {
    // Only reseed the rate when the field is empty or still holds an
    // auto-seeded default value (i.e. the user hasn't typed something custom).
    const currentRaw = rawRateStrings[rowIndex] ?? "";
    const isDefaultValue = Object.values(DEFAULT_EXCHANGE_RATES).some(
      (r) => currentRaw === String(r),
    );
    const currentRateIsEmpty = !(exchangeRates[rowIndex]?.rate > 0);
    const isAutoSeeded = currentRateIsEmpty || isDefaultValue;
    const fallbackRate = DEFAULT_EXCHANGE_RATES[newCurrency];
    const shouldPrefill = isAutoSeeded && fallbackRate !== undefined && fallbackRate > 0;

    setExchangeRates((prev) =>
      prev.map((r, i) =>
        i === rowIndex
          ? {
              ...r,
              currency: newCurrency,
              // Never carry the previous currency's auto-seeded rate over:
              // prefill the new currency's default, or clear when unknown.
              rate: shouldPrefill ? fallbackRate : isAutoSeeded ? 0 : r.rate,
            }
          : r,
      ),
    );
    if (isAutoSeeded) {
      setRawRateStrings((prev) =>
        prev.map((s, i) =>
          i === rowIndex ? (shouldPrefill ? String(fallbackRate) : "") : s,
        ),
      );
    }
  };

  const handleOpenCurrencyPicker = (index: number) => {
    const options = currenciesForRow(index);
    if (options.length === 0) return;
    const effectivePlatform =
      (globalThis as unknown as Record<string, string>).__testPlatform ?? Platform.OS;
    if (effectivePlatform === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: newTrip.selectCurrency,
          options: [...options, newTrip.cancel],
          cancelButtonIndex: options.length,
        },
        (buttonIndex) => {
          if (buttonIndex < options.length) {
            handleChangeCurrency(index, options[buttonIndex]);
          }
        },
      );
    } else {
      setPickerRowIndex(index);
      setAndroidPickerVisible(true);
    }
  };

  const handleAddRate = () => {
    if (availableCurrencies.length === 0) return;
    const next = availableCurrencies[0];
    setExchangeRates((prev) => [...prev, { currency: next, rate: 0 }]);
    setRawRateStrings((prev) => [...prev, ""]);
    setRateErrors((prev) => [...prev, ""]);
  };

  const handleRemoveRate = (index: number) => {
    setExchangeRates((prev) => prev.filter((_, i) => i !== index));
    setRawRateStrings((prev) => prev.filter((_, i) => i !== index));
    setRateErrors((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRateChange = (index: number, text: string) => {
    const stripped = text.replace(/[^0-9.,]/g, "");
    const hasInvalid = stripped !== text;

    const newRaw = [...rawRateStrings];
    newRaw[index] = stripped;
    setRawRateStrings(newRaw);

    const newErrors = [...rateErrors];
    newErrors[index] = hasInvalid ? newTrip.rateInvalidChars : "";
    setRateErrors(newErrors);

    const parsed = parseFloat(stripped.replace(/,/g, ""));
    const newRates = [...exchangeRates];
    newRates[index] = { ...newRates[index], rate: isFinite(parsed) && parsed > 0 ? parsed : 0 };
    setExchangeRates(newRates);
  };

  const updateParticipant = (index: number, patch: Partial<ParticipantDraft>) => {
    setParticipants((prev) =>
      prev.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    );
  };

  const handleAddParticipant = () => {
    if (participants.length >= 20) return;
    setParticipants((prev) => [...prev, emptyParticipant()]);
  };

  const handleRemoveParticipant = (index: number) => {
    setParticipants((prev) => prev.filter((_, i) => i !== index));
  };

  const applyTravelerChoice = (index: number, choiceIndex: number) => {
    if (choiceIndex < employeeList.length) {
      const emp = employeeList[choiceIndex];
      updateParticipant(index, {
        userId: emp.id,
        userName: emp.fullName,
        role: emp.role,
        perDiemRate: emp.perDiemRate,
        accommodationRate: emp.accommodationRate,
        levelNumber: emp.levelNumber,
        isExternalGuest: false,
        gender: emp.gender,
      });
    } else if (choiceIndex === employeeList.length) {
      // External guest option
      updateParticipant(index, {
        userId: null,
        userName: "",
        role: "GUEST",
        perDiemRate: 0,
        accommodationRate: 0,
        levelNumber: null,
        isExternalGuest: true,
      });
    }
  };

  const travelerOptions = () => [
    ...employeeList.map(
      (e) => `${e.fullName}${e.levelNumber !== null ? ` (L${e.levelNumber})` : ""}`,
    ),
    newTrip.externalGuestOption,
  ];

  const handleOpenTravelerPicker = (index: number) => {
    const effectivePlatform =
      (globalThis as unknown as Record<string, string>).__testPlatform ?? Platform.OS;
    const options = travelerOptions();
    if (effectivePlatform === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: newTrip.selectTraveler,
          options: [...options, newTrip.cancel],
          cancelButtonIndex: options.length,
        },
        (buttonIndex) => {
          if (buttonIndex < options.length) applyTravelerChoice(index, buttonIndex);
        },
      );
    } else {
      setParticipantPickerIndex(index);
      setParticipantPickerVisible(true);
    }
  };

  const applyGuestLevelChoice = (index: number, levelIdx: number) => {
    const lvl = employeeLevels[levelIdx];
    if (!lvl) return;
    updateParticipant(index, {
      levelNumber: lvl.levelNumber,
      perDiemRate: lvl.perDiemRate,
      accommodationRate: lvl.accommodationRate,
    });
  };

  const handleOpenLevelPicker = (index: number) => {
    if (employeeLevels.length === 0) return;
    const effectivePlatform =
      (globalThis as unknown as Record<string, string>).__testPlatform ?? Platform.OS;
    const options = employeeLevels.map((l) =>
      newTrip.levelOption(l.levelNumber, l.levelName),
    );
    if (effectivePlatform === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: newTrip.selectLevel,
          options: [...options, newTrip.cancel],
          cancelButtonIndex: options.length,
        },
        (buttonIndex) => {
          if (buttonIndex < options.length) applyGuestLevelChoice(index, buttonIndex);
        },
      );
    } else {
      setLevelPickerIndex(index);
      setLevelPickerVisible(true);
    }
  };

  const s = makeStyles(colors);

  const formatDateInput = (text: string) => {
    const clean = text.replace(/\D/g, "");
    if (clean.length <= 4) return clean;
    if (clean.length <= 6) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  };

  const handleStartDateChange = (text: string) => {
    const hasInvalid = /\D/.test(text.replace(/-/g, ""));
    setStartDateError(hasInvalid ? newTrip.dateInvalidChars : "");
    setStartDate(formatDateInput(text));
  };

  const handleEndDateChange = (text: string) => {
    const hasInvalid = /\D/.test(text.replace(/-/g, ""));
    setEndDateError(hasInvalid ? newTrip.dateInvalidChars : "");
    setEndDate(formatDateInput(text));
  };

  const handleSelectTemplate = (id: string | null) => {
    setSelectedTemplateId(id);
    if (id !== previewedTemplateId) {
      setPreviewedTemplateId(null);
      setPreviewCategories([]);
    }
  };

  const handleNextFromForm = () => {
    if (!name.trim()) {
      showAlert(newTrip.errorTitle, newTrip.errorNameRequired);
      return;
    }
    if (!startDate || !endDate) {
      showAlert(newTrip.errorTitle, newTrip.errorDateRequired);
      return;
    }
    if (selectedTemplateId) {
      const selectedTemplate = templates?.find((t) => t.id === selectedTemplateId);
      if (previewedTemplateId !== selectedTemplateId) {
        const cats: CategoryInput[] = selectedTemplate
          ? selectedTemplate.categories.map((c) => ({
              categoryName: c.categoryName,
              allocatedAmount: c.allocatedAmount,
            }))
          : [];
        setPreviewCategories(cats);
        setPreviewedTemplateId(selectedTemplateId);
      }
      setStep("preview");
    } else {
      handleCreate([]);
    }
  };

  const handleRemoveCategory = (index: number) => {
    setPreviewCategories((prev) => prev.filter((_, i) => i !== index));
  };

  const handleBackToForm = () => {
    setStep("form");
  };

  const handleCreate = async (categories: CategoryInput[]) => {
    try {
      const validRates = exchangeRates.filter((r) => r.rate > 0);
      const validParticipants = participants.filter((p) => p.userName.trim().length > 0);
      const trip = await createTrip({
        data: {
          tripName: name.trim(),
          destination: destination.trim() || undefined,
          startDate,
          endDate,
          baseCurrency: currency,
          categories: categories.length > 0 ? categories : undefined,
          exchangeRates: validRates.length > 0 ? validRates : undefined,
          participants:
            validParticipants.length > 0
              ? validParticipants.map((p) => ({
                  userId: p.userId,
                  userName: p.userName,
                  role: p.role,
                  accommodationRate: p.accommodationRate,
                  levelNumber: p.levelNumber,
                  perDiemRate: p.perDiemRate,
                  isExternalGuest: p.isExternalGuest || p.userId === null,
                }))
              : undefined,
        },
      });
      if (validRates.length > 0) {
        try {
          const updatedUser = await updateUser({ data: { defaultExchangeRates: validRates } });
          queryClient.setQueryData(getGetCurrentUserQueryKey(), updatedUser);
          queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
        } catch {
          // Profile update is best-effort; don't block trip navigation on failure.
        }
      }
      queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
      router.replace(`/(home)/trip/${trip.id}` as never);
    } catch (_e) {
      showAlert(newTrip.errorTitle, newTrip.errorCreateFailed);
    }
  };

  const formatAmount = (amount: number) =>
    new Intl.NumberFormat("en-US").format(amount);

  const bottomPad = Math.max(insets.bottom, 16);

  if (step === "preview") {
    return (
      <KeyboardAvoidingView
        style={s.container}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <KeyboardAwareScrollViewCompat
          contentContainerStyle={[s.scrollContent, { paddingBottom: bottomPad + 80 }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.header}>
            <View style={s.badge}>
              <Text style={s.badgeText}>{newTrip.badge}</Text>
            </View>
            <Text style={s.appName}>{newTrip.appName}</Text>
            <Text style={s.screenTitle}>{newTrip.previewTitle}</Text>
            <Text style={s.screenSubtitle}>{newTrip.previewSubtitle}</Text>
          </View>

          {previewCategories.length === 0 ? (
            <View style={s.emptyState}>
              <Feather name="inbox" size={32} color={colors.mutedForeground} />
              <Text style={s.emptyText}>{newTrip.noCategories}</Text>
            </View>
          ) : (
            <View style={s.card}>
              <Text style={s.sectionTitle}>{newTrip.categoriesLabel(previewCategories.length)}</Text>
              <View style={{ gap: 12 }}>
                {previewCategories.map((cat, index) => (
                  <View key={index} style={s.categoryRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.categoryName}>{cat.categoryName}</Text>
                      <Text style={s.categoryAmount}>
                        {formatAmount(cat.allocatedAmount)} {currency}
                      </Text>
                    </View>
                    <PressableScale
                      style={s.removeBtn}
                      onPress={() => handleRemoveCategory(index)}
                      hitSlop={12}
                    >
                      <Feather name="x" size={16} color={colors.destructive} />
                    </PressableScale>
                  </View>
                ))}
              </View>
            </View>
          )}
        </KeyboardAwareScrollViewCompat>

        <View style={[s.footer, { paddingBottom: bottomPad }]}>
          <View style={s.buttonRow}>
            <PressableScale style={s.backBtn} onPress={handleBackToForm}>
              <Feather name="arrow-left" size={18} color={colors.foreground} />
              <Text style={s.backBtnText}>{newTrip.back}</Text>
            </PressableScale>

            <PressableScale
              style={[s.submitBtnFlex, isPending && s.disabled]}
              onPress={() => handleCreate(previewCategories)}
              disabled={isPending}
            >
              {isPending ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text style={s.submitText}>{newTrip.createTrip}</Text>
              )}
            </PressableScale>
          </View>
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={s.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[s.scrollContent, { paddingBottom: bottomPad + 80 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.header}>
          <View style={s.badge}>
            <Text style={s.badgeText}>{newTrip.badge}</Text>
          </View>
          <Text style={s.appName}>{newTrip.appName}</Text>
          <Text style={s.screenTitle}>{newTrip.formTitle}</Text>
          <Text style={s.screenSubtitle}>{newTrip.formSubtitle}</Text>
        </View>

        <View style={s.card}>
          <View style={s.inputContainer}>
            <Text style={s.label}>{newTrip.nameLabel}</Text>
            <TextInput
              style={s.input}
              value={name}
              onChangeText={setName}
              placeholder={newTrip.namePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              testID="new-trip-name"
            />
          </View>

          <View style={s.inputContainer}>
            <Text style={s.label}>{newTrip.destinationLabel}</Text>
            <TextInput
              style={s.input}
              value={destination}
              onChangeText={setDestination}
              placeholder={newTrip.destinationPlaceholder}
              placeholderTextColor={colors.mutedForeground}
            />
          </View>

          <View style={s.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.label}>{newTrip.startDateLabel}</Text>
              <TextInput
                style={[s.input, startDateError ? s.rateInputError : undefined]}
                value={startDate}
                onChangeText={handleStartDateChange}
                placeholder={newTrip.datePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                maxLength={10}
                testID="new-trip-start-date"
              />
              {startDateError ? (
                <Text style={s.rateError} testID="date-error-start">
                  {startDateError}
                </Text>
              ) : null}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.label}>{newTrip.endDateLabel}</Text>
              <TextInput
                style={[s.input, endDateError ? s.rateInputError : undefined]}
                value={endDate}
                onChangeText={handleEndDateChange}
                placeholder={newTrip.datePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                keyboardType="numeric"
                maxLength={10}
                testID="new-trip-end-date"
              />
              {endDateError ? (
                <Text style={s.rateError} testID="date-error-end">
                  {endDateError}
                </Text>
              ) : null}
            </View>
          </View>
        </View>

        <View style={s.card}>
          <Text style={s.sectionTitle}>{newTrip.currencyLabel}</Text>
          <View style={s.currencyGrid}>
            {BASE_CURRENCIES.map((c) => (
              <Pressable
                key={c}
                style={[s.currencyChip, currency === c && s.currencyChipActive]}
                onPress={() => setCurrency(c)}
              >
                <Text style={[s.currencyText, currency === c && s.currencyTextActive]}>
                  {c}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={{ marginTop: 24 }}>
            <Text style={s.sectionTitle}>{newTrip.exchangeRatesLabel}</Text>
            <Text style={s.hint}>{newTrip.exchangeRatesHint}</Text>
            <View style={{ gap: 12, marginTop: 12 }}>
              {exchangeRates.map((rate, index) => (
                <View key={`${rate.currency}-${index}`}>
                  <View style={s.rateRow} testID={`rate-row-${rate.currency}`}>
                    <Pressable
                      style={({ pressed }) => [
                        s.rateCurrencyBadge,
                        pressed && { opacity: 0.7 },
                      ]}
                      onPress={() => handleOpenCurrencyPicker(index)}
                      hitSlop={4}
                      accessibilityRole="button"
                      accessibilityLabel={`${newTrip.selectCurrency}: ${rate.currency}`}
                    >
                      <Text style={s.rateCurrencyText}>{rate.currency}</Text>
                      <Feather name="chevron-down" size={14} color={colors.foreground} />
                    </Pressable>

                    <TextInput
                      style={[s.rateInput, rateErrors[index] ? s.rateInputError : undefined]}
                      value={rawRateStrings[index]}
                      onChangeText={(text) => handleRateChange(index, text)}
                      placeholder={newTrip.ratePlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="numeric"
                      testID={`rate-input-${rate.currency}`}
                    />

                    <Pressable
                      style={({ pressed }) => [
                        s.rateRemoveBtn,
                        pressed && { opacity: 0.7 },
                      ]}
                      onPress={() => handleRemoveRate(index)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={newTrip.removeRate}
                      testID={`rate-remove-${rate.currency}`}
                    >
                      <Feather name="x" size={16} color={colors.destructive} />
                    </Pressable>
                  </View>
                  {rateErrors[index] ? (
                    <Text style={s.rateError} testID={`rate-error-${rate.currency}`}>
                      {rateErrors[index]}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>

            {availableCurrencies.length > 0 && (
              <PressableScale style={s.addRateBtn} onPress={handleAddRate} testID="add-rate-btn">
                <Feather name="plus" size={16} color={colors.primaryText} />
                <Text style={s.addRateBtnText}>{newTrip.addRate}</Text>
              </PressableScale>
            )}
          </View>
        </View>

        <View style={s.card}>
          <Text style={s.sectionTitle}>{newTrip.templateLabel}</Text>
          <View style={{ gap: 12 }}>
            <Pressable
              style={[s.templateChip, selectedTemplateId === null && s.templateChipActive]}
              onPress={() => handleSelectTemplate(null)}
            >
              <Text style={[s.templateText, selectedTemplateId === null && s.templateTextActive]}>
                {newTrip.noTemplate}
              </Text>
              {selectedTemplateId === null && (
                <Feather name="check" size={16} color={colors.primaryText} />
              )}
            </Pressable>

            {templates?.map((t) => (
              <Pressable
                key={t.id}
                style={[s.templateChip, selectedTemplateId === t.id && s.templateChipActive]}
                onPress={() => handleSelectTemplate(t.id)}
              >
                <View style={{ flex: 1, paddingRight: 16 }}>
                  <Text style={[s.templateText, selectedTemplateId === t.id && s.templateTextActive]}>
                    {t.name}
                  </Text>
                  {t.description ? (
                    <Text style={s.templateDesc}>{t.description}</Text>
                  ) : null}
                  {(previewedTemplateId === t.id ? previewCategories.length : t.categories.length) > 0 ? (
                    <Text style={s.templateCategoryCount}>
                      {newTrip.templateCategoryCount(previewedTemplateId === t.id ? previewCategories.length : t.categories.length)}
                    </Text>
                  ) : null}
                </View>
                {selectedTemplateId === t.id && (
                  <Feather name="check" size={16} color={colors.primaryText} />
                )}
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.card}>
          <View style={s.participantHeader}>
            <Text style={s.sectionTitle}>{newTrip.participantsLabel}</Text>
            {participants.length > 0 && (
              <View style={s.participantBadgeCount}>
                <Text style={s.participantCount} testID="participant-count">
                  {participants.length}
                </Text>
              </View>
            )}
          </View>
          <Text style={s.hint}>{newTrip.participantsHint}</Text>

          {participants.length > 0 && (
            <View style={{ gap: 16, marginTop: 16 }}>
              {participants.map((p, index) => (
                <View key={p.key} style={s.participantRow} testID={`participant-row-${index}`}>
                  <View style={s.participantTopRow}>
                    <Text style={s.participantIndex}>{index + 1}.</Text>
                    <Pressable
                      style={({ pressed }) => [
                        s.participantSelect,
                        pressed && { opacity: 0.7 },
                      ]}
                      onPress={() => handleOpenTravelerPicker(index)}
                      testID={`participant-select-${index}`}
                    >
                      <Text
                        style={[
                          s.participantSelectText,
                          !p.userName && !p.isExternalGuest && { color: colors.mutedForeground },
                        ]}
                        numberOfLines={1}
                      >
                        {p.isExternalGuest
                          ? newTrip.externalGuestOption
                          : p.userName || newTrip.selectTraveler}
                      </Text>
                      <Feather name="chevron-down" size={14} color={colors.mutedForeground} />
                    </Pressable>
                    <PressableScale
                      style={s.rateRemoveBtn}
                      onPress={() => handleRemoveParticipant(index)}
                      hitSlop={8}
                      testID={`participant-remove-${index}`}
                    >
                      <Feather name="x" size={16} color={colors.destructive} />
                    </PressableScale>
                  </View>

                  {p.isExternalGuest && (
                    <View style={s.participantGuestBlock}>
                      <TextInput
                        style={s.input}
                        value={p.userName}
                        onChangeText={(txt) => updateParticipant(index, { userName: txt })}
                        placeholder={newTrip.guestNamePlaceholder}
                        placeholderTextColor={colors.mutedForeground}
                        testID={`participant-guest-name-${index}`}
                      />
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                        <Text style={s.labelGuest}>{newTrip.equivalentLevel}</Text>
                        <Pressable
                          style={({ pressed }) => [
                            s.participantLevelBtn,
                            pressed && { opacity: 0.7 },
                          ]}
                          onPress={() => handleOpenLevelPicker(index)}
                          testID={`participant-guest-level-${index}`}
                        >
                          <Text
                            style={[
                              s.participantLevelBtnText,
                              p.levelNumber === null && { color: colors.mutedForeground },
                            ]}
                          >
                            {p.levelNumber !== null
                              ? newTrip.levelBadge(p.levelNumber)
                              : newTrip.selectLevel}
                          </Text>
                          <Feather name="chevron-down" size={14} color={colors.mutedForeground} />
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {(p.perDiemRate > 0 || p.accommodationRate > 0) && (
                    <Text style={s.participantRateText}>
                      {newTrip.participantRate(
                        formatAmount(p.perDiemRate),
                        formatAmount(p.accommodationRate),
                      )}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          )}

          <PressableScale
            style={s.addParticipantBtn}
            onPress={handleAddParticipant}
            testID="participant-add"
          >
            <Feather name="plus" size={16} color={colors.primaryText} />
            <Text style={s.addParticipantBtnText}>{newTrip.addParticipant}</Text>
          </PressableScale>
        </View>

      </KeyboardAwareScrollViewCompat>

      <View style={[s.footer, { paddingBottom: bottomPad }]}>
        <PressableScale
          style={[s.submitBtn, (!name || isPending) && s.disabled]}
          onPress={handleNextFromForm}
          disabled={!name || isPending}
          testID="new-trip-submit"
        >
          {isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : selectedTemplateId ? (
            <View style={s.nextBtnInner}>
              <Text style={s.submitText}>{newTrip.viewCategories}</Text>
              <Feather name="arrow-right" size={16} color={colors.primaryForeground} style={{ marginLeft: 6 }} />
            </View>
          ) : (
            <Text style={s.submitText}>{newTrip.createTrip}</Text>
          )}
        </PressableScale>
      </View>

      {pickerRowIndex !== null && (
        <AndroidActionSheet
          visible={androidPickerVisible}
          title={newTrip.selectCurrency}
          options={[
            ...currenciesForRow(pickerRowIndex),
            newTrip.cancel,
          ]}
          cancelButtonIndex={currenciesForRow(pickerRowIndex).length}
          onPress={(buttonIndex) => {
            const opts = currenciesForRow(pickerRowIndex!);
            setAndroidPickerVisible(false);
            if (buttonIndex < opts.length) {
              handleChangeCurrency(pickerRowIndex!, opts[buttonIndex]);
            }
            setPickerRowIndex(null);
          }}
        />
      )}

      {participantPickerIndex !== null && (
        <AndroidActionSheet
          visible={participantPickerVisible}
          title={newTrip.selectTraveler}
          options={[...travelerOptions(), newTrip.cancel]}
          cancelButtonIndex={travelerOptions().length}
          onPress={(buttonIndex) => {
            setParticipantPickerVisible(false);
            if (buttonIndex < travelerOptions().length) {
              applyTravelerChoice(participantPickerIndex!, buttonIndex);
            }
            setParticipantPickerIndex(null);
          }}
        />
      )}

      {levelPickerIndex !== null && (
        <AndroidActionSheet
          visible={levelPickerVisible}
          title={newTrip.selectLevel}
          options={[
            ...employeeLevels.map((l) => newTrip.levelOption(l.levelNumber, l.levelName)),
            newTrip.cancel,
          ]}
          cancelButtonIndex={employeeLevels.length}
          onPress={(buttonIndex) => {
            setLevelPickerVisible(false);
            if (buttonIndex < employeeLevels.length) {
              applyGuestLevelChoice(levelPickerIndex!, buttonIndex);
            }
            setLevelPickerIndex(null);
          }}
        />
      )}
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      padding: 16,
    },
    header: {
      alignItems: "center",
      marginBottom: 32,
      marginTop: 16,
    },
    badge: {
      width: 64,
      height: 64,
      backgroundColor: colors.primary,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 16,
    },
    badgeText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 24,
      color: colors.primaryForeground,
    },
    appName: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      marginBottom: 8,
    },
    screenTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 28,
      color: colors.foreground,
      marginBottom: 8,
      textAlign: "center",
    },
    screenSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.mutedForeground,
      textAlign: "center",
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 20,
      marginBottom: 16,
      borderWidth: 1,
      borderColor: colors.border,
    },
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
      marginBottom: 16,
    },
    inputContainer: {
      marginBottom: 20,
    },
    row: {
      flexDirection: "row",
      gap: 12,
    },
    label: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
      marginBottom: 8,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    input: {
      height: 48,
      backgroundColor: colors.input,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 16,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 16,
    },
    currencyGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
    },
    currencyChip: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    currencyChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    currencyText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    currencyTextActive: {
      color: colors.primaryForeground,
    },
    templateChip: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 16,
      borderRadius: 16,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
    },
    templateChipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primary + "0A", // subtle highlight
    },
    templateText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
    },
    templateTextActive: {
      color: colors.primaryText,
    },
    templateDesc: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 4,
    },
    templateCategoryCount: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 4,
    },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 16,
      backgroundColor: colors.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
    },
    submitBtn: {
      height: 56,
      backgroundColor: colors.primary,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    submitBtnFlex: {
      flex: 1,
      height: 56,
      backgroundColor: colors.primary,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    submitText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    nextBtnInner: {
      flexDirection: "row",
      alignItems: "center",
    },
    disabled: {
      opacity: 0.5,
    },
    categoryRow: {
      flexDirection: "row",
      alignItems: "center",
      padding: 16,
      borderRadius: 16,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
    },
    categoryName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
    },
    categoryAmount: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 4,
    },
    removeBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.destructive + "18",
      alignItems: "center",
      justifyContent: "center",
      marginLeft: 12,
    },
    emptyState: {
      alignItems: "center",
      paddingVertical: 48,
      gap: 16,
    },
    emptyText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.mutedForeground,
    },
    hint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      marginBottom: 8,
    },
    rateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    rateCurrencyBadge: {
      height: 48,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      minWidth: 80,
    },
    rateCurrencyText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    rateInput: {
      flex: 1,
      height: 48,
      backgroundColor: colors.input,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
    },
    rateRemoveBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.destructive + "18",
      alignItems: "center",
      justifyContent: "center",
    },
    participantHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    participantBadgeCount: {
      backgroundColor: colors.primary + "20",
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
      marginBottom: 16,
    },
    participantCount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryText,
    },
    participantRow: {
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 16,
      gap: 12,
    },
    participantTopRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    participantIndex: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.mutedForeground,
      width: 20,
      textAlign: "right",
    },
    participantSelect: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      backgroundColor: colors.input,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 16,
      height: 48,
    },
    participantSelectText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
      flex: 1,
      minWidth: 0,
    },
    participantGuestBlock: {
      marginLeft: 32,
      gap: 12,
    },
    labelGuest: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    participantLevelBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      backgroundColor: colors.input,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 16,
      height: 48,
    },
    participantLevelBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    participantRateText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginLeft: 32,
      marginTop: 4,
    },
    addParticipantBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 20,
      height: 48,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      borderStyle: "dashed",
      backgroundColor: colors.background,
    },
    addParticipantBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
    },
    addRateBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 16,
      height: 48,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      borderStyle: "dashed",
      backgroundColor: colors.background,
    },
    addRateBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
    },
    rateInputError: {
      borderColor: colors.destructive,
    },
    rateError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.destructive,
      marginTop: 4,
      marginLeft: 92,
    },
    buttonRow: {
      flexDirection: "row",
      gap: 12,
    },
    backBtn: {
      height: 56,
      paddingHorizontal: 20,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    backBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
    },
  });
}
