import {
  useCreateTrip,
  useListTemplates,
  getListTripsQueryKey,
} from "@workspace/api-client-react";
import type { CategoryInput } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import {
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
import { showAlert } from "@/utils/alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";

const CURRENCIES = ["LAK", "USD", "THB", "EUR", "CNY", "KRW", "JPY", "VND", "SGD"];

export default function NewTripScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: templates } = useListTemplates();
  const { mutateAsync: createTrip, isPending } = useCreateTrip();

  const [name, setName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);

  const s = makeStyles(colors);
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const formatDateInput = (text: string) => {
    const clean = text.replace(/\D/g, "");
    if (clean.length <= 4) return clean;
    if (clean.length <= 6) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      showAlert("ຂໍ້ຜິດພາດ", "ກະລຸນາໃສ່ຊື່ການເດີນທາງ");
      return;
    }
    if (!startDate || !endDate) {
      showAlert("ຂໍ້ຜິດພາດ", "ກະລຸນາໃສ່ວັນທີ");
      return;
    }
    try {
      const selectedTemplate = templates?.find((t) => t.id === selectedTemplateId);
      const templateCategories: CategoryInput[] = selectedTemplate
        ? selectedTemplate.categories.map((c) => ({
            categoryName: c.categoryName,
            allocatedAmount: c.allocatedAmount,
          }))
        : [];

      const trip = await createTrip({
        data: {
          tripName: name.trim(),
          destination: destination.trim() || undefined,
          startDate,
          endDate,
          baseCurrency: currency,
          categories: templateCategories.length > 0 ? templateCategories : undefined,
        },
      });
      queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
      router.replace(`/(home)/trip/${trip.id}` as never);
    } catch (_e) {
      showAlert("ຂໍ້ຜິດພາດ", "ບໍ່ສາມາດສ້າງການເດີນທາງໄດ້");
    }
  };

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
            <Text style={s.badgeText}>MT</Text>
          </View>
          <Text style={s.appName}>Magic Expense</Text>
          <Text style={s.screenTitle}>ການເດີນທາງໃໝ່</Text>
          <Text style={s.screenSubtitle}>ກະລຸນາໃສ່ລາຍລະອຽດການເດີນທາງ</Text>
        </View>

        <View style={s.section}>
          <Text style={s.label}>ຊື່ການເດີນທາງ *</Text>
          <TextInput
            style={s.input}
            value={name}
            onChangeText={setName}
            placeholder="ຊື່ການເດີນທາງ"
            placeholderTextColor={colors.mutedForeground}
          />
        </View>

        <View style={s.section}>
          <Text style={s.label}>ປາຍທາງ</Text>
          <TextInput
            style={s.input}
            value={destination}
            onChangeText={setDestination}
            placeholder="ເຊັ່ນ: ວຽງຈັນ, ສິງກະໂປ"
            placeholderTextColor={colors.mutedForeground}
          />
        </View>

        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>ວັນທີເລີ່ມ *</Text>
            <TextInput
              style={s.input}
              value={startDate}
              onChangeText={(t) => setStartDate(formatDateInput(t))}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="numeric"
              maxLength={10}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>ວັນທີສິ້ນສຸດ *</Text>
            <TextInput
              style={s.input}
              value={endDate}
              onChangeText={(t) => setEndDate(formatDateInput(t))}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="numeric"
              maxLength={10}
            />
          </View>
        </View>

        <View style={s.section}>
          <Text style={s.label}>ສະກຸນເງິນຫຼັກ</Text>
          <View style={s.currencyGrid}>
            {CURRENCIES.map((c) => (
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

        {templates && templates.length > 0 && (
          <View style={s.section}>
            <Text style={s.label}>ແບບຟອມ (ທາງເລືອກ)</Text>
            <View style={{ gap: 8 }}>
              <Pressable
                style={[s.templateChip, selectedTemplateId === null && s.templateChipActive]}
                onPress={() => setSelectedTemplateId(null)}
              >
                <Text style={[s.templateText, selectedTemplateId === null && s.templateTextActive]}>
                  ບໍ່ໃຊ້ແບບຟອມ
                </Text>
              </Pressable>
              {templates.map((t) => (
                <Pressable
                  key={t.id}
                  style={[s.templateChip, selectedTemplateId === t.id && s.templateChipActive]}
                  onPress={() => setSelectedTemplateId(t.id)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[s.templateText, selectedTemplateId === t.id && s.templateTextActive]}>
                      {t.name}
                    </Text>
                    {t.description ? (
                      <Text style={s.templateDesc}>{t.description}</Text>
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
          onPress={handleCreate}
          disabled={!name || isPending}
        >
          {isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={s.submitText}>ສ້າງການເດີນທາງ</Text>
          )}
        </Pressable>
      </ScrollView>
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
    submitBtn: {
      height: 52,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 8,
    },
    submitText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    disabled: { opacity: 0.5 },
  });
}
