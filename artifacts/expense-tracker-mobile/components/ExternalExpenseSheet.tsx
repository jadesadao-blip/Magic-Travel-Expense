import {
  useScanReceipt,
  useRequestUploadUrl,
  useCreateExternalExpense,
  useUpdateExternalExpense,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import type {
  ExternalExpense,
  ExternalExchangeRate,
  ExternalAttachmentInput,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { ReceiptViewerModal } from "@/components/ReceiptViewerModal";
import { showAlert } from "@/utils/alert";
import { todayString } from "@/utils/date";
import { withInFlightGuard } from "@/utils/withInFlightGuard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";
import {
  externalExpenseTypeKey,
  formatExternalExpenseType,
} from "@/utils/externalExpenseTypes";
import {
  getCurrencySymbol,
  TIME_SLOTS,
  type TimeSlot,
  formatAmountInput,
  parseAmountInput,
} from "@workspace/currency";

/** Number of days in a trip, inclusive of start and end. */
function tripDayCount(start: string, end: string): number {
  const s = new Date(`${start.split("T")[0]}T00:00:00`).getTime();
  const e = new Date(`${end.split("T")[0]}T00:00:00`).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

function addDaysShort(start: string, offset: number): string {
  const d = new Date(`${start.split("T")[0]}T00:00:00`);
  d.setDate(d.getDate() + offset);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/** Trip start plus offset days, as a local YYYY-MM-DD string. */
function addDaysISO(start: string, offset: number): string {
  const d = new Date(`${start.split("T")[0]}T00:00:00`);
  d.setDate(d.getDate() + offset);
  if (isNaN(d.getTime())) return todayString();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildRateMap(rates: ExternalExchangeRate[]): Map<string, number> {
  const m = new Map<string, number>([["LAK", 1]]);
  for (const r of rates) if (r.rate > 0) m.set(r.currency, r.rate);
  return m;
}

const MAX_ATTACHMENTS = 5;

interface AttItem {
  attachment: ExternalAttachmentInput;
  previewUrl: string;
  isPdf: boolean;
}

interface Props {
  visible: boolean;
  tripId: number;
  tripStartDate: string;
  tripEndDate: string;
  baseCurrency: string;
  exchangeRates: ExternalExchangeRate[];
  /** Whether the plan has a credit card — shows the Cash/Credit payment chips. */
  hasCreditCard?: boolean;
  expense?: ExternalExpense | null;
  onClose: () => void;
}

export function ExternalExpenseSheet({
  visible,
  tripId,
  tripStartDate,
  tripEndDate,
  baseCurrency,
  exchangeRates,
  hasCreditCard = false,
  expense,
  onClose,
}: Props) {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const s = makeStyles(colors);
  const isEdit = expense != null;

  const { mutateAsync: requestUpload } = useRequestUploadUrl();
  const { mutateAsync: scanReceipt } = useScanReceipt();
  const { mutateAsync: createExpense, isPending: isCreating } =
    useCreateExternalExpense();
  const { mutateAsync: updateExpense, isPending: isUpdating } =
    useUpdateExternalExpense();

  const rateMap = useMemo(() => buildRateMap(exchangeRates), [exchangeRates]);
  const dayCount = useMemo(
    () => tripDayCount(tripStartDate, tripEndDate),
    [tripStartDate, tripEndDate],
  );
  // Currencies the user may record an expense in: the trip's base currency
  // first, then LAK, then every other currency with a usable configured rate.
  // In edit mode the expense's saved currency is kept selectable even if its
  // rate was removed (save stays blocked by the no-rate guard until fixed).
  const currencyOptions = useMemo(() => {
    const base =
      baseCurrency && baseCurrency.trim() !== "" ? baseCurrency : "LAK";
    const opts = [base, "LAK", ...rateMap.keys()];
    if (expense) opts.push(expense.currency);
    return opts.filter((c, i, arr) => arr.indexOf(c) === i);
  }, [baseCurrency, rateMap, expense]);

  const [category, setCategory] = useState("");
  const [dayNumber, setDayNumber] = useState<number | null>(1);
  const [timeSlot, setTimeSlot] = useState<TimeSlot | null>(null);
  const [expenseDate, setExpenseDate] = useState(todayString());
  const [amountPaid, setAmountPaid] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [exchangeRate, setExchangeRate] = useState("1");
  // How the expense was paid. Credit-card spending is always charged in the
  // card's own (base) currency, so picking Credit locks the currency field.
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CREDIT_CARD">(
    "CASH",
  );
  const [description, setDescription] = useState("");
  const [attachments, setAttachments] = useState<AttItem[]>([]);
  // Attachment currently opened full-size in the receipt viewer (tap a thumb).
  const [viewerAttachment, setViewerAttachment] = useState<AttItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [noRateWarning, setNoRateWarning] = useState(false);
  const [daySlotNudgeDismissed, setDaySlotNudgeDismissed] = useState(false);

  // Tracks the number of attachment slots that are either already committed to
  // state or currently being uploaded (in-flight). Incremented synchronously
  // before the first `await` in uploadAsset so that concurrent calls see the
  // live count and can't both slip past the MAX_ATTACHMENTS guard.
  const attachmentCountRef = useRef(0);

  // Tracks whether the user has manually edited the exchange rate. When true,
  // incoming fresh rates must NOT clobber their value. Reset to false whenever
  // the rate is auto-applied from the rate map (currency pick / scan).
  const manualRateRef = useRef(false);

  // Keep the ref in sync with committed state so removals and the initial-load
  // reset are reflected before the next uploadAsset call.
  useEffect(() => {
    attachmentCountRef.current = attachments.length;
  }, [attachments]);

  useEffect(() => {
    if (!visible) return;
    if (expense) {
      // Normalize legacy label-stored categories to their stable type key so
      // chip selection and saving are language-independent.
      setCategory(externalExpenseTypeKey(expense.category) ?? expense.category);
      setDayNumber(expense.dayNumber ?? 1);
      setTimeSlot((expense.timeSlot as TimeSlot | null) ?? null);
      setExpenseDate(
        expense.expenseDate.includes("T")
          ? expense.expenseDate.split("T")[0]
          : expense.expenseDate,
      );
      setAmountPaid(String(expense.amountPaid));
      setCurrency(expense.currency);
      setExchangeRate(String(expense.exchangeRate));
      setPaymentMethod(
        expense.paymentMethod === "CREDIT_CARD" ? "CREDIT_CARD" : "CASH",
      );
      setDescription(expense.remark ?? "");
      // The saved rate is the historical rate this expense was recorded at;
      // treat it as a manual value so incoming live rates don't overwrite it.
      manualRateRef.current = true;
      const seeded = expense.attachments.map((a) => ({
        attachment: { fileType: a.fileType, fileUrl: a.fileUrl },
        previewUrl: a.fileUrl,
        isPdf: a.fileType.toLowerCase().includes("pdf"),
      }));
      setAttachments(seeded);
      // Mirror the seeded count into the ref so uploadAsset can read it
      // synchronously without relying on the state flush having occurred.
      hadAttachmentsOnOpen.current = seeded.length > 0;
      // If the currency this expense was recorded in no longer has a configured
      // rate on the trip (the owner removed it), warn and block save until the
      // user re-enters a rate or corrects the currency — never let a foreign
      // expense keep an unvalidated rate that can't be checked against the trip.
      const savedRate = rateMap.get(expense.currency);
      setNoRateWarning(
        expense.currency !== "LAK" && !(savedRate != null && savedRate > 0),
      );
    } else {
      setCategory("");
      setDayNumber(1);
      setTimeSlot(null);
      setExpenseDate(todayString());
      setAmountPaid("");
      setPaymentMethod("CASH");
      setDescription("");
      // Currency defaults to the trip's own currency so external users never
      // have to pick it each time; the live rate for that currency is applied.
      const initCur =
        baseCurrency && baseCurrency.trim() !== "" ? baseCurrency : "LAK";
      setCurrency(initCur);
      const initRate = rateMap.get(initCur);
      if (initCur === "LAK") {
        setExchangeRate("1");
        setNoRateWarning(false);
      } else if (initRate != null && initRate > 0) {
        setExchangeRate(String(initRate));
        setNoRateWarning(false);
      } else {
        setExchangeRate("1");
        setNoRateWarning(true);
      }
      manualRateRef.current = false;
      setAttachments([]);
      hadAttachmentsOnOpen.current = false;
    }
    setViewerAttachment(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, expense]);

  // Credit-card charges settle in the card's own currency (the trip's base
  // currency), so switching to Credit locks the currency selection to it.
  function applyPaymentMethod(next: "CASH" | "CREDIT_CARD") {
    setPaymentMethod(next);
    if (next === "CREDIT_CARD") {
      const target =
        baseCurrency && baseCurrency.trim() !== "" ? baseCurrency : "LAK";
      if (currency !== target) applyCurrency(target);
    }
  }

  function applyCurrency(next: string) {
    setCurrency(next);
    // Picking a currency (re)applies the live rate, so any prior manual
    // override is cleared and future incoming rates may auto-update again.
    manualRateRef.current = false;
    const r = rateMap.get(next);
    if (r != null && r > 0) {
      setExchangeRate(String(r));
      setNoRateWarning(false);
    } else {
      setExchangeRate("1");
      setNoRateWarning(next !== "LAK");
    }
  }

  // When fresh exchange rates flow in while the form is open and a non-LAK
  // currency is already selected, refresh the rate + kip total to the new
  // value — unless the user has manually overridden the rate.
  useEffect(() => {
    if (!visible) return;
    if (currency === "LAK") return;
    if (manualRateRef.current) return;
    const r = rateMap.get(currency);
    if (r != null && r > 0) {
      setExchangeRate(String(r));
      setNoRateWarning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateMap]);

  const amountLak = useMemo(() => {
    const paid = parseFloat(amountPaid) || 0;
    const rate = parseFloat(exchangeRate) || 0;
    return Math.round(paid * rate);
  }, [amountPaid, exchangeRate]);

  // A live rate exists for this non-LAK currency that differs from the value
  // currently in the field (a manual override or a saved historical rate). Show
  // a quiet, non-blocking hint offering to switch — never auto-change the value.
  const liveRate = currency === "LAK" ? null : (rateMap.get(currency) ?? null);
  const enteredRate = parseFloat(exchangeRate);
  const showLiveRateHint =
    !noRateWarning &&
    liveRate != null &&
    liveRate > 0 &&
    (!Number.isFinite(enteredRate) ||
      Math.abs(enteredRate - liveRate) > 1e-6);

  function applyLiveRate() {
    if (liveRate == null || !(liveRate > 0)) return;
    setExchangeRate(String(liveRate));
    setNoRateWarning(false);
    // The value now matches the live rate; let future fresh rates keep tracking.
    manualRateRef.current = false;
  }

  async function uploadAsset(uri: string, mimeType: string, doScan: boolean) {
    // Read and claim a slot via the ref *synchronously* (before any await) so
    // concurrent calls both see the post-increment count and the second one
    // correctly hits the guard even though React state hasn't updated yet.
    if (attachmentCountRef.current >= MAX_ATTACHMENTS) {
      showAlert(t.maxAttachments(MAX_ATTACHMENTS));
      return;
    }
    // Claim a slot synchronously before any await (race-safe count).
    const slotIndex = attachmentCountRef.current;
    attachmentCountRef.current += 1;
    // wasEmpty is true only when this is the first upload in the session AND
    // the expense had no attachments when the sheet was opened. Using both refs
    // (not live state) makes this immune to React batching: if the seeding
    // useEffect's setState hasn't flushed yet, `attachments.length` could still
    // read 0 in edit mode, incorrectly triggering an auto-scan.
    const wasEmpty = slotIndex === 0 && !hadAttachmentsOnOpen.current;
    setUploading(true);
    try {
      const fileName = uri.split("/").pop() ?? "receipt.jpg";
      const fileResp = await fetch(uri);
      const blob = await fileResp.blob();
      const { uploadURL, objectPath } = await requestUpload({
        data: { name: fileName, size: blob.size, contentType: mimeType },
      });
      await fetch(uploadURL, {
        method: "PUT",
        body: blob,
        headers: { "Content-Type": mimeType },
      });
      const item: AttItem = {
        attachment: { fileType: mimeType, fileUrl: objectPath },
        previewUrl: uri,
        isPdf: mimeType.toLowerCase().includes("pdf"),
      };
      setAttachments((prev) => [...prev, item]);
      if (doScan && wasEmpty) {
        await runScan(objectPath);
      }
    } catch {
      // Release the slot we claimed so future attempts aren't mistakenly blocked.
      attachmentCountRef.current -= 1;
      showAlert(t.uploadFailed);
    } finally {
      setUploading(false);
    }
  }

  async function runScan(objectPath: string) {
    setScanning(true);
    try {
      const scan = await scanReceipt({ data: { objectPath } });
      // Never clobber an amount the user already typed before attaching.
      if (scan.amount != null) {
        const scanned = String(scan.amount);
        setAmountPaid((prev) => (prev.trim() === "" ? scanned : prev));
      }
      // Only adopt the scanned currency when the trip can actually convert it
      // (LAK or a configured rate) — mirrors the web modal, so a scanned
      // currency without a usable rate never silently falls back to 1:1.
      if (scan.currency) {
        const cur = scan.currency.toUpperCase();
        const r = rateMap.get(cur);
        if (cur === "LAK" || (r != null && r > 0)) applyCurrency(cur);
      }
      if (scan.date) setExpenseDate(scan.date);
      // Prefill the expense type from the scanner's suggestion (a stable type
      // key that matches the chips); never clobber a type the user picked.
      if (scan.suggestedType) {
        const suggested = scan.suggestedType;
        setCategory((prev) => prev || suggested);
      }
      // Details: prefer the scanner's summary, fall back to the merchant name.
      const detail = scan.description ?? scan.merchant;
      if (detail) setDescription((prev) => prev || detail);
    } catch {
      showAlert(t.scanFailed);
    } finally {
      setScanning(false);
    }
  }

  async function openCamera() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showAlert(t.cameraPermissionTitle, t.cameraPermissionMessage);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      await uploadAsset(asset.uri, asset.mimeType ?? "image/jpeg", true);
    }
  }

  async function openGallery() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      await uploadAsset(asset.uri, asset.mimeType ?? "image/jpeg", false);
    }
  }

  function removeAttachment(index: number) {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }

  // Tracks whether the expense already had attachments at the moment the sheet
  // was opened. Set in the same useEffect that seeds `attachments` state so the
  // value is always consistent with the seeded list — immune to React batching
  // timing that would make reading `attachments.length` inside uploadAsset
  // unreliable (the state update from the seeding effect may not yet have
  // flushed when uploadAsset is invoked).
  const hadAttachmentsOnOpen = useRef(false);

  const submitBodyRef = useRef<() => Promise<void>>(async () => {});
  const handleSubmit = useMemo(
    () => withInFlightGuard(() => submitBodyRef.current()),
    [],
  );

  submitBodyRef.current = async () => {
    if (!category.trim()) {
      showAlert(t.errorTitle, t.errorCategory);
      return;
    }
    const paid = parseFloat(amountPaid);
    if (!(paid >= 0) || amountPaid.trim() === "") {
      showAlert(t.errorTitle, t.errorAmount);
      return;
    }
    const rate = parseFloat(exchangeRate);
    if (!(rate > 0)) {
      showAlert(t.errorTitle, t.errorRate);
      return;
    }
    // The chosen currency has no saved rate and the user hasn't entered one, so
    // the rate is still the placeholder 1. Block the save rather than let the
    // expense convert at a silent 1:1 and corrupt the trip totals.
    if (noRateWarning) {
      showAlert(t.errorTitle, t.noRateWarning(currency));
      return;
    }

    // The visible date field is gone — recording an expense IS the activity, so
    // the date is derived from the chosen trip day (or defaults to today when no
    // day is selected / a scan provided one).
    const finalDate =
      dayNumber != null ? addDaysISO(tripStartDate, dayNumber - 1) : expenseDate;

    const payload = {
      activityId: null,
      // Store the stable type key (never the localized label) so the tag can
      // be rendered in whichever language the viewer has selected.
      category: externalExpenseTypeKey(category) ?? category.trim(),
      dayNumber,
      timeSlot,
      expenseDate: finalDate,
      amountPaid: paid,
      currency,
      exchangeRate: rate,
      remark: description.trim() || null,
      attachments: attachments.map((a) => a.attachment),
      // Only send CREDIT_CARD while the plan still has a card. When the plan
      // has no card, creates omit the field entirely (the pinned card-less
      // form shape); edits still send an explicit CASH so an edit on a plan
      // whose card was removed heals the expense back to cash instead of
      // leaving a stale CREDIT_CARD row.
      ...(hasCreditCard
        ? { paymentMethod }
        : isEdit
          ? { paymentMethod: "CASH" as const }
          : {}),
    };

    try {
      if (isEdit && expense) {
        await updateExpense({ expenseId: expense.id, data: payload });
      } else {
        await createExpense({ tripId, data: payload });
      }
      await queryClient.invalidateQueries({
        queryKey: getGetExternalTripQueryKey(tripId),
      });
      await queryClient.invalidateQueries({
        queryKey: getListExternalTripsQueryKey(),
      });
      onClose();
    } catch {
      showAlert(t.errorTitle, t.saveFailed);
    }
  };

  const busy = isCreating || isUpdating || uploading || scanning;
  const bottomPad = Platform.OS === "web" ? 24 : insets.bottom + 12;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={s.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={s.sheet}>
          <View style={s.handleRow}>
            <Text style={s.title}>
              {isEdit ? t.editExpenseTitle : t.addExpenseTitle}
            </Text>
            <Pressable onPress={onClose} hitSlop={8} testID="external-expense-close">
              <Feather name="x" size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.scroll, { paddingBottom: bottomPad }]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={s.captureRow}>
              <Pressable
                style={({ pressed }) => [
                  s.captureBtn,
                  busy && s.disabled,
                  pressed && { opacity: 0.8 },
                ]}
                onPress={openCamera}
                disabled={busy}
                testID="external-scan-receipt"
              >
                <Feather name="camera" size={16} color={colors.foreground} />
                <Text style={s.captureText}>{t.scanReceipt}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  s.captureBtn,
                  busy && s.disabled,
                  pressed && { opacity: 0.8 },
                ]}
                onPress={openGallery}
                disabled={busy}
                testID="external-attach-file"
              >
                <Feather name="image" size={16} color={colors.foreground} />
                <Text style={s.captureText}>{t.attachFile}</Text>
              </Pressable>
            </View>

            {(uploading || scanning) && (
              <View style={s.statusRow}>
                <ActivityIndicator size="small" color={colors.primaryText} />
                <Text style={s.statusText}>
                  {scanning ? t.scanning : t.uploading}
                </Text>
              </View>
            )}

            {attachments.length > 0 && (
              <View style={s.thumbRow}>
                {attachments.map((a, i) => (
                  <View key={i} style={s.thumb}>
                    {/* Tap a thumbnail to view the receipt full-size. */}
                    <Pressable
                      style={s.thumbPress}
                      onPress={() => setViewerAttachment(a)}
                      testID={`thumbnail-view-${i}`}
                    >
                      {a.isPdf ? (
                        <Feather name="file-text" size={22} color={colors.mutedForeground} />
                      ) : (
                        <Image source={{ uri: a.previewUrl }} style={s.thumbImg} />
                      )}
                    </Pressable>
                    <Pressable
                      style={s.thumbRemove}
                      onPress={() => removeAttachment(i)}
                      hitSlop={6}
                      testID="thumbnail-remove"
                    >
                      <Feather name="x" size={12} color="#fff" />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            {!daySlotNudgeDismissed && (
              <View style={s.nudge} testID="nudge-day-slot">
                <Text style={s.nudgeText}>{t.nudgeDaySlot}</Text>
                <Pressable
                  onPress={() => setDaySlotNudgeDismissed(true)}
                  hitSlop={8}
                  testID="button-dismiss-day-slot-nudge"
                >
                  <Text style={s.nudgeDismiss}>{t.nudgeDismiss}</Text>
                </Pressable>
              </View>
            )}

            {dayCount > 0 && (
              <View style={s.field}>
                <Text style={s.label}>{t.dayLabel}</Text>
                <View style={s.chipWrap}>
                  {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                    <Pressable
                      key={d}
                      style={[s.chip, dayNumber === d && s.chipActive]}
                      onPress={() => setDayNumber(d)}
                      testID={`chip-day-${d}`}
                    >
                      <Text style={[s.chipText, dayNumber === d && s.chipTextActive]}>
                        {t.dayOption(d, addDaysShort(tripStartDate, d - 1))}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <View style={s.field}>
              <Text style={s.label}>{t.slotLabel}</Text>
              <View style={s.chipWrap}>
                {TIME_SLOTS.map((slot) => (
                  <Pressable
                    key={slot}
                    style={[s.chip, timeSlot === slot && s.chipActive]}
                    onPress={() =>
                      setTimeSlot((cur) => (cur === slot ? null : slot))
                    }
                    testID={`chip-slot-${slot}`}
                  >
                    <Text style={[s.chipText, timeSlot === slot && s.chipTextActive]}>
                      {slot === "morning"
                        ? t.slotMorning
                        : slot === "noon"
                          ? t.slotNoon
                          : t.slotNight}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={s.field}>
              <Text style={s.label}>{t.expenseTypeLabel}</Text>
              <View style={s.chipWrap}>
                {t.expenseTypes.map((type) => (
                  <Pressable
                    key={type.key}
                    style={[s.chip, category === type.key && s.chipActive]}
                    onPress={() => setCategory(type.key)}
                    testID={`chip-type-${type.key}`}
                  >
                    <Text
                      style={[s.chipText, category === type.key && s.chipTextActive]}
                    >
                      {type.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={s.field}>
              <Text style={s.label}>{t.categoryLabel}</Text>
              <TextInput
                style={s.input}
                value={formatExternalExpenseType(t.expenseTypes, category)}
                onChangeText={setCategory}
                placeholder={t.categoryPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                testID="external-input-category"
              />
            </View>

            <View style={s.field}>
              <Text style={s.label}>{t.descLabel}</Text>
              <TextInput
                style={s.input}
                value={description}
                onChangeText={setDescription}
                placeholder={t.descPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                testID="external-input-description"
              />
            </View>

            <View style={s.row}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.label}>{t.amountLabel}</Text>
                <TextInput
                  style={s.input}
                  value={formatAmountInput(amountPaid)}
                  onChangeText={(v) => setAmountPaid(parseAmountInput(v))}
                  placeholder="0"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  testID="external-input-amount"
                />
              </View>
            </View>

            {hasCreditCard && (
              <View style={s.field}>
                <Text style={s.label}>{t.paymentMethodLabel}</Text>
                <View style={s.chipWrap}>
                  <Pressable
                    style={[s.chip, paymentMethod === "CASH" && s.chipActive]}
                    onPress={() => applyPaymentMethod("CASH")}
                    testID="chip-pay-cash"
                  >
                    <Text
                      style={[
                        s.chipText,
                        paymentMethod === "CASH" && s.chipTextActive,
                      ]}
                    >
                      {t.payCash}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[
                      s.chip,
                      paymentMethod === "CREDIT_CARD" && s.chipActive,
                    ]}
                    onPress={() => applyPaymentMethod("CREDIT_CARD")}
                    testID="chip-pay-credit"
                  >
                    <Text
                      style={[
                        s.chipText,
                        paymentMethod === "CREDIT_CARD" && s.chipTextActive,
                      ]}
                    >
                      {t.payCredit}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            <View style={s.field}>
              <Text style={s.label}>{t.currencyLabel}</Text>
              {paymentMethod === "CREDIT_CARD" ? (
                // Credit charges are always in the card's (base) currency, so
                // the picker is replaced by a locked read-only value.
                <View style={s.lockedCurrencyRow} testID="external-currency-locked">
                  <Feather name="lock" size={13} color={colors.mutedForeground} />
                  <Text style={s.lockedCurrencyText}>
                    {getCurrencySymbol(currency)} {currency}
                  </Text>
                </View>
              ) : (
                <View style={s.chipWrap}>
                  {currencyOptions.map((c) => (
                    <Pressable
                      key={c}
                      style={[s.chip, currency === c && s.chipActive]}
                      onPress={() => applyCurrency(c)}
                      testID={`external-currency-${c}`}
                    >
                      <Text style={[s.chipText, currency === c && s.chipTextActive]}>
                        {getCurrencySymbol(c)} {c}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>

            {currency !== "LAK" && (
              <View style={s.field}>
                <Text style={s.label}>{t.rateLabel(currency)}</Text>
                <TextInput
                  style={s.input}
                  value={exchangeRate}
                  onChangeText={(v) => {
                    setExchangeRate(v.replace(/[^0-9.]/g, ""));
                    setNoRateWarning(false);
                    manualRateRef.current = true;
                  }}
                  keyboardType="decimal-pad"
                  testID="external-input-rate"
                />
                {noRateWarning && (
                  <Text style={s.rateWarning} testID="external-rate-warning">
                    {t.noRateWarning(currency)}
                  </Text>
                )}
                {showLiveRateHint && liveRate != null && (
                  <Text style={s.liveRateHint} testID="external-live-rate">
                    {t.liveRateHint(liveRate)}{" "}
                    <Text
                      style={s.liveRateAction}
                      onPress={applyLiveRate}
                      testID="external-use-live-rate"
                    >
                      {t.useLiveRate}
                    </Text>
                  </Text>
                )}
              </View>
            )}

            <View style={s.totalRow}>
              <Text style={s.totalLabel}>{t.totalLak}</Text>
              <Text style={s.totalValue} testID="external-amount-lak">
                ₭{amountLak.toLocaleString("en-US")}
              </Text>
            </View>

            <Pressable
              style={({ pressed }) => [
                s.submitBtn,
                busy && s.disabled,
                pressed && { opacity: 0.85 },
              ]}
              onPress={handleSubmit}
              disabled={busy}
              testID="external-save-expense"
            >
              {busy ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text style={s.submitText}>{isEdit ? t.saveEdit : t.save}</Text>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      {/* Full-size receipt preview for a tapped in-form thumbnail */}
      <ReceiptViewerModal
        objectPath={viewerAttachment ? viewerAttachment.attachment.fileUrl : null}
        fileType={viewerAttachment?.attachment.fileType}
        onClose={() => setViewerAttachment(null)}
      />
    </Modal>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: "flex-end" },
    sheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      maxHeight: "92%",
      paddingTop: 12,
    },
    handleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 20,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    scroll: { padding: 20, gap: 16 },
    captureRow: { flexDirection: "row", gap: 12 },
    captureBtn: {
      flex: 1,
      height: 46,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    captureText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
    statusText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    thumbRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    thumb: {
      width: 64,
      height: 64,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    thumbPress: {
      width: "100%",
      height: "100%",
      alignItems: "center",
      justifyContent: "center",
    },
    thumbImg: { width: "100%", height: "100%" },
    thumbRemove: {
      position: "absolute",
      top: 2,
      right: 2,
      width: 20,
      height: 20,
      borderRadius: 10,
      // Badge floats on the thumbnail image, so it stays a dark scrim in both
      // schemes and its "x" glyph stays white.
      backgroundColor: colors.overlay,
      alignItems: "center",
      justifyContent: "center",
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
      paddingVertical: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 15,
    },
    textarea: { minHeight: 70, textAlignVertical: "top" },
    chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    chipTextActive: { color: colors.primaryForeground },
    lockedCurrencyRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
      alignSelf: "flex-start",
    },
    lockedCurrencyText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    nudge: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primaryText,
      borderRadius: colors.radius,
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
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.primaryText,
    },
    totalRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    totalLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    totalValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    submitBtn: {
      height: 52,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
    },
    submitText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    disabled: { opacity: 0.5 },
    rateWarning: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.warning,
    },
    liveRateHint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    liveRateAction: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.primaryText,
      textDecorationLine: "underline",
    },
  });
}
