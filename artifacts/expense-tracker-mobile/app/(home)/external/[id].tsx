import {
  useGetExternalTrip,
  useCreateExternalActivity,
  useUpdateExternalActivity,
  useDeleteExternalActivity,
  useDeleteExternalExpense,
  useUpdateExternalTrip,
  useRemapExternalCurrency,
  useDeleteTrip,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import type { ExternalExpense, ExternalExchangeRate, ExternalActivity } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showAlert, showConfirm, showMenu } from "@/utils/alert";
import { ExternalExpenseSheet } from "@/components/ExternalExpenseSheet";
import { ExternalShareSheet } from "@/components/ExternalShareSheet";
import { ReceiptViewerModal } from "@/components/ReceiptViewerModal";
import { useColors } from "@/hooks/useColors";
import { parseLocalDate } from "@/utils/date";
import { useI18n } from "@/i18n";
import { getDestinationEmoji } from "@/constants/destinations";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en-US")}`;
}

function fmtForeignAmount(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function fmtDate(d: string): string {
  const date = parseLocalDate(d);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function fmtDateShort(d: string): string {
  const date = new Date(`${d}T00:00:00`);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

function diffDays(a: string, b: string): number {
  const da = new Date(`${a}T00:00:00`).getTime();
  const db = new Date(`${b}T00:00:00`).getTime();
  return Math.round((da - db) / 86400000);
}

export default function ExternalTripDetail() {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const s = makeStyles(colors);

  const params = useLocalSearchParams<{ id: string }>();
  const tripId = params.id ? Number(params.id) : 0;

  const { data, isLoading, isError, refetch } = useGetExternalTrip(tripId);

  const { mutateAsync: createActivity, isPending: addingActivity } =
    useCreateExternalActivity();
  const { mutateAsync: updateActivity } = useUpdateExternalActivity();
  const { mutateAsync: deleteActivity } = useDeleteExternalActivity();
  const { mutateAsync: deleteExpense } = useDeleteExternalExpense();
  const { mutateAsync: updateTrip, isPending: savingRates } =
    useUpdateExternalTrip();
  const { mutateAsync: remapCurrency, isPending: remapping } =
    useRemapExternalCurrency();
  const { mutateAsync: deleteTrip } = useDeleteTrip();

  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExternalExpense | null>(null);
  // Read-only detail view: reopen a recorded expense to see its details and
  // attached receipt without entering edit mode (also the only way view-only
  // users can open the receipt).
  const [viewingExpense, setViewingExpense] = useState<ExternalExpense | null>(null);
  const [viewerAttachmentPath, setViewerAttachmentPath] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityAmount, setNewActivityAmount] = useState("");
  const [newActivityDayNumber, setNewActivityDayNumber] = useState<number | null>(null);
  const newActivityNameRef = useRef<TextInput>(null);
  const [editingActivityId, setEditingActivityId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDayNumber, setEditDayNumber] = useState<number | null>(null);

  // Exchange rate editor state
  const [ratesModalOpen, setRatesModalOpen] = useState(false);
  const [draftRates, setDraftRates] = useState<ExternalExchangeRate[]>([]);
  const [draftRateInputs, setDraftRateInputs] = useState<Record<string, string>>({});
  const [newCurrency, setNewCurrency] = useState("");
  const [newRate, setNewRate] = useState("");
  const [expenseCurrencyCounts, setExpenseCurrencyCounts] = useState<
    Record<string, number>
  >({});
  // Remap picker state
  const [remapPickerVisible, setRemapPickerVisible] = useState(false);
  const [remapFromCurrency, setRemapFromCurrency] = useState<string>("");

  function isRateStringValid(s: string): boolean {
    if (!s.trim()) return false;
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0;
  }

  function isAmountStringInvalid(s: string): boolean {
    if (s.trim() === "") return false;
    const n = Number(s.replace(/,/g, ""));
    return !Number.isFinite(n) || n <= 0;
  }

  const hasInvalidRate = draftRates.some(
    (r) => !isRateStringValid(draftRateInputs[r.currency] ?? ""),
  );

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: getGetExternalTripQueryKey(tripId),
    });
    await queryClient.invalidateQueries({
      queryKey: getListExternalTripsQueryKey(),
    });
  }

  function openRatesModal(currentRates: ExternalExchangeRate[]) {
    const rates = currentRates.map((r) => ({ ...r }));
    setDraftRates(rates);
    setDraftRateInputs(
      Object.fromEntries(rates.map((r) => [r.currency, String(r.rate)])),
    );
    setNewCurrency("");
    setNewRate("");
    const counts: Record<string, number> = {};
    for (const e of data?.expenses ?? []) {
      if (e.currency && e.currency !== "LAK") {
        counts[e.currency] = (counts[e.currency] ?? 0) + 1;
      }
    }
    setExpenseCurrencyCounts(counts);
    setRatesModalOpen(true);
  }

  function handleAddDraftRate() {
    const currency = newCurrency.trim().toUpperCase();
    if (!currency) return;
    if (!isRateStringValid(newRate)) {
      showAlert(t.errorTitle, t.invalidRate);
      return;
    }
    if (draftRates.some((r) => r.currency === currency)) {
      showAlert(t.errorTitle, t.duplicateCurrency);
      return;
    }
    const rate = Number(newRate.replace(/,/g, ""));
    setDraftRates((prev) => [...prev, { currency, rate }]);
    setDraftRateInputs((prev) => ({ ...prev, [currency]: newRate }));
    setNewCurrency("");
    setNewRate("");
  }

  function removeDraftRate(currency: string) {
    setDraftRates((prev) => prev.filter((r) => r.currency !== currency));
    setDraftRateInputs((prev) => {
      const next = { ...prev };
      delete next[currency];
      return next;
    });
  }

  async function handleConfirmRemap(fromCurrency: string, toCurrency: string) {
    try {
      await remapCurrency({ tripId, data: { fromCurrency, toCurrency } });
      setExpenseCurrencyCounts((prev) => {
        const next = { ...prev };
        const moved = next[fromCurrency] ?? 0;
        delete next[fromCurrency];
        if (moved > 0) next[toCurrency] = (next[toCurrency] ?? 0) + moved;
        return next;
      });
      removeDraftRate(fromCurrency);
      setRemapPickerVisible(false);
      setRemapFromCurrency("");
      await refresh();
      showAlert(t.remapSuccess(fromCurrency, toCurrency));
    } catch (err) {
      const apiMsg = (err as { data?: { error?: unknown } })?.data?.error;
      const detail = typeof apiMsg === "string" && apiMsg ? apiMsg : t.remapFail;
      showAlert(t.errorTitle, detail);
    }
  }

  function handleRemoveDraftRate(currency: string) {
    const usedCount = expenseCurrencyCounts[currency] ?? 0;
    if (usedCount > 0) {
      const targets = draftRates.filter((r) => r.currency !== currency);
      showMenu(
        t.removeRateInUseConfirm(usedCount, currency),
        undefined,
        [
          {
            text: t.keepRate,
            style: "cancel",
          },
          ...(targets.length > 0
            ? [{
                text: t.remapExpenses,
                style: "default" as const,
                onPress: () => {
                  setRemapFromCurrency(currency);
                  setRemapPickerVisible(true);
                },
              }]
            : []),
          {
            text: t.removeRateAnyway,
            style: "destructive" as const,
            onPress: () => removeDraftRate(currency),
          },
        ],
      );
      return;
    }
    removeDraftRate(currency);
  }

  function handleEditDraftRate(currency: string, value: string) {
    setDraftRateInputs((prev) => ({ ...prev, [currency]: value }));
    const rate = Number(value.replace(/,/g, ""));
    setDraftRates((prev) =>
      prev.map((r) => (r.currency === currency ? { ...r, rate } : r)),
    );
  }

  async function handleSaveRates() {
    for (const r of draftRates) {
      if (!Number.isFinite(r.rate) || r.rate <= 0) {
        showAlert(t.errorTitle, t.invalidRate);
        return;
      }
    }
    try {
      await updateTrip({ tripId, data: { exchangeRates: draftRates } });
      setRatesModalOpen(false);
      await refresh();
    } catch {
      showAlert(t.errorTitle, t.rateSaveFailed);
    }
  }

  function applySuggestion(key: string, label: string) {
    if (key === "other") {
      setNewActivityName("");
      requestAnimationFrame(() => newActivityNameRef.current?.focus());
      return;
    }
    const alreadyExists = (data?.activities ?? []).some(
      (a) => a.name.trim().toLowerCase() === label.toLowerCase(),
    );
    if (alreadyExists) {
      showAlert(t.errorTitle, t.activityAlreadyExists);
      return;
    }
    setNewActivityName(label);
    requestAnimationFrame(() => newActivityNameRef.current?.focus());
  }

  async function handleAddActivity() {
    if (!newActivityName.trim()) return;
    if (isAmountStringInvalid(newActivityAmount)) return;
    try {
      await createActivity({
        tripId,
        data: {
          name: newActivityName.trim(),
          plannedAmount:
            newActivityAmount.trim() === ""
              ? null
              : Number(newActivityAmount.replace(/,/g, "")),
          dayNumber: newActivityDayNumber ?? undefined,
        },
      });
      setNewActivityName("");
      setNewActivityAmount("");
      setNewActivityDayNumber(null);
      await refresh();
    } catch {
      showAlert(t.errorTitle, t.addFailed);
    }
  }

  function startEditActivity(id: number, name: string, amount: number | null, dayNumber: number | null) {
    setEditingActivityId(id);
    setEditName(name);
    setEditAmount(amount != null ? String(amount) : "");
    setEditDayNumber(dayNumber);
  }

  async function saveEditActivity(id: number) {
    if (!editName.trim()) return;
    if (isAmountStringInvalid(editAmount)) return;
    try {
      await updateActivity({
        activityId: id,
        data: {
          name: editName.trim(),
          plannedAmount:
            editAmount.trim() === "" ? null : Number(editAmount.replace(/,/g, "")),
          dayNumber: editDayNumber,
        },
      });
      setEditingActivityId(null);
      await refresh();
    } catch {
      showAlert(t.errorTitle, t.editFailed);
    }
  }

  function handleDeleteActivity(id: number) {
    showConfirm(t.deleteActivityConfirm, undefined, async () => {
      try {
        await deleteActivity({ activityId: id });
        await refresh();
      } catch {
        showAlert(t.errorTitle, t.deleteFailed);
      }
    }, { confirmText: t.delete, cancelText: t.cancel, destructive: true });
  }

  function handleDeleteExpense(id: number) {
    showConfirm(t.deleteExpenseConfirm, undefined, async () => {
      try {
        await deleteExpense({ expenseId: id });
        await refresh();
      } catch {
        showAlert(t.errorTitle, t.deleteFailed);
      }
    }, { confirmText: t.delete, cancelText: t.cancel, destructive: true });
  }

  function handleDeleteTrip(tripName: string) {
    if (Platform.OS === "web") {
      if (globalThis.confirm(`${t.deleteTripConfirmTitle}\n\n${t.deleteTripConfirmDesc(tripName)}`)) {
        performDeleteTrip();
      }
      return;
    }
    Alert.alert(
      t.deleteTripConfirmTitle,
      t.deleteTripConfirmDesc(tripName),
      [
        { text: t.cancel, style: "cancel" },
        {
          text: t.deleteTripLabel,
          style: "destructive",
          onPress: performDeleteTrip,
        },
      ],
    );
  }

  async function performDeleteTrip() {
    try {
      await deleteTrip({ tripId });
      await queryClient.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      router.replace("/(home)/external" as never);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const msg = status === 403 || status === 400
        ? t.deleteTripStatusError
        : t.deleteTripError;
      if (Platform.OS === "web") {
        globalThis.alert(msg);
      } else {
        Alert.alert(msg);
      }
    }
  }

  if (isLoading) {
    return (
      <View style={[s.container, s.center]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={[s.container, s.center, { gap: 16 }]}>
        <Text style={s.notFound}>{t.notFound}</Text>
        <View style={s.errorActions}>
          <Pressable
            style={({ pressed }) => [s.retryBtn, pressed && { opacity: 0.85 }]}
            onPress={() => refetch()}
            testID="external-detail-retry"
          >
            <Feather name="refresh-cw" size={16} color={colors.primaryForeground} />
            <Text style={s.retryText}>{t.retry}</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.8 }]}
            onPress={() => router.replace("/(home)/external" as never)}
          >
            <Feather name="arrow-left" size={16} color={colors.foreground} />
            <Text style={s.backText}>{t.back}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { trip, activities, expenses, summary } = data;
  const planBaseline =
    summary.plannedTotal > 0
      ? summary.plannedTotal
      : trip.totalCash != null && trip.totalCash > 0
        ? trip.totalCash
        : 0;
  const remaining = planBaseline - summary.actualTotal;
  const overallOver = summary.actualTotal > planBaseline;
  const overallPct = planBaseline > 0
    ? Math.min(Math.round((summary.actualTotal / planBaseline) * 100), 100)
    : 0;

  const canEdit = trip.permission !== "VIEW";
  const isOwner = trip.isOwner;

  // When the plan's budget is in a foreign currency, show amounts in that
  // currency first with the kip (₭) equivalent underneath. All amounts are
  // stored in LAK, so we divide by the base-currency rate for display.
  //
  // CONTRACT — "derive foreign display from the stored rate":
  //   foreignShown = storedLak / baseRate
  // The base rate is a *display lens*, not a stored amount. If a traveler edits
  // it mid-trip, the foreign figures MUST shift while the kip totals (source of
  // truth) stay fixed. Do NOT store the foreign amount or couple the kip line to
  // the rate. Pinned by external.detail.rateeditrecompute.test.tsx.
  const isForeignBase = trip.baseCurrency !== "LAK";
  const baseRate = isForeignBase
    ? (trip.exchangeRates.find((r) => r.currency === trip.baseCurrency)?.rate ?? null)
    : null;
  const showBase = isForeignBase && baseRate != null && baseRate > 0;

  /** Inline "USD 200 (≈ ₭3,300,000)" when a foreign base currency applies, else "₭…". */
  function fmtMoneyInline(lak: number): string {
    if (showBase && baseRate) {
      return `${fmtForeignAmount(trip.baseCurrency, lak / baseRate)} (${t.approxKip(
        Math.round(lak).toLocaleString("en-US"),
      )})`;
    }
    return fmtLak(lak);
  }

  /** Stacked total: foreign value (bold) with kip equivalent below, or kip only. */
  function MoneyStacked({
    lak,
    testID,
    over = false,
  }: {
    lak: number;
    testID: string;
    over?: boolean;
  }) {
    if (showBase && baseRate) {
      return (
        <View>
          <Text
            style={[s.summaryValue, over && { color: colors.destructive }]}
            testID={testID}
          >
            {fmtForeignAmount(trip.baseCurrency, lak / baseRate)}
          </Text>
          <Text style={s.summaryValueKip} testID={`${testID}-kip`}>
            {t.approxKip(Math.round(lak).toLocaleString("en-US"))}
          </Text>
        </View>
      );
    }
    return (
      <Text
        style={[s.summaryValue, over && { color: colors.destructive }]}
        testID={testID}
      >
        {fmtLak(lak)}
      </Text>
    );
  }

  // Group activities by dayNumber for day-split display
  const hasDaySplit = activities.some((a) => a.dayNumber != null);
  const generalActivities: ExternalActivity[] = [];
  const dayActivitiesMap = new Map<number, ExternalActivity[]>();
  for (const a of activities) {
    if (a.dayNumber != null) {
      const list = dayActivitiesMap.get(a.dayNumber) ?? [];
      list.push(a);
      dayActivitiesMap.set(a.dayNumber, list);
    } else {
      generalActivities.push(a);
    }
  }
  const sortedDayNumbers = Array.from(dayActivitiesMap.keys()).sort((a, b) => a - b);

  const tripStart = trip.startDate.includes("T") ? trip.startDate.split("T")[0] : trip.startDate;
  const tripEnd = trip.endDate.includes("T") ? trip.endDate.split("T")[0] : trip.endDate;
  const tripLength = diffDays(tripEnd, tripStart) + 1;

  // Per-activity foreign-currency totals derived from already-fetched expenses.
  // Map: activityId -> [{currency, amount}] (non-LAK only).
  const activityCurrencyTotals = new Map<number, { currency: string; amount: number }[]>();
  for (const e of expenses) {
    if (e.activityId == null || e.currency === "LAK") continue;
    const list = activityCurrencyTotals.get(e.activityId) ?? [];
    const found = list.find((c) => c.currency === e.currency);
    if (found) {
      found.amount += e.amountPaid;
    } else {
      list.push({ currency: e.currency, amount: e.amountPaid });
    }
    activityCurrencyTotals.set(e.activityId, list);
  }

  // Group expenses by day relative to trip start
  interface ExpenseGroup {
    label: string;
    expenses: ExternalExpense[];
    total: number;
  }
  const expenseGroups: ExpenseGroup[] = [];
  const otherExpenses: ExternalExpense[] = [];

  if (expenses.length > 0) {
    const dayMap = new Map<number, ExternalExpense[]>();
    const endDayNum = diffDays(tripEnd, tripStart) + 1;
    for (const e of expenses) {
      // Prefer the day the user explicitly tagged the expense with; fall back to
      // deriving it from the expense date for older/untagged rows.
      const rawDate = e.expenseDate.includes("T") ? e.expenseDate.split("T")[0] : e.expenseDate;
      const dayNum = e.dayNumber ?? diffDays(rawDate, tripStart) + 1;
      if (dayNum < 1 || dayNum > endDayNum) {
        otherExpenses.push(e);
      } else {
        const list = dayMap.get(dayNum) ?? [];
        list.push(e);
        dayMap.set(dayNum, list);
      }
    }
    const sortedDays = Array.from(dayMap.keys()).sort((a, b) => a - b);
    for (const dn of sortedDays) {
      const dayExpenses = dayMap.get(dn)!;
      const dateStr = addDays(tripStart, dn - 1);
      expenseGroups.push({
        label: t.dayGroup(dn, fmtDateShort(dateStr)),
        expenses: dayExpenses,
        total: dayExpenses.reduce((sum, e) => sum + e.amountLak, 0),
      });
    }
    if (otherExpenses.length > 0) {
      expenseGroups.push({
        label: t.otherGroup,
        expenses: otherExpenses,
        total: otherExpenses.reduce((sum, e) => sum + e.amountLak, 0),
      });
    }
  }
  const useGroupedExpenses = expenseGroups.length > 0;

  function slotLabel(slot: string): string {
    return slot === "morning"
      ? t.slotMorning
      : slot === "noon"
        ? t.slotNoon
        : slot === "night"
          ? t.slotNight
          : slot;
  }

  // Order a day's expenses into time-slot subgroups (morning → noon → night),
  // with any untagged expenses last, so the detail view reads chronologically.
  function slotSubgroups(
    rows: ExternalExpense[],
  ): { slot: string | null; rows: ExternalExpense[] }[] {
    const order = ["morning", "noon", "night"];
    const buckets = new Map<string | null, ExternalExpense[]>();
    for (const e of rows) {
      const key = e.timeSlot ?? null;
      const list = buckets.get(key) ?? [];
      list.push(e);
      buckets.set(key, list);
    }
    const out: { slot: string | null; rows: ExternalExpense[] }[] = [];
    for (const sl of order) {
      if (buckets.has(sl)) out.push({ slot: sl, rows: buckets.get(sl)! });
    }
    if (buckets.has(null)) out.push({ slot: null, rows: buckets.get(null)! });
    return out;
  }

  function ActivityItem({ a }: { a: ExternalActivity }) {
    const isEditing = editingActivityId === a.id;
    const actOver = a.plannedAmount != null && a.actualLak > a.plannedAmount;
    const actPct = a.plannedAmount != null && a.plannedAmount > 0
      ? Math.min((a.actualLak / a.plannedAmount) * 100, 100)
      : 0;
    const barColor = actOver ? colors.destructive : actPct >= 80 ? "#f59e0b" : colors.primary;

    return (
      <View style={s.activityRow} testID={`external-activity-${a.id}`}>
        {isEditing ? (
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <TextInput
                style={[s.input, { flex: 1, height: 40 }]}
                value={editName}
                onChangeText={setEditName}
                testID={`external-edit-activity-name-${a.id}`}
              />
              <View>
                <TextInput
                  style={[s.input, { width: 80, height: 40 }]}
                  value={editAmount}
                  onChangeText={(v) => setEditAmount(v.replace(/[^0-9.]/g, ""))}
                  placeholder={t.budgetPlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  testID={`external-edit-activity-amount-${a.id}`}
                />
                {isAmountStringInvalid(editAmount) && (
                  <Text style={s.amountError}>{t.invalidBudget}</Text>
                )}
              </View>
              <Pressable
                style={[s.iconAction, isAmountStringInvalid(editAmount) && { opacity: 0.4 }]}
                onPress={() => saveEditActivity(a.id)}
                hitSlop={6}
                testID={`external-save-activity-${a.id}`}
              >
                <Feather name="check" size={18} color={colors.primary} />
              </Pressable>
              <Pressable
                style={s.iconAction}
                onPress={() => setEditingActivityId(null)}
                hitSlop={6}
                testID={`external-cancel-activity-${a.id}`}
              >
                <Feather name="x" size={18} color={colors.mutedForeground} />
              </Pressable>
            </View>
            {hasDaySplit && (
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                <Text style={s.suggestLabel}>{t.dayPickerLabel}:</Text>
                <Pressable
                  style={[
                    s.chip,
                    editDayNumber === null && { backgroundColor: colors.primary, borderColor: colors.primary },
                  ]}
                  onPress={() => setEditDayNumber(null)}
                  testID={`external-day-chip-none-${a.id}`}
                >
                  <Text style={[s.chipText, editDayNumber === null && { color: colors.primaryForeground }]}>
                    {t.generalSection}
                  </Text>
                </Pressable>
                {Array.from({ length: tripLength }, (_, i) => {
                  const dn = i + 1;
                  const dateStr = addDays(tripStart, i);
                  const selected = editDayNumber === dn;
                  return (
                    <Pressable
                      key={dn}
                      style={[
                        s.chip,
                        selected && { backgroundColor: colors.primary, borderColor: colors.primary },
                      ]}
                      onPress={() => setEditDayNumber(dn)}
                      testID={`external-day-chip-${dn}-${a.id}`}
                    >
                      <Text style={[s.chipText, selected && { color: colors.primaryForeground }]}>
                        {t.daySection(dn, fmtDateShort(dateStr))}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        ) : (
          <View style={{ flex: 1, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ flex: 1 }}>
                <Text style={s.activityName} numberOfLines={1}>{a.name}</Text>
                <Text style={s.activityMeta}>
                  {t.planLabel}:{" "}
                  {a.plannedAmount != null ? fmtMoneyInline(a.plannedAmount) : "—"} ·{" "}
                  {t.actualLabel}: {fmtMoneyInline(a.actualLak)}
                  {actOver ? ` · ${t.overBudget}` : ""}
                </Text>
                {(activityCurrencyTotals.get(a.id) ?? []).length > 0 && (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                    {(activityCurrencyTotals.get(a.id) ?? []).map((c) => (
                      <View key={c.currency} style={s.currencyChip}>
                        <Text style={s.currencyChipText}>
                          {fmtForeignAmount(c.currency, c.amount)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
              {canEdit && (
                <>
                  <Pressable
                    style={s.iconAction}
                    onPress={() => startEditActivity(a.id, a.name, a.plannedAmount, a.dayNumber ?? null)}
                    hitSlop={6}
                    testID={`external-edit-activity-${a.id}`}
                  >
                    <Feather name="edit-2" size={15} color={colors.mutedForeground} />
                  </Pressable>
                  <Pressable
                    style={s.iconAction}
                    onPress={() => handleDeleteActivity(a.id)}
                    hitSlop={6}
                    testID={`external-delete-activity-${a.id}`}
                  >
                    <Feather name="trash-2" size={15} color={colors.destructive} />
                  </Pressable>
                </>
              )}
            </View>
            {a.plannedAmount != null && a.plannedAmount > 0 && (
              <View style={s.budgetBarTrack}>
                <View
                  style={[
                    s.budgetBarFill,
                    { width: `${actPct}%` as `${number}%`, backgroundColor: barColor },
                  ]}
                />
              </View>
            )}
          </View>
        )}
      </View>
    );
  }

  function ExpenseItem({ e }: { e: ExternalExpense }) {
    return (
      <View style={s.expenseRow} testID={`external-expense-${e.id}`}>
        <Pressable
          style={s.expenseTapArea}
          onPress={() => setViewingExpense(e)}
          testID={`external-expense-open-${e.id}`}
        >
          <View style={{ flex: 1 }}>
            <View style={s.expenseTitleRow}>
              <Text style={s.expenseCategory} numberOfLines={1}>{e.category}</Text>
              {e.timeSlot && (
                <View style={s.slotBadge}>
                  <Text style={s.slotBadgeText}>{slotLabel(e.timeSlot)}</Text>
                </View>
              )}
              {e.attachments.length > 0 && (
                <Feather
                  name={
                    e.attachments[0].fileType.toLowerCase().includes("pdf")
                      ? "file-text"
                      : "image"
                  }
                  size={13}
                  color={colors.mutedForeground}
                />
              )}
            </View>
            {e.remark ? (
              <Text style={s.expenseRemark} numberOfLines={1}>{e.remark}</Text>
            ) : null}
            <Text style={s.expenseMeta} numberOfLines={1}>
              {fmtDate(e.expenseDate)}
              {e.activityName ? ` · ${e.activityName}` : ""}
            </Text>
          </View>
          {e.currency !== "LAK" ? (
            <View style={{ alignItems: "flex-end" }}>
              <Text style={s.expenseAmount}>
                {fmtForeignAmount(e.currency, e.amountPaid)}
              </Text>
              <Text style={s.expenseAmountKip}>
                {t.approxKip(Math.round(e.amountLak).toLocaleString("en-US"))}
              </Text>
            </View>
          ) : (
            <Text style={s.expenseAmount}>{fmtLak(e.amountLak)}</Text>
          )}
        </Pressable>
        {canEdit && (
          <>
            <Pressable
              style={s.iconAction}
              onPress={() => {
                setEditingExpense(e);
                setExpenseSheetOpen(true);
              }}
              hitSlop={6}
              testID={`external-edit-expense-${e.id}`}
            >
              <Feather name="edit-2" size={15} color={colors.mutedForeground} />
            </Pressable>
            <Pressable
              style={s.iconAction}
              onPress={() => handleDeleteExpense(e.id)}
              hitSlop={6}
              testID={`external-delete-expense-${e.id}`}
            >
              <Feather name="trash-2" size={15} color={colors.destructive} />
            </Pressable>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={s.container}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: insets.bottom + 100 }}
      >
        <View style={s.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.tripName}>{trip.tripName}</Text>
            <View style={s.metaWrap}>
              {trip.destination ? (
                <View style={s.metaRow}>
                  <Feather name="map-pin" size={13} color={colors.mutedForeground} />
                  <Text style={s.metaText}>
                    {getDestinationEmoji(trip.destination)
                      ? `${getDestinationEmoji(trip.destination)} ${trip.destination}`
                      : trip.destination}
                  </Text>
                </View>
              ) : null}
              <View style={s.metaRow}>
                <Feather name="calendar" size={13} color={colors.mutedForeground} />
                <Text style={s.metaText}>
                  {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)}
                </Text>
              </View>
            </View>
          </View>
          <View style={{ gap: 8, alignItems: "flex-end" }}>
            {!canEdit && (
              <View style={s.viewOnlyBadge} testID="external-view-only-badge">
                <Feather name="eye" size={12} color={colors.mutedForeground} />
                <Text style={s.viewOnlyBadgeText}>{t.viewOnly}</Text>
              </View>
            )}
            {isOwner && (
              <Pressable
                style={({ pressed }) => [s.editRatesBtn, pressed && { opacity: 0.8 }]}
                onPress={() => setShareModalOpen(true)}
                testID="external-share-btn"
              >
                <Feather name="users" size={14} color={colors.foreground} />
                <Text style={s.editRatesBtnText}>{t.share}</Text>
              </Pressable>
            )}
            {canEdit && (
              <Pressable
                style={({ pressed }) => [s.editRatesBtn, pressed && { opacity: 0.8 }]}
                onPress={() => openRatesModal(trip.exchangeRates)}
                testID="external-edit-rates-btn"
              >
                <Feather name="refresh-cw" size={14} color={colors.foreground} />
                <Text style={s.editRatesBtnText}>{t.editRates}</Text>
              </Pressable>
            )}
            {isOwner && (
              <Pressable
                style={({ pressed }) => [s.deleteTripBtn, pressed && { opacity: 0.8 }]}
                onPress={() => handleDeleteTrip(trip.tripName)}
                testID="external-delete-trip-btn"
              >
                <Feather name="trash-2" size={14} color={colors.destructive} />
                <Text style={s.deleteTripBtnText}>{t.deleteTripLabel}</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Exchange rate chips */}
        {trip.exchangeRates.length > 0 && (
          <View style={s.ratesRow}>
            {trip.exchangeRates.map((r) => (
              <View key={r.currency} style={s.rateChip}>
                <Text style={s.rateChipText}>
                  1 {r.currency} = {r.rate.toLocaleString("en-US")} ₭
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Overall budget bar */}
        <View style={s.card}>
          <View style={s.summaryRow}>
            <View style={s.summaryCard}>
              <Text style={s.summaryLabel}>{t.planned}</Text>
              <MoneyStacked lak={planBaseline} testID="external-planned-total" />
            </View>
            <View style={s.summaryCard}>
              <Text style={s.summaryLabel}>{t.actual}</Text>
              <MoneyStacked lak={summary.actualTotal} testID="external-actual-total" />
            </View>
            <View style={s.summaryCard}>
              <Text style={s.summaryLabel}>{t.remaining}</Text>
              <MoneyStacked lak={remaining} testID="external-remaining-total" over={overallOver} />
            </View>
          </View>
          {planBaseline > 0 && (
            <View style={{ gap: 4 }}>
              <View style={s.budgetBarTrack}>
                <View
                  style={[
                    s.budgetBarFill,
                    {
                      width: `${overallPct}%` as `${number}%`,
                      backgroundColor: overallOver ? colors.destructive : overallPct >= 80 ? "#f59e0b" : colors.primary,
                    },
                  ]}
                />
              </View>
              <Text style={[s.budgetBarLabel, overallOver && { color: colors.destructive }]}>
                {overallOver
                  ? `${t.overBudget} (+${fmtMoneyInline(summary.actualTotal - planBaseline)})`
                  : t.budgetUsed(overallPct)}
              </Text>
            </View>
          )}
          {summary.currencyTotals.filter((c) => c.currency !== "LAK").length > 0 && (
            <View style={s.currencyRow}>
              {summary.currencyTotals
                .filter((c) => c.currency !== "LAK")
                .map((c) => (
                  <View key={c.currency} style={s.currencyChip}>
                    <Text style={s.currencyChipText}>{fmtForeignAmount(c.currency, c.amount)}</Text>
                  </View>
                ))}
            </View>
          )}
          {trip.totalCash != null && trip.totalCash > 0 && (
            <View style={s.totalCashRow}>
              <Text style={s.muted}>{t.totalCashDisplay}</Text>
              <Text style={s.totalCashValue} testID="text-total-cash">
                {fmtMoneyInline(trip.totalCash)}
              </Text>
            </View>
          )}
        </View>

        {/* Activities */}
        <View style={s.card}>
          <Text style={s.cardTitle}>{t.activitiesPlanVsActual}</Text>
          {activities.length === 0 ? (
            <Text style={s.muted}>{t.noActivities}</Text>
          ) : hasDaySplit ? (
            <View style={{ gap: 12 }}>
              {generalActivities.length > 0 && (
                <View style={{ gap: 6 }} testID="external-activity-section-general">
                  <Text style={s.daySectionLabel}>{t.generalSection}</Text>
                  {generalActivities.map((a) => <ActivityItem key={a.id} a={a} />)}
                </View>
              )}
              {sortedDayNumbers.map((dn) => {
                const tripStart = trip.startDate.includes("T") ? trip.startDate.split("T")[0] : trip.startDate;
                const dateStr = addDays(tripStart, dn - 1);
                return (
                  <View key={dn} style={{ gap: 6 }} testID={`external-activity-section-day-${dn}`}>
                    <Text style={s.daySectionLabel}>{t.daySection(dn, fmtDateShort(dateStr))}</Text>
                    {(dayActivitiesMap.get(dn) ?? []).map((a) => <ActivityItem key={a.id} a={a} />)}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              {activities.map((a) => <ActivityItem key={a.id} a={a} />)}
            </View>
          )}

          {/* Activities totals */}
          {activities.length > 0 && (() => {
            const totalPlanned = activities.reduce((s, a) => s + (a.plannedAmount ?? 0), 0);
            const totalActual = activities.reduce((s, a) => s + a.actualLak, 0);
            const hasAnyPlanned = activities.some((a) => a.plannedAmount != null);
            const totalsOver = hasAnyPlanned && totalActual > totalPlanned;
            return (
              <View style={s.activitiesTotalsRow} testID="activities-totals-row">
                <Text style={s.activitiesTotalsLabel}>{t.activitiesTotalLabel}</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  {hasAnyPlanned && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                      <Text style={s.activitiesTotalsSubLabel}>{t.activitiesTotalPlanned}</Text>
                      <Text style={s.activitiesTotalsValue} testID="activities-total-planned">
                        {fmtMoneyInline(totalPlanned)}
                      </Text>
                    </View>
                  )}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                    <Text style={[s.activitiesTotalsSubLabel, totalsOver && { color: colors.destructive }]}>
                      {t.activitiesTotalActual}
                    </Text>
                    <Text
                      style={[s.activitiesTotalsValueBold, totalsOver && { color: colors.destructive }]}
                      testID="activities-total-actual"
                    >
                      {fmtMoneyInline(totalActual)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })()}

          {/* Add activity inline */}
          {canEdit && (
          <View style={{ gap: 10, marginTop: 8 }}>
            <View style={{ gap: 6 }}>
              <Text style={s.suggestLabel}>{t.activitySuggestionsLabel}</Text>
              <View style={s.chipWrap}>
                {t.activitySuggestions.map((sug) => (
                  <Pressable
                    key={sug.key}
                    style={({ pressed }) => [s.chip, (pressed || addingActivity) && { opacity: 0.6 }]}
                    onPress={() => applySuggestion(sug.key, sug.label)}
                    disabled={addingActivity}
                    testID={`external-activity-suggestion-detail-${sug.key}`}
                  >
                    <Text style={s.chipText}>{sug.label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={s.addActivityRow}>
              <TextInput
                ref={newActivityNameRef}
                style={[s.input, { flex: 1, height: 42 }]}
                value={newActivityName}
                onChangeText={setNewActivityName}
                placeholder={t.addActivityPlaceholder}
                placeholderTextColor={colors.mutedForeground}
                testID="external-new-activity-name"
              />
              <View>
                <TextInput
                  style={[s.input, { width: 80, height: 42 }]}
                  value={newActivityAmount}
                  onChangeText={(v) => setNewActivityAmount(v.replace(/[^0-9.]/g, ""))}
                  placeholder={t.budgetPlaceholder}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  testID="external-new-activity-amount"
                />
                {isAmountStringInvalid(newActivityAmount) && (
                  <Text style={s.amountError}>{t.invalidBudget}</Text>
                )}
              </View>
              <Pressable
                style={({ pressed }) => [
                  s.addActivityBtn,
                  pressed && { opacity: 0.85 },
                  (addingActivity || isAmountStringInvalid(newActivityAmount)) && { opacity: 0.5 },
                ]}
                onPress={handleAddActivity}
                disabled={addingActivity || isAmountStringInvalid(newActivityAmount)}
                testID="external-add-activity"
              >
                <Feather name="plus" size={18} color={colors.primaryForeground} />
              </Pressable>
            </View>
            {hasDaySplit && (
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                <Text style={s.suggestLabel}>{t.dayPickerLabel}:</Text>
                <Pressable
                  style={[
                    s.chip,
                    newActivityDayNumber === null && { backgroundColor: colors.primary, borderColor: colors.primary },
                  ]}
                  onPress={() => setNewActivityDayNumber(null)}
                  testID="external-new-activity-day-chip-none"
                >
                  <Text style={[s.chipText, newActivityDayNumber === null && { color: colors.primaryForeground }]}>
                    {t.generalSection}
                  </Text>
                </Pressable>
                {Array.from({ length: tripLength }, (_, i) => {
                  const dn = i + 1;
                  const dateStr = addDays(tripStart, i);
                  const selected = newActivityDayNumber === dn;
                  return (
                    <Pressable
                      key={dn}
                      style={[
                        s.chip,
                        selected && { backgroundColor: colors.primary, borderColor: colors.primary },
                      ]}
                      onPress={() => setNewActivityDayNumber(dn)}
                      testID={`external-new-activity-day-chip-${dn}`}
                    >
                      <Text style={[s.chipText, selected && { color: colors.primaryForeground }]}>
                        {t.daySection(dn, fmtDateShort(dateStr))}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </View>

      {/* Expenses */}
      <View style={s.card}>
        <Text style={s.cardTitle}>{t.expensesTitle(expenses.length)}</Text>
          {expenses.length === 0 ? (
            <Text style={s.muted}>{t.noExpenses}</Text>
          ) : useGroupedExpenses ? (
            <View style={{ gap: 12 }}>
              {expenseGroups.map((group) => (
                <View key={group.label} style={{ gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={s.daySectionLabel}>{group.label}</Text>
                    <Text style={s.daySectionSubtotal}>{t.daySubtotal(fmtLak(group.total))}</Text>
                  </View>
                  {slotSubgroups(group.expenses).map((sub) => (
                    <View key={sub.slot ?? "none"} style={{ gap: 4 }}>
                      {sub.slot && (
                        <Text style={s.slotSubheader}>{slotLabel(sub.slot)}</Text>
                      )}
                      {sub.rows.map((e) => <ExpenseItem key={e.id} e={e} />)}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              {expenses.map((e) => <ExpenseItem key={e.id} e={e} />)}
            </View>
          )}
        </View>
      </ScrollView>

      {canEdit && (
        <Pressable
          style={({ pressed }) => [
            s.fab,
            { bottom: insets.bottom + 24 },
            pressed && { opacity: 0.9 },
          ]}
          onPress={() => {
            setEditingExpense(null);
            setExpenseSheetOpen(true);
          }}
          testID="external-add-expense"
        >
          <Feather name="plus" size={20} color={colors.primaryForeground} />
          <Text style={s.fabText}>{t.addExpense}</Text>
        </Pressable>
      )}

      <ExternalExpenseSheet
        visible={expenseSheetOpen}
        tripId={tripId}
        tripStartDate={trip.startDate}
        tripEndDate={trip.endDate}
        baseCurrency={trip.baseCurrency}
        exchangeRates={trip.exchangeRates}
        expense={editingExpense}
        onClose={() => setExpenseSheetOpen(false)}
      />

      {isOwner && (
        <ExternalShareSheet
          visible={shareModalOpen}
          tripId={tripId}
          onClose={() => setShareModalOpen(false)}
        />
      )}

      {/* Read-only expense detail modal */}
      <Modal
        visible={viewingExpense !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setViewingExpense(null)}
      >
        <View style={s.modalOverlay}>
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            {viewingExpense && (
              <>
                <View style={s.detailHeader}>
                  <Text style={s.detailTitle}>{t.viewDetails}</Text>
                  <Pressable
                    onPress={() => setViewingExpense(null)}
                    hitSlop={8}
                    testID="external-detail-close"
                  >
                    <Feather name="x" size={22} color={colors.mutedForeground} />
                  </Pressable>
                </View>

                <View style={s.detailRow}>
                  <Text style={s.detailLabel}>{t.expenseTypeLabel}</Text>
                  <Text style={s.detailValue} testID="external-detail-category">
                    {viewingExpense.category}
                  </Text>
                </View>
                {viewingExpense.timeSlot ? (
                  <View style={s.detailRow}>
                    <Text style={s.detailLabel}>{t.slotLabel}</Text>
                    <Text style={s.detailValue}>
                      {slotLabel(viewingExpense.timeSlot)}
                    </Text>
                  </View>
                ) : null}
                <View style={s.detailRow}>
                  <Text style={s.detailLabel}>{t.detailDate}</Text>
                  <Text style={s.detailValue} testID="external-detail-date">
                    {fmtDate(viewingExpense.expenseDate)}
                  </Text>
                </View>
                {viewingExpense.activityName ? (
                  <View style={s.detailRow}>
                    <Text style={s.detailLabel}>{t.activityLabel}</Text>
                    <Text style={s.detailValue}>{viewingExpense.activityName}</Text>
                  </View>
                ) : null}
                <View style={s.detailRow}>
                  <Text style={s.detailLabel}>{t.detailAmount}</Text>
                  <Text style={s.detailValueStrong} testID="external-detail-amount">
                    {viewingExpense.currency !== "LAK"
                      ? `${fmtForeignAmount(viewingExpense.currency, viewingExpense.amountPaid)} · ${t.approxKip(Math.round(viewingExpense.amountLak).toLocaleString("en-US"))}`
                      : fmtLak(viewingExpense.amountLak)}
                  </Text>
                </View>
                {viewingExpense.remark ? (
                  <View style={s.detailRow}>
                    <Text style={s.detailLabel}>{t.remarkLabel}</Text>
                    <Text style={s.detailValue}>{viewingExpense.remark}</Text>
                  </View>
                ) : null}

                <Text style={s.detailAttachLabel}>{t.attachedFile}</Text>
                {viewingExpense.attachments.length > 0 ? (
                  <View style={s.detailAttachRow}>
                    {viewingExpense.attachments.map((a, i) => {
                      const isPdf = a.fileType.toLowerCase().includes("pdf");
                      return (
                        <Pressable
                          key={i}
                          style={s.detailAttachThumb}
                          onPress={() => setViewerAttachmentPath(a.fileUrl)}
                          testID={`external-detail-attachment-${i}`}
                        >
                          <Feather
                            name={isPdf ? "file-text" : "image"}
                            size={22}
                            color={colors.mutedForeground}
                          />
                          {isPdf ? (
                            <Text style={s.detailAttachThumbText}>{t.openFile}</Text>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={s.detailNoAttach} testID="external-detail-no-attachment">
                    {t.noAttachment}
                  </Text>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>

      <ReceiptViewerModal
        objectPath={viewerAttachmentPath}
        onClose={() => setViewerAttachmentPath(null)}
      />

      {/* Remap-currency picker modal */}
      <Modal
        visible={remapPickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setRemapPickerVisible(false)}
      >
        <View style={s.modalOverlay}>
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>
                {t.remapPickTitle(
                  expenseCurrencyCounts[remapFromCurrency] ?? 0,
                  remapFromCurrency,
                )}
              </Text>
              <Pressable
                onPress={() => setRemapPickerVisible(false)}
                hitSlop={8}
                testID="external-close-remap-picker"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 320 }}>
              {draftRates
                .filter((r) => r.currency !== remapFromCurrency)
                .map((r) => (
                  <Pressable
                    key={r.currency}
                    style={({ pressed }) => [
                      s.remapTargetRow,
                      pressed && { opacity: 0.6 },
                    ]}
                    onPress={() => handleConfirmRemap(remapFromCurrency, r.currency)}
                    disabled={remapping}
                    testID={`external-remap-to-${r.currency}`}
                  >
                    <Text style={s.remapTargetText}>{r.currency}</Text>
                    <Text style={s.remapTargetMeta}>
                      1 {r.currency} = {r.rate.toLocaleString("en-US")} ₭
                    </Text>
                  </Pressable>
                ))}
            </ScrollView>
            <Pressable
              style={({ pressed }) => [s.cancelBtn, pressed && { opacity: 0.8 }, { marginTop: 8 }]}
              onPress={() => setRemapPickerVisible(false)}
              testID="external-cancel-remap"
            >
              <Text style={s.cancelBtnText}>{t.cancel}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Exchange rate editor modal */}
      <Modal
        visible={ratesModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setRatesModalOpen(false)}
      >
        <View style={s.modalOverlay}>
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            {/* Header */}
            <View style={s.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={s.modalTitle}>{t.ratesTitle}</Text>
                <Text style={s.modalSubtitle}>{t.ratesSubtitle}</Text>
              </View>
              <Pressable
                onPress={() => setRatesModalOpen(false)}
                hitSlop={8}
                testID="external-close-rates-modal"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>

            {Object.keys(expenseCurrencyCounts).length > 0 && (
              <View style={s.impactCallout} testID="external-rates-impact-callout">
                <Text style={s.impactTitle}>{t.ratesImpactTitle}</Text>
                {Object.entries(expenseCurrencyCounts).map(([currency, count]) => (
                  <Text key={currency} style={s.impactRow}>
                    {t.ratesImpactRow(count, currency)}
                  </Text>
                ))}
              </View>
            )}

            <ScrollView
              style={{ maxHeight: 320 }}
              keyboardShouldPersistTaps="handled"
            >
              {draftRates.length === 0 && (
                <Text style={[s.muted, { textAlign: "center", paddingVertical: 16 }]}>
                  {t.noRates}
                </Text>
              )}
              {draftRates.map((r) => {
                const rawInput = draftRateInputs[r.currency] ?? "";
                const fieldInvalid = !isRateStringValid(rawInput);
                return (
                  <View key={r.currency}>
                    <View style={s.rateRow}>
                      <Text style={s.rateCurrencyLabel}>{r.currency}</Text>
                      <Text style={s.rateEquals}>1 {r.currency} =</Text>
                      <TextInput
                        style={[
                          s.input,
                          { flex: 1, height: 40 },
                          fieldInvalid && { borderColor: colors.destructive },
                        ]}
                        value={rawInput}
                        onChangeText={(v) =>
                          handleEditDraftRate(r.currency, v.replace(/[^0-9.]/g, ""))
                        }
                        keyboardType="decimal-pad"
                        placeholder={t.ratePlaceholder}
                        placeholderTextColor={colors.mutedForeground}
                        testID={`external-rate-input-${r.currency}`}
                      />
                      <Text style={s.rateKipLabel}>₭</Text>
                      <Pressable
                        style={s.iconAction}
                        onPress={() => handleRemoveDraftRate(r.currency)}
                        hitSlop={6}
                        testID={`external-remove-rate-${r.currency}`}
                      >
                        <Feather name="trash-2" size={15} color={colors.destructive} />
                      </Pressable>
                    </View>
                    {fieldInvalid && (
                      <Text
                        style={s.rateError}
                        testID={`external-rate-error-${r.currency}`}
                      >
                        {t.invalidRate}
                      </Text>
                    )}
                  </View>
                );
              })}
            </ScrollView>

            {/* Add new rate */}
            <View style={s.addRateRow}>
              <TextInput
                style={[s.input, { width: 72, height: 42 }]}
                value={newCurrency}
                onChangeText={(v) =>
                  setNewCurrency(v.replace(/[^a-zA-Z]/g, "").toUpperCase())
                }
                placeholder="USD"
                placeholderTextColor={colors.mutedForeground}
                maxLength={5}
                autoCapitalize="characters"
                testID="external-new-rate-currency"
              />
              <TextInput
                style={[s.input, { flex: 1, height: 42 }]}
                value={newRate}
                onChangeText={(v) => setNewRate(v.replace(/[^0-9.]/g, ""))}
                keyboardType="decimal-pad"
                placeholder={t.ratePlaceholder}
                placeholderTextColor={colors.mutedForeground}
                testID="external-new-rate-value"
              />
              <Pressable
                style={({ pressed }) => [s.addRateBtn, pressed && { opacity: 0.8 }]}
                onPress={handleAddDraftRate}
                testID="external-add-rate"
              >
                <Feather name="plus" size={18} color={colors.primaryForeground} />
              </Pressable>
            </View>

            {/* Footer actions */}
            <View style={s.modalFooter}>
              <Pressable
                style={({ pressed }) => [s.cancelBtn, pressed && { opacity: 0.8 }]}
                onPress={() => setRatesModalOpen(false)}
                testID="external-cancel-rates"
              >
                <Text style={s.cancelBtnText}>{t.cancel}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  s.saveRatesBtn,
                  pressed && { opacity: 0.9 },
                  (savingRates || hasInvalidRate) && { opacity: 0.5 },
                ]}
                onPress={handleSaveRates}
                disabled={savingRates || hasInvalidRate}
                testID="external-save-rates"
              >
                <Text style={s.saveRatesBtnText}>
                  {savingRates ? "..." : t.saveRates}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    center: { alignItems: "center", justifyContent: "center" },
    notFound: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.mutedForeground,
    },
    errorActions: { flexDirection: "row", alignItems: "center", gap: 12 },
    retryBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: colors.radius,
      backgroundColor: colors.primary,
    },
    retryText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    backBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
    },
    backText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    tripName: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 22,
      color: colors.foreground,
    },
    metaWrap: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 6 },
    metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    metaText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    editRatesBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      marginTop: 2,
    },
    editRatesBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.foreground,
    },
    deleteTripBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.destructive,
      marginTop: 2,
    },
    deleteTripBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.destructive,
    },
    viewOnlyBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.muted,
    },
    viewOnlyBadgeText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    ratesRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    rateChip: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.muted,
    },
    rateChipText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.foreground,
    },
    summaryRow: { flexDirection: "row", gap: 10 },
    summaryCard: { flex: 1 },
    summaryLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    summaryValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      marginTop: 2,
    },
    summaryValueKip: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 1,
    },
    budgetBarTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.muted,
      overflow: "hidden",
    },
    budgetBarFill: {
      height: 6,
      borderRadius: 3,
    },
    budgetBarLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    currencyRow: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      gap: 6,
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    currencyChip: {
      backgroundColor: colors.muted,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    currencyChipText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    daySectionLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      color: colors.mutedForeground,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    daySectionSubtotal: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 12,
    },
    cardTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
    },
    muted: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    activityRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingVertical: 10,
    },
    amountError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.destructive,
      marginTop: 2,
    },
    activityName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    activityMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    activitiesTotalsRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 8,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    activitiesTotalsLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      color: colors.foreground,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    activitiesTotalsSubLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    activitiesTotalsValue: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    activitiesTotalsValueBold: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    input: {
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
    },
    iconAction: {
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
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
    addActivityRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 12,
    },
    addActivityBtn: {
      width: 42,
      height: 42,
      borderRadius: colors.radiusInput,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    expenseRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingVertical: 10,
    },
    expenseTapArea: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    detailHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 8,
    },
    detailTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 17,
      color: colors.foreground,
    },
    detailRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 16,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    detailLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      flexShrink: 0,
    },
    detailValue: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
      flexShrink: 1,
      textAlign: "right",
    },
    detailValueStrong: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      flexShrink: 1,
      textAlign: "right",
    },
    detailAttachLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 14,
      marginBottom: 8,
    },
    detailAttachRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    detailAttachThumb: {
      width: 72,
      height: 72,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.muted,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
    },
    detailAttachThumbText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    detailNoAttach: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    expenseTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    expenseCategory: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
      flexShrink: 1,
    },
    expenseMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    expenseRemark: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.foreground,
      marginTop: 2,
    },
    slotBadge: {
      borderRadius: 999,
      backgroundColor: colors.muted,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    slotBadgeText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    slotSubheader: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    totalCashRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    totalCashValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    expenseAmount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    expenseAmountKip: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    fab: {
      position: "absolute",
      right: 24,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 18,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 6,
    },
    fabText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.primaryForeground,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.45)",
      justifyContent: "flex-end",
    },
    modalSheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      gap: 16,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 12,
    },
    modalTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    modalSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 4,
    },
    impactCallout: {
      backgroundColor: colors.muted,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 4,
    },
    impactTitle: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.foreground,
    },
    impactRow: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    rateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    rateCurrencyLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      width: 40,
    },
    rateEquals: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    rateKipLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    rateError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.destructive,
      paddingLeft: 4,
      paddingBottom: 4,
    },
    addRateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 12,
    },
    addRateBtn: {
      width: 42,
      height: 42,
      borderRadius: colors.radiusInput,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    modalFooter: {
      flexDirection: "row",
      gap: 10,
      justifyContent: "flex-end",
    },
    cancelBtn: {
      paddingHorizontal: 18,
      paddingVertical: 11,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cancelBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    saveRatesBtn: {
      paddingHorizontal: 20,
      paddingVertical: 11,
      borderRadius: colors.radius,
      backgroundColor: colors.primary,
    },
    saveRatesBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    remapTargetRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 14,
      paddingHorizontal: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 8,
    },
    remapTargetText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.primary,
    },
    remapTargetMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
  });
}
