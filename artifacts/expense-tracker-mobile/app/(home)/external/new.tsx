import {
  useCreateExternalTrip,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import React, { useRef, useState } from "react";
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

interface ActivityRow {
  name: string;
  plannedAmount: string;
}

const DESTINATION_LIST = [
  { label: "ກຳປູເຈຍ (Cambodia)", code: "KH", emoji: "🇰🇭" },
  { label: "ໄທ (Thailand)", code: "TH", emoji: "🇹🇭" },
  { label: "ຫວຽດນາມ (Vietnam)", code: "VN", emoji: "🇻🇳" },
  { label: "ມຽນມາ (Myanmar)", code: "MM", emoji: "🇲🇲" },
  { label: "ຈີນ/ຮົງກົງ (China/HK)", code: "CN", emoji: "🇨🇳" },
  { label: "ມາເລເຊຍ/ອິນໂດ (Malaysia/Indonesia)", code: "MY", emoji: "🇲🇾" },
  { label: "ສິງກະໂປ (Singapore)", code: "SG", emoji: "🇸🇬" },
  { label: "ອິນເດຍ (India)", code: "IN", emoji: "🇮🇳" },
  { label: "ຍີ່ປຸ່ນ (Japan)", code: "JP", emoji: "🇯🇵" },
  { label: "ເກົາຫຼີໃຕ້ (South Korea)", code: "KR", emoji: "🇰🇷" },
  { label: "ອາເມລິກາ (America)", code: "US", emoji: "🇺🇸" },
  { label: "ອົດສະຕຣາລີ/NZ (Australia/NZ)", code: "AU", emoji: "🇦🇺" },
  { label: "ຢູໂລບ (Europe)", code: "EU", emoji: "🇪🇺" },
  { label: "ລັດເຊຍ (Russia)", code: "RU", emoji: "🇷🇺" },
  { label: "ອັງກິດ (United Kingdom)", code: "GB", emoji: "🇬🇧" },
  { label: "ສະຫະລັດອາລັບເອມິເລດ (UAE)", code: "AE", emoji: "🇦🇪" },
] as const;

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

  const flagOpacity = useRef(new Animated.Value(0)).current;

  const selectedDest = DESTINATION_LIST.find((d) => d.label === destination) ?? null;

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

  function addActivity() {
    setActivities((prev) => [...prev, { name: "", plannedAmount: "" }]);
  }

  function removeActivity(i: number) {
    setActivities((prev) => prev.filter((_, idx) => idx !== i));
  }

  function focusRow(i: number) {
    requestAnimationFrame(() => nameInputs.current[i]?.focus());
  }

  function applySuggestion(key: string, label: string) {
    if (key === "other") {
      setActivities((prev) => {
        focusRow(prev.length);
        return [...prev, { name: "", plannedAmount: "" }];
      });
      return;
    }
    const existingIdx = activities.findIndex((a) => a.name.trim() === label);
    if (existingIdx >= 0) {
      focusRow(existingIdx);
      return;
    }
    const emptyIdx = activities.findIndex((a) => a.name.trim() === "");
    if (emptyIdx >= 0) {
      updateActivity(emptyIdx, { name: label });
      focusRow(emptyIdx);
    } else {
      setActivities((prev) => {
        focusRow(prev.length);
        return [...prev, { name: label, plannedAmount: "" }];
      });
    }
  }

  async function handleSubmit() {
    if (!tripName.trim()) {
      showAlert(t.errorTitle, t.errorNameRequired);
      return;
    }
    if (!startDate || !endDate) {
      showAlert(t.errorTitle, t.errorDateRequired);
      return;
    }
    const cleanActivities = activities
      .filter((a) => a.name.trim().length > 0)
      .map((a) => ({
        name: a.name.trim(),
        plannedAmount:
          a.plannedAmount.trim() === ""
            ? null
            : Number(a.plannedAmount.replace(/,/g, "")),
      }));

    try {
      const res = await createTrip({
        data: {
          tripName: tripName.trim(),
          destination: destination.trim() || null,
          startDate,
          endDate,
          activities: cleanActivities,
        },
      });
      await queryClient.invalidateQueries({
        queryKey: getListExternalTripsQueryKey(),
      });
      router.replace(`/(home)/external/${res.id}` as never);
    } catch {
      showAlert(t.errorTitle, t.errorCreateFailed);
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
        </View>

        <View style={s.card}>
          <View style={s.activityHeader}>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{t.activitiesTitle}</Text>
              <Text style={s.cardSubtitle}>{t.activitiesSubtitle}</Text>
            </View>
            <Pressable
              style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.7 }]}
              onPress={addActivity}
              testID="external-add-activity-row"
            >
              <Feather name="plus" size={16} color={colors.primary} />
              <Text style={s.addBtnText}>{t.addActivity}</Text>
            </Pressable>
          </View>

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
