import {
  useCreateExchangeLog,
  useUpdateExchangeLog,
  getListExchangeLogsQueryKey,
} from "@workspace/api-client-react";
import type { ExchangeLog } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState, useEffect } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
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

function todayString() {
  return new Date().toISOString().split("T")[0];
}

interface Props {
  visible: boolean;
  tripId: number;
  onClose: () => void;
  log?: ExchangeLog;
}

export function ExchangeLogSheet({ visible, tripId, onClose, log }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const isEditMode = log != null;

  const { mutateAsync: createLog, isPending: isCreating } = useCreateExchangeLog();
  const { mutateAsync: updateLog, isPending: isUpdating } = useUpdateExchangeLog();
  const isSubmitting = isCreating || isUpdating;

  const [exchangeDate, setExchangeDate] = useState(log?.exchangeDate ?? todayString());
  const [fromCurrency, setFromCurrency] = useState(log?.fromCurrency ?? "USD");
  const [fromAmount, setFromAmount] = useState(log ? String(log.fromAmount) : "");
  const [toCurrency, setToCurrency] = useState(log?.toCurrency ?? "LAK");
  const [toAmount, setToAmount] = useState(log ? String(log.toAmount) : "");
  const [exchangeRate, setExchangeRate] = useState(log ? String(log.exchangeRate) : "");
  const [notes, setNotes] = useState(log?.notes ?? "");
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  useEffect(() => {
    if (log) {
      setExchangeDate(log.exchangeDate);
      setFromCurrency(log.fromCurrency);
      setFromAmount(String(log.fromAmount));
      setToCurrency(log.toCurrency);
      setToAmount(String(log.toAmount));
      setExchangeRate(String(log.exchangeRate));
      setNotes(log.notes ?? "");
    }
  }, [log]);

  function deriveRate(from: string, to: string): string {
    const f = parseFloat(from);
    const t = parseFloat(to);
    if (!isNaN(f) && !isNaN(t) && f > 0 && t >= 0) {
      return (t / f).toFixed(6);
    }
    return "";
  }

  const reset = () => {
    setExchangeDate(todayString());
    setFromCurrency("USD");
    setFromAmount("");
    setToCurrency("LAK");
    setToAmount("");
    setExchangeRate("");
    setNotes("");
    setFocusedField(null);
  };

  const handleClose = () => {
    if (!isEditMode) reset();
    onClose();
  };

  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const handleSubmit = async () => {
    const fAmt = Number(fromAmount);
    const tAmt = Number(toAmount);

    if (!fromAmount || isNaN(fAmt) || fAmt <= 0) {
      showAlert("ຂໍ້ຜິດພາດ", "ກະລຸນາໃສ່ຈຳນວນທີ່ຈ່າຍ");
      return;
    }
    if (!toAmount || isNaN(tAmt) || tAmt <= 0) {
      showAlert("ຂໍ້ຜິດພາດ", "ກະລຸນາໃສ່ຈຳນວນທີ່ໄດ້ຮັບ");
      return;
    }
    if (fromCurrency === toCurrency) {
      showAlert("ຂໍ້ຜິດພາດ", "ສະກຸນເງິນຕ້ອງຕ່າງກັນ");
      return;
    }

    const computedRate = fAmt > 0 ? tAmt / fAmt : 0;
    const rateValue =
      exchangeRate && !isNaN(Number(exchangeRate)) && Number(exchangeRate) > 0
        ? Number(exchangeRate)
        : computedRate;

    try {
      if (isEditMode && log) {
        await updateLog({
          tripId,
          logId: log.id,
          data: {
            exchangeDate,
            fromCurrency,
            fromAmount: fAmt,
            toCurrency,
            toAmount: tAmt,
            exchangeRate: rateValue,
            notes: notes.trim() || null,
          },
        });
      } else {
        await createLog({
          tripId,
          data: {
            exchangeDate,
            fromCurrency,
            fromAmount: fAmt,
            toCurrency,
            toAmount: tAmt,
            exchangeRate: rateValue,
            notes: notes.trim() || null,
          },
        });
      }

      queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });

      if (!isEditMode) reset();
      onClose();
    } catch {
      showAlert(
        "ຂໍ້ຜິດພາດ",
        isEditMode ? "ບໍ່ສາມາດແກ້ໄຂການແລກເງິນໄດ້" : "ບໍ່ສາມາດບັນທຶກການແລກເງິນໄດ້"
      );
    }
  };

  const formatDateInput = (text: string) => {
    const clean = text.replace(/\D/g, "");
    if (clean.length <= 4) return clean;
    if (clean.length <= 6) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  };

  const s = makeStyles(colors);
  const displayRate = exchangeRate || deriveRate(fromAmount, toAmount);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <Pressable style={s.overlay} onPress={handleClose}>
        <Pressable
          style={[s.sheet, { paddingBottom: bottomPad + 16 }]}
          testID="exchange-log-sheet"
        >
          <View style={s.handle} />

          <View style={s.sheetHeader}>
            <Text style={s.sheetTitle}>
              {isEditMode ? "ແກ້ໄຂການແລກເງິນ" : "ບັນທຶກການແລກເງິນ"}
            </Text>
            <Pressable
              testID="close-exchange-log-sheet"
              onPress={handleClose}
              style={s.closeBtn}
            >
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>

          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1 }}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 14, paddingBottom: 16 }}
            >
              <View>
                <Text style={s.label}>ວັນທີ</Text>
                <TextInput
                  style={[s.input, focusedField === "date" && s.inputFocused]}
                  value={exchangeDate}
                  onChangeText={(t) => setExchangeDate(formatDateInput(t))}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primary}
                  onFocus={() => setFocusedField("date")}
                  onBlur={() => setFocusedField(null)}
                  keyboardType="numeric"
                  maxLength={10}
                  testID="exchange-date-input"
                />
              </View>

              <View style={s.exchangeBlock}>
                <Text style={s.exchangeBlockLabel}>ຈ່າຍ</Text>
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 8 }}>
                  <View style={{ flex: 2 }}>
                    <TextInput
                      style={[s.input, focusedField === "fromAmount" && s.inputFocused]}
                      value={fromAmount}
                      onChangeText={(v) => {
                        setFromAmount(v);
                        setExchangeRate(deriveRate(v, toAmount));
                      }}
                      placeholder="0.00"
                      placeholderTextColor={colors.mutedForeground}
                      selectionColor={colors.primary}
                      onFocus={() => setFocusedField("fromAmount")}
                      onBlur={() => setFocusedField(null)}
                      keyboardType="decimal-pad"
                      testID="exchange-from-amount"
                    />
                  </View>
                  <View style={[s.currencyBadge, { flex: 1, justifyContent: "center" }]}>
                    <Text style={s.currencyBadgeText}>{fromCurrency}</Text>
                  </View>
                </View>
                <View style={s.currencyRow}>
                  {CURRENCIES.map((c) => (
                    <Pressable
                      key={c}
                      style={[s.currencyChip, fromCurrency === c && s.currencyChipActive]}
                      onPress={() => setFromCurrency(c)}
                    >
                      <Text
                        style={[
                          s.currencyChipText,
                          fromCurrency === c && s.currencyChipTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={{ alignItems: "center", marginVertical: -4 }}>
                <View
                  style={[
                    s.arrowCircle,
                    { backgroundColor: colors.accent, borderColor: colors.border },
                  ]}
                >
                  <Feather name="arrow-down" size={16} color={colors.primary} />
                </View>
              </View>

              <View style={s.exchangeBlock}>
                <Text style={s.exchangeBlockLabel}>ໄດ້ຮັບ</Text>
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 8 }}>
                  <View style={{ flex: 2 }}>
                    <TextInput
                      style={[s.input, focusedField === "toAmount" && s.inputFocused]}
                      value={toAmount}
                      onChangeText={(v) => {
                        setToAmount(v);
                        setExchangeRate(deriveRate(fromAmount, v));
                      }}
                      placeholder="0.00"
                      placeholderTextColor={colors.mutedForeground}
                      selectionColor={colors.primary}
                      onFocus={() => setFocusedField("toAmount")}
                      onBlur={() => setFocusedField(null)}
                      keyboardType="decimal-pad"
                      testID="exchange-to-amount"
                    />
                  </View>
                  <View style={[s.currencyBadge, { flex: 1, justifyContent: "center" }]}>
                    <Text style={s.currencyBadgeText}>{toCurrency}</Text>
                  </View>
                </View>
                <View style={s.currencyRow}>
                  {CURRENCIES.map((c) => (
                    <Pressable
                      key={c}
                      style={[s.currencyChip, toCurrency === c && s.currencyChipActive]}
                      onPress={() => setToCurrency(c)}
                    >
                      <Text
                        style={[
                          s.currencyChipText,
                          toCurrency === c && s.currencyChipTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {displayRate ? (
                <View style={s.rateCard}>
                  <Feather name="refresh-cw" size={13} color={colors.mutedForeground} />
                  <Text style={s.rateText}>
                    1 {fromCurrency} ={" "}
                    {Number(displayRate).toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 4,
                    })}{" "}
                    {toCurrency}
                  </Text>
                </View>
              ) : null}

              <View>
                <Text style={s.label}>ໝາຍເຫດ (ຖ້າມີ)</Text>
                <TextInput
                  style={[s.input, s.textArea, focusedField === "notes" && s.inputFocused]}
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="ໝາຍເຫດ..."
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primary}
                  onFocus={() => setFocusedField("notes")}
                  onBlur={() => setFocusedField(null)}
                  multiline
                  numberOfLines={2}
                  testID="exchange-notes"
                />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>

          <Pressable
            style={({ pressed }) => [
              s.submitBtn,
              isSubmitting && s.disabled,
              pressed && { opacity: 0.85 },
            ]}
            onPress={handleSubmit}
            disabled={isSubmitting}
            testID="exchange-log-submit"
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={s.submitText}>ບັນທຶກ</Text>
            )}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.45)",
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      borderTopWidth: 1,
      borderColor: colors.border,
      padding: 16,
      maxHeight: "92%",
    },
    handle: {
      alignSelf: "center",
      width: 36,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      marginBottom: 12,
    },
    sheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 16,
    },
    sheetTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 17,
      color: colors.foreground,
    },
    closeBtn: {
      padding: 4,
    },
    label: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
      marginBottom: 6,
    },
    input: {
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radius,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
      color: colors.foreground,
    },
    inputFocused: {
      borderColor: colors.primary,
    },
    textArea: {
      minHeight: 64,
      textAlignVertical: "top",
    },
    exchangeBlock: {
      backgroundColor: colors.background,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
    },
    exchangeBlockLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      color: colors.mutedForeground,
      textTransform: "uppercase",
      letterSpacing: 0.5,
      marginBottom: 8,
    },
    currencyBadge: {
      backgroundColor: colors.accent,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      paddingVertical: 10,
    },
    currencyBadgeText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    currencyRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    },
    currencyChip: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    currencyChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    currencyChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.foreground,
    },
    currencyChipTextActive: {
      color: colors.primaryForeground,
    },
    arrowCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    rateCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: colors.accent,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    rateText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    submitBtn: {
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 14,
      marginTop: 8,
    },
    disabled: {
      opacity: 0.6,
    },
    submitText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
  });
}
