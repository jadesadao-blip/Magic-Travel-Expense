import {
  useCreateExchangeLog,
  useUpdateExchangeLog,
  useUpdateCurrentUser,
  useRequestUploadUrl,
  useGetStorageObject,
  getGetStorageObjectQueryKey,
  getListExchangeLogsQueryKey,
  getGetCurrentUserQueryKey,
  customFetch,
} from "@workspace/api-client-react";
import type { ExchangeLog, CurrentUser, ExchangeRate } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { withInFlightGuard } from "@/utils/withInFlightGuard";
import {
  ActivityIndicator,
  Animated,
  Image,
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
import { todayString, formatDateInput } from "@/utils/date";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

const CURRENCIES = ["LAK", "USD", "THB", "EUR", "CNY", "KRW", "JPY", "VND", "SGD"];
const NO_DECIMAL_CURRENCIES = ["LAK", "VND", "KRW", "JPY"];


async function fetchLiveRate(
  from: string,
  to: string
): Promise<{ rate: number | null; fetchedAt: number | null }> {
  try {
    return await customFetch<{ rate: number | null; fetchedAt: number | null }>(
      `/api/live-rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    );
  } catch {
    return { rate: null, fetchedAt: null };
  }
}

interface Props {
  visible: boolean;
  tripId: number;
  onClose: () => void;
  log?: ExchangeLog;
}

export function ExchangeLogSheet({ visible, tripId, onClose, log }: Props) {
  const colors = useColors();
  const exchangeLog = useI18n().t.exchangeLog;
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const isEditMode = log != null;

  const { mutateAsync: createLog, isPending: isCreating } = useCreateExchangeLog();
  const { mutateAsync: updateLog, isPending: isUpdating } = useUpdateExchangeLog();
  const { mutateAsync: updateUser } = useUpdateCurrentUser();
  const { mutateAsync: requestUpload } = useRequestUploadUrl();
  const isSubmitting = isCreating || isUpdating;

  // submitBodyRef holds the latest render's submit logic so the guarded
  // handleSubmit (created once via useMemo) always sees fresh state.
  const submitBodyRef = useRef<() => Promise<void>>(async () => {});
  const handleSubmit = useMemo(() => withInFlightGuard(() => submitBodyRef.current()), []);

  const [exchangeDate, setExchangeDate] = useState(log?.exchangeDate ?? todayString());
  const [fromCurrency, setFromCurrency] = useState(log?.fromCurrency ?? "USD");
  const [fromAmount, setFromAmount] = useState(log ? String(log.fromAmount) : "");
  const [toCurrency, setToCurrency] = useState(log?.toCurrency ?? "LAK");
  const [toAmount, setToAmount] = useState(log ? String(log.toAmount) : "");
  const [exchangeRate, setExchangeRate] = useState(log ? String(log.exchangeRate) : "");
  const [notes, setNotes] = useState(log?.notes ?? "");
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [objectPath, setObjectPath] = useState<string | null>(null);
  const [attachmentRemoved, setAttachmentRemoved] = useState(false);
  const [existingReceiptUri, setExistingReceiptUri] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const existingReceiptPath = log?.receiptUrl ?? "";
  const { data: receiptBlob } = useGetStorageObject(existingReceiptPath, {
    query: {
      queryKey: getGetStorageObjectQueryKey(existingReceiptPath),
      enabled: !!existingReceiptPath && !attachmentRemoved && !objectPath,
    },
  });

  useEffect(() => {
    if (!receiptBlob) {
      setExistingReceiptUri(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setExistingReceiptUri(reader.result as string);
    reader.readAsDataURL(receiptBlob);
  }, [receiptBlob]);

  const displayReceiptUri = receiptUri ?? existingReceiptUri;
  const hasReceipt = !!displayReceiptUri && !attachmentRemoved;

  const [liveRate, setLiveRate] = useState<number | null>(null);
  const [rateLastUpdated, setRateLastUpdated] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState(0);
  const [rateFetching, setRateFetching] = useState(false);
  const [rateFetchFailed, setRateFetchFailed] = useState(false);
  const autoFilledRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showRatesUpdatedToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastOpacity.setValue(0);
    Animated.timing(toastOpacity, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
    toastTimerRef.current = setTimeout(() => {
      Animated.timing(toastOpacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start();
    }, 2000);
  }, [toastOpacity]);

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
      setReceiptUri(null);
      setObjectPath(null);
      setAttachmentRemoved(false);
      setExistingReceiptUri(null);
    }
  }, [log]);

  const loadLiveRate = useCallback(async (from: string, to: string, isIntervalRefresh = false) => {
    if (from === to) return;
    const seq = ++fetchSeqRef.current;
    setRateFetching(true);
    setRateFetchFailed(false);
    const result = await fetchLiveRate(from, to);
    if (seq !== fetchSeqRef.current) return;
    setLiveRate(result.rate);
    setRateFetching(false);
    setRateFetchFailed(result.rate === null);
    if (result.rate !== null) {
      setRateLastUpdated(new Date());
      setSecondsAgo(0);
      if (isIntervalRefresh) {
        showRatesUpdatedToast();
      }
    }
  }, [showRatesUpdatedToast]);

  useEffect(() => {
    if (isEditMode) return;
    autoFilledRef.current = false;
    setToAmount("");
    setLiveRate(null);
    setRateLastUpdated(null);
    setSecondsAgo(0);
    setRateFetching(false);
    setRateFetchFailed(false);
    loadLiveRate(fromCurrency, toCurrency, false);
    const intervalId = setInterval(() => {
      loadLiveRate(fromCurrency, toCurrency, true);
    }, 60_000);
    return () => clearInterval(intervalId);
  }, [fromCurrency, toCurrency, loadLiveRate, isEditMode]);

  useEffect(() => {
    if (rateLastUpdated === null) return;
    const id = setInterval(() => {
      setSecondsAgo(Math.round((Date.now() - rateLastUpdated.getTime()) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [rateLastUpdated]);

  useEffect(() => {
    if (liveRate === null || liveRate <= 0) return;
    const from = parseFloat(fromAmount);
    if (from > 0 && (toAmount === "" || autoFilledRef.current)) {
      const decimals = NO_DECIMAL_CURRENCIES.includes(toCurrency) ? 0 : 2;
      const computed = from * liveRate;
      setToAmount(Number(computed.toFixed(decimals)).toString());
      setExchangeRate((liveRate).toFixed(6));
      autoFilledRef.current = true;
    }
  }, [fromAmount, liveRate, toCurrency]);

  function deriveRate(from: string, to: string): string {
    const f = parseFloat(from);
    const t = parseFloat(to);
    if (!isNaN(f) && !isNaN(t) && f > 0 && t >= 0) {
      return (t / f).toFixed(6);
    }
    return "";
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const reset = () => {
    setExchangeDate(todayString());
    setFromCurrency("USD");
    setFromAmount("");
    setToCurrency("LAK");
    setToAmount("");
    setExchangeRate("");
    setNotes("");
    setFocusedField(null);
    setReceiptUri(null);
    setObjectPath(null);
    setAttachmentRemoved(false);
    setExistingReceiptUri(null);
    setUploading(false);
    setLiveRate(null);
    setRateLastUpdated(null);
    setSecondsAgo(0);
    setRateFetching(false);
    setRateFetchFailed(false);
    autoFilledRef.current = false;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastOpacity.setValue(0);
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

  const uploadPhoto = async (uri: string, mimeType: string) => {
    setUploading(true);
    try {
      const fileName = uri.split("/").pop() ?? "receipt.jpg";
      const fileResp = await fetch(uri);
      const blob = await fileResp.blob();

      const { uploadURL, objectPath: path } = await requestUpload({
        data: {
          name: fileName,
          size: blob.size,
          contentType: mimeType,
        },
      });

      await fetch(uploadURL, {
        method: "PUT",
        body: blob,
        headers: { "Content-Type": mimeType },
      });

      setObjectPath(path);
    } catch {
      showAlert(exchangeLog.uploadErrorTitle, exchangeLog.uploadErrorMessage);
    } finally {
      setUploading(false);
    }
  };

  const pickFromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showAlert(exchangeLog.permissionTitle, exchangeLog.cameraPermissionMessage);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setReceiptUri(asset.uri);
      setAttachmentRemoved(false);
      await uploadPhoto(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  const pickFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setReceiptUri(asset.uri);
      setAttachmentRemoved(false);
      await uploadPhoto(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  // Update the ref every render so handleSubmit always sees fresh state.
  submitBodyRef.current = async () => {
    const fAmt = Number(fromAmount);
    const tAmt = Number(toAmount);

    if (!fromAmount || isNaN(fAmt) || fAmt <= 0) {
      showAlert(exchangeLog.errorTitle, exchangeLog.enterPaidAmount);
      return;
    }
    if (!toAmount || isNaN(tAmt) || tAmt <= 0) {
      showAlert(exchangeLog.errorTitle, exchangeLog.enterReceivedAmount);
      return;
    }
    if (fromCurrency === toCurrency) {
      showAlert(exchangeLog.errorTitle, exchangeLog.currenciesMustDiffer);
      return;
    }

    const computedRate = fAmt > 0 ? tAmt / fAmt : 0;
    const rateValue =
      exchangeRate && !isNaN(Number(exchangeRate)) && Number(exchangeRate) > 0
        ? Number(exchangeRate)
        : computedRate;

    const resolvedReceiptUrl = objectPath
      ? objectPath
      : attachmentRemoved
        ? null
        : (log?.receiptUrl ?? null);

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
            receiptUrl: resolvedReceiptUrl,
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
            receiptUrl: resolvedReceiptUrl,
          },
        });
      }

      queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });

      // Sync the saved rate back to the user's defaultExchangeRates so
      // subsequent new-trip opens see the latest rates.
      try {
        const fcy =
          fromCurrency !== "LAK" && toCurrency === "LAK"
            ? fromCurrency
            : fromCurrency === "LAK" && toCurrency !== "LAK"
              ? toCurrency
              : null;
        const lakRate =
          fcy === null
            ? null
            : fromCurrency !== "LAK"
              ? rateValue
              : rateValue > 0
                ? 1 / rateValue
                : null;

        if (fcy !== null && lakRate !== null && lakRate > 0) {
          const cachedUser = queryClient.getQueryData<CurrentUser>(getGetCurrentUserQueryKey());
          const existing: ExchangeRate[] = Array.isArray(cachedUser?.defaultExchangeRates)
            ? (cachedUser!.defaultExchangeRates as ExchangeRate[])
            : [];
          const updatedRates = existing.some((r) => r.currency === fcy)
            ? existing.map((r) => (r.currency === fcy ? { ...r, rate: lakRate } : r))
            : [...existing, { currency: fcy, rate: lakRate }];
          const updatedUser = await updateUser({ data: { defaultExchangeRates: updatedRates } });
          queryClient.setQueryData(getGetCurrentUserQueryKey(), updatedUser);
          queryClient.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
        }
      } catch {
        // Best-effort: profile update failure must not block the main flow.
      }

      if (!isEditMode) reset();
      onClose();
    } catch {
      showAlert(
        exchangeLog.errorTitle,
        isEditMode ? exchangeLog.updateFailed : exchangeLog.createFailed
      );
    }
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

          <Animated.View
            style={[s.ratesUpdatedToast, { opacity: toastOpacity }]}
            pointerEvents="none"
            testID="rates-updated-toast"
          >
            <Feather name="check-circle" size={13} color={colors.successForeground} />
            <Text style={s.ratesUpdatedToastText}>{exchangeLog.ratesUpdatedToast}</Text>
          </Animated.View>

          <View style={s.sheetHeader}>
            <Text style={s.sheetTitle}>
              {isEditMode ? exchangeLog.editTitle : exchangeLog.addTitle}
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
            style={{ flex: 1, minWidth: 0 }}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 14, paddingBottom: 16 }}
            >
              <View>
                <Text style={s.label}>{exchangeLog.dateLabel}</Text>
                <TextInput
                  style={[s.input, focusedField === "date" && s.inputFocused]}
                  value={exchangeDate}
                  onChangeText={(t) => setExchangeDate(formatDateInput(t))}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primaryText}
                  onFocus={() => setFocusedField("date")}
                  onBlur={() => setFocusedField(null)}
                  keyboardType="numeric"
                  maxLength={10}
                  testID="exchange-date-input"
                />
              </View>

              <View style={s.exchangeBlock}>
                <Text style={s.exchangeBlockLabel}>{exchangeLog.paidLabel}</Text>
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
                      selectionColor={colors.primaryText}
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
                  <Feather name="arrow-down" size={16} color={colors.primaryText} />
                </View>
              </View>

              <View style={s.exchangeBlock}>
                <View style={s.exchangeBlockHeader}>
                  <Text style={s.exchangeBlockLabel}>{exchangeLog.receivedLabel}</Text>
                  {rateFetching ? (
                    <ActivityIndicator size="small" color={colors.mutedForeground} />
                  ) : rateLastUpdated !== null && !isEditMode ? (
                    <Text style={s.rateTimestamp} testID="exchange-rate-timestamp">
                      {exchangeLog.marketRate(secondsAgo)}
                    </Text>
                  ) : null}
                </View>
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 8 }}>
                  <View style={{ flex: 2 }}>
                    <TextInput
                      style={[s.input, focusedField === "toAmount" && s.inputFocused]}
                      value={toAmount}
                      onChangeText={(v) => {
                        autoFilledRef.current = false;
                        setToAmount(v);
                        setExchangeRate(deriveRate(fromAmount, v));
                      }}
                      placeholder="0.00"
                      placeholderTextColor={colors.mutedForeground}
                      selectionColor={colors.primaryText}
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

              {rateFetchFailed && !rateFetching && !isEditMode ? (
                <Text style={s.rateFallback} testID="exchange-rate-fallback">
                  {exchangeLog.rateFetchFailedHint}
                </Text>
              ) : null}

              <View>
                <Text style={s.label}>{exchangeLog.notesLabel}</Text>
                <TextInput
                  style={[s.input, s.textArea, focusedField === "notes" && s.inputFocused]}
                  value={notes}
                  onChangeText={setNotes}
                  placeholder={exchangeLog.notesPlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primaryText}
                  onFocus={() => setFocusedField("notes")}
                  onBlur={() => setFocusedField(null)}
                  multiline
                  numberOfLines={2}
                  testID="exchange-notes"
                />
              </View>

              <ReceiptSection />
            </ScrollView>
          </KeyboardAvoidingView>

          <Pressable
            style={({ pressed }) => [
              s.submitBtn,
              (isSubmitting || uploading) && s.disabled,
              pressed && { opacity: 0.85 },
            ]}
            onPress={handleSubmit}
            disabled={isSubmitting || uploading}
            testID="exchange-log-submit"
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={s.submitText}>{exchangeLog.submitButton}</Text>
            )}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );

  function ReceiptSection() {
    if (hasReceipt) {
      return (
        <View style={s.receiptSection}>
          <Text style={s.label}>{exchangeLog.receiptLabel}</Text>
          <View style={s.receiptPreview}>
            <Image
              source={{ uri: displayReceiptUri! }}
              style={s.receiptImage}
              resizeMode="contain"
            />
            {uploading && (
              <View style={s.uploadOverlay}>
                <ActivityIndicator color={colors.primary} size="large" />
                <Text style={s.uploadText}>{exchangeLog.uploadingLabel}</Text>
              </View>
            )}
          </View>
          {!uploading && (
            <View style={s.receiptActions}>
              <Pressable
                testID="exchange-receipt-camera"
                style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
                onPress={pickFromCamera}
              >
                <Feather name="camera" size={14} color={colors.foreground} />
                <Text style={s.receiptActionText}>{exchangeLog.retakePhoto}</Text>
              </Pressable>
              <Pressable
                testID="exchange-receipt-gallery"
                style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
                onPress={pickFromGallery}
              >
                <Feather name="image" size={14} color={colors.foreground} />
                <Text style={s.receiptActionText}>{exchangeLog.uploadButton}</Text>
              </Pressable>
              <Pressable
                testID="exchange-receipt-remove"
                style={({ pressed }) => [
                  s.receiptActionBtn,
                  s.receiptRemoveBtn,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => {
                  setAttachmentRemoved(true);
                  setReceiptUri(null);
                  setObjectPath(null);
                }}
              >
                <Feather name="trash-2" size={14} color={colors.destructive} />
                <Text style={[s.receiptActionText, { color: colors.destructive }]}>
                  {exchangeLog.receiptRemove}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      );
    }

    return (
      <View style={s.receiptSection}>
        <Text style={s.label}>{exchangeLog.receiptLabelOptional}</Text>
        <View style={s.receiptActions}>
          <Pressable
            testID="exchange-receipt-camera"
            style={({ pressed }) => [s.receiptActionBtn, s.receiptAddBtn, pressed && { opacity: 0.7 }]}
            onPress={pickFromCamera}
          >
            <Feather name="camera" size={14} color={colors.foreground} />
            <Text style={s.receiptActionText}>{exchangeLog.takePhoto}</Text>
          </Pressable>
          <Pressable
            testID="exchange-receipt-gallery"
            style={({ pressed }) => [s.receiptActionBtn, s.receiptAddBtn, pressed && { opacity: 0.7 }]}
            onPress={pickFromGallery}
          >
            <Feather name="image" size={14} color={colors.foreground} />
            <Text style={s.receiptActionText}>{exchangeLog.uploadButton}</Text>
          </Pressable>
          {uploading && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4 }}>
              <ActivityIndicator size="small" color={colors.primaryText} />
              <Text style={[s.receiptActionText, { color: colors.mutedForeground }]}>
                {exchangeLog.uploadingLabel}
              </Text>
            </View>
          )}
        </View>
      </View>
    );
  }
}

function makeStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.overlay,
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
      borderColor: colors.primaryBorder,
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
    exchangeBlockHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 8,
    },
    exchangeBlockLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      color: colors.mutedForeground,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    rateTimestamp: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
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
    rateFallback: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      opacity: 0.7,
    },
    receiptSection: {
      gap: 0,
    },
    receiptPreview: {
      borderRadius: colors.radius,
      overflow: "hidden",
      backgroundColor: colors.accent,
      borderWidth: 1,
      borderColor: colors.border,
      height: 160,
      marginBottom: 8,
    },
    receiptImage: {
      width: "100%",
      height: "100%",
    },
    // Sits over the receipt photo, so it stays a dark scrim in both schemes —
    // which is why the spinner/label on it keep their light-on-dark colors.
    uploadOverlay: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: colors.overlay,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    uploadText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: "#fff",
    },
    receiptActions: {
      flexDirection: "row",
      gap: 8,
      flexWrap: "wrap",
      alignItems: "center",
    },
    receiptActionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    receiptAddBtn: {
      backgroundColor: colors.accent,
    },
    receiptRemoveBtn: {
      borderColor: colors.destructive,
    },
    receiptActionText: {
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
    ratesUpdatedToast: {
      position: "absolute",
      top: 52,
      alignSelf: "center",
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: colors.success,
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 7,
      zIndex: 100,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.18,
      shadowRadius: 4,
      elevation: 6,
    },
    ratesUpdatedToastText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.successForeground,
    },
  });
}
