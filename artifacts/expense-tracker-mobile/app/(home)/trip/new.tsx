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
  ScrollView,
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

const DEFAULT_USD_RATE = 22000;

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

  const { data: employeeList = [], isLoading: empLoading } = useQuery<EmployeeOption[]>({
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
    setExchangeRates((prev) =>
      prev.map((r, i) => (i === rowIndex ? { ...r, currency: newCurrency } : r)),
    );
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
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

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

  if (step === "preview") {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: colors.background }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[s.scroll, { paddingBottom: bottomPad + 32 }]}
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
            <View style={s.section}>
              <Text style={s.label}>{newTrip.categoriesLabel(previewCategories.length)}</Text>
              <View style={{ gap: 8 }}>
                {previewCategories.map((cat, index) => (
                  <View key={index} style={s.categoryRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.categoryName}>{cat.categoryName}</Text>
                      <Text style={s.categoryAmount}>
                        {formatAmount(cat.allocatedAmount)} {currency}
                      </Text>
                    </View>
                    <Pressable
                      style={({ pressed }) => [
                        s.removeBtn,
                        pressed && { opacity: 0.6 },
                      ]}
                      onPress={() => handleRemoveCategory(index)}
                      hitSlop={8}
                    >
                      <Feather name="x" size={16} color={colors.destructive} />
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          )}

          <View style={s.buttonRow}>
            <Pressable
              style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.8 }]}
              onPress={handleBackToForm}
            >
              <Feather name="arrow-left" size={16} color={colors.foreground} />
              <Text style={s.backBtnText}>{newTrip.back}</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                s.submitBtnFlex,
                isPending && s.disabled,
                pressed && { opacity: 0.85 },
              ]}
              onPress={() => handleCreate(previewCategories)}
              disabled={isPending}
            >
              {isPending ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text style={s.submitText}>{newTrip.createTrip}</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[s.scroll, { paddingBottom: bottomPad + 32 }]}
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

        <View style={s.section}>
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

        <View style={s.section}>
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

        <View style={s.section}>
          <Text style={s.label}>{newTrip.currencyLabel}</Text>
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
        </View>

        <View style={s.section}>
          <Text style={s.label}>{newTrip.exchangeRatesLabel}</Text>
          <Text style={s.hint}>{newTrip.exchangeRatesHint}</Text>
          <View style={{ gap: 8, marginTop: 8 }}>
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
                    <Feather name="chevron-down" size={10} color={colors.mutedForeground} />
                  </Pressable>
                  <TextInput
                    style={[s.rateInput, rateErrors[index] ? s.rateInputError : undefined]}
                    value={rawRateStrings[index] ?? ""}
                    onChangeText={(t) => handleRateChange(index, t)}
                    placeholder={newTrip.ratePlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="numeric"
                    testID={`rate-input-${rate.currency}`}
                  />
                  <Pressable
                    style={({ pressed }) => [s.rateRemoveBtn, pressed && { opacity: 0.6 }]}
                    onPress={() => handleRemoveRate(index)}
                    hitSlop={8}
                    testID={`rate-remove-${rate.currency}`}
                  >
                    <Feather name="x" size={14} color={colors.destructive} />
                  </Pressable>
                </View>
                {rateErrors[index] ? (
                  <Text
                    style={s.rateError}
                    testID={`rate-error-${rate.currency}`}
                  >
                    {rateErrors[index]}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
          {availableCurrencies.length > 0 && (
            <Pressable
              style={({ pressed }) => [s.addRateBtn, pressed && { opacity: 0.7 }]}
              onPress={handleAddRate}
              testID="add-rate-btn"
            >
              <Feather name="plus" size={14} color={colors.primary} />
              <Text style={s.addRateBtnText}>{newTrip.addRate}</Text>
            </Pressable>
          )}
        </View>

        <View style={s.section}>
          <View style={s.participantHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.label}>{newTrip.participantsLabel}</Text>
              <Text style={s.hint}>{newTrip.participantsHint}</Text>
            </View>
            <Text style={s.participantCount} testID="participant-count">
              {participants.length}
            </Text>
          </View>
          <View style={{ gap: 10, marginTop: 8 }}>
            {participants.map((p, index) => (
              <View key={p.key} style={s.participantRow} testID={`participant-row-${index}`}>
                <View style={s.participantTopRow}>
                  <Text style={s.participantIndex}>{index + 1}.</Text>
                  <Pressable
                    style={({ pressed }) => [s.participantSelect, pressed && { opacity: 0.7 }]}
                    onPress={() => handleOpenTravelerPicker(index)}
                    disabled={empLoading}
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
                  <Pressable
                    style={({ pressed }) => [s.rateRemoveBtn, pressed && { opacity: 0.6 }]}
                    onPress={() => handleRemoveParticipant(index)}
                    hitSlop={8}
                    testID={`participant-remove-${index}`}
                  >
                    <Feather name="x" size={14} color={colors.destructive} />
                  </Pressable>
                </View>

                {p.isExternalGuest && (
                  <View style={s.participantGuestBlock}>
                    <TextInput
                      style={s.input}
                      value={p.userName}
                      onChangeText={(text) => updateParticipant(index, { userName: text })}
                      placeholder={newTrip.guestNamePlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      testID={`participant-guest-name-${index}`}
                    />
                    <Pressable
                      style={({ pressed }) => [s.participantLevelBtn, pressed && { opacity: 0.7 }]}
                      onPress={() => handleOpenLevelPicker(index)}
                      testID={`participant-guest-level-${index}`}
                    >
                      <Text style={s.participantLevelBtnText}>
                        {p.levelNumber !== null
                          ? newTrip.levelBadge(p.levelNumber)
                          : `${newTrip.equivalentLevel}: ${newTrip.selectLevel}`}
                      </Text>
                      <Feather name="chevron-down" size={12} color={colors.mutedForeground} />
                    </Pressable>
                  </View>
                )}

                {(p.userId !== null || (p.isExternalGuest && p.levelNumber !== null)) &&
                  p.perDiemRate > 0 && (
                    <Text style={s.participantRate}>
                      {p.levelNumber !== null ? `${newTrip.levelBadge(p.levelNumber)} · ` : ""}
                      {newTrip.participantRate(
                        p.perDiemRate.toLocaleString(),
                        p.accommodationRate.toLocaleString(),
                      )}
                    </Text>
                  )}
              </View>
            ))}
          </View>
          {participants.length < 20 && (
            <Pressable
              style={({ pressed }) => [s.addRateBtn, pressed && { opacity: 0.7 }]}
              onPress={handleAddParticipant}
              testID="participant-add"
            >
              <Feather name="plus" size={14} color={colors.primary} />
              <Text style={s.addRateBtnText}>{newTrip.addParticipant}</Text>
            </Pressable>
          )}
        </View>

        {templates && templates.length > 0 && (
          <View style={s.section}>
            <Text style={s.label}>{newTrip.templateLabel}</Text>
            <View style={{ gap: 8 }}>
              <Pressable
                style={[s.templateChip, selectedTemplateId === null && s.templateChipActive]}
                onPress={() => handleSelectTemplate(null)}
              >
                <Text style={[s.templateText, selectedTemplateId === null && s.templateTextActive]}>
                  {newTrip.noTemplate}
                </Text>
              </Pressable>
              {templates.map((t) => (
                <Pressable
                  key={t.id}
                  style={[s.templateChip, selectedTemplateId === t.id && s.templateChipActive]}
                  onPress={() => handleSelectTemplate(t.id)}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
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
                    <Feather name="check" size={16} color={colors.primary} />
                  )}
                </Pressable>
              ))}
            </View>
          </View>
        )}

        <Pressable
          style={({ pressed }) => [
            s.submitBtn,
            (!name || isPending) && s.disabled,
            pressed && { opacity: 0.85 },
          ]}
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
        </Pressable>
      </ScrollView>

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
    scroll: { padding: 20 },
    header: { alignItems: "center", marginBottom: 32, marginTop: 8 },
    badge: {
      width: 64,
      height: 64,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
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
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
    },
    section: { marginBottom: 20 },
    row: { flexDirection: "row", gap: 12, marginBottom: 20 },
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
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
    },
    currencyGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    currencyChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    currencyChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    currencyText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    currencyTextActive: { color: colors.primaryForeground },
    templateChip: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 12,
      borderRadius: colors.radius,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
    },
    templateChipActive: { borderColor: colors.primary },
    templateText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    templateTextActive: { color: colors.primary },
    templateDesc: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    templateCategoryCount: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    submitBtn: {
      height: 52,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 8,
    },
    submitBtnFlex: {
      flex: 1,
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
    nextBtnInner: {
      flexDirection: "row",
      alignItems: "center",
    },
    disabled: { opacity: 0.5 },
    categoryRow: {
      flexDirection: "row",
      alignItems: "center",
      padding: 14,
      borderRadius: colors.radius,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
    },
    categoryName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    categoryAmount: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    removeBtn: {
      width: 32,
      height: 32,
      borderRadius: colors.radius / 2,
      backgroundColor: colors.destructive + "18",
      alignItems: "center",
      justifyContent: "center",
      marginLeft: 8,
    },
    emptyState: {
      alignItems: "center",
      paddingVertical: 40,
      gap: 12,
    },
    emptyText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    hint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 4,
    },
    rateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    rateCurrencyBadge: {
      height: 40,
      paddingHorizontal: 8,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
    },
    rateCurrencyText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.foreground,
    },
    rateInput: {
      flex: 1,
      height: 40,
      backgroundColor: colors.input,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
    },
    rateRemoveBtn: {
      width: 32,
      height: 32,
      borderRadius: colors.radius / 2,
      backgroundColor: colors.destructive + "18",
      alignItems: "center",
      justifyContent: "center",
    },
    participantHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
    participantCount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      minWidth: 24,
      textAlign: "center",
    },
    participantRow: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radius,
      padding: 10,
      gap: 8,
    },
    participantTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    participantIndex: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      width: 18,
      textAlign: "right",
    },
    participantSelect: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    participantSelectText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.foreground,
      flex: 1,
      minWidth: 0,
    },
    participantGuestBlock: { marginLeft: 26, gap: 8 },
    participantLevelBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    participantLevelBtnText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.foreground,
    },
    participantRate: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginLeft: 26,
    },
    addRateBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 10,
      alignSelf: "flex-start",
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    addRateBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.primary,
    },
    rateInputError: {
      borderColor: colors.destructive,
    },
    rateError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.destructive,
      marginTop: 3,
      marginLeft: 64,
    },
    buttonRow: {
      flexDirection: "row",
      gap: 12,
      marginTop: 8,
    },
    backBtn: {
      height: 52,
      paddingHorizontal: 16,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    backBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
    },
  });
}
