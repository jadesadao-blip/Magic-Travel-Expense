import {
  useGetExternalTrip,
  useDeleteExternalExpense,
  useUpdateExternalTrip,
  useRemapExternalCurrency,
  useDeleteTrip,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import type { ExternalExpense, ExternalExchangeRate } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showAlert, showConfirm, showMenu } from "@/utils/alert";
import { ExternalExchangeCard } from "@/components/ExternalExchangeCard";
import { ExternalExpenseSheet } from "@/components/ExternalExpenseSheet";
import { ExternalShareSheet } from "@/components/ExternalShareSheet";
import { ReceiptViewerModal } from "@/components/ReceiptViewerModal";
import { useColors } from "@/hooks/useColors";
import { parseLocalDate } from "@/utils/date";
import { useI18n } from "@/i18n";
import { formatExternalExpenseType } from "@/utils/externalExpenseTypes";
import { DESTINATION_LIST, getCountryCode, getFlagImageUrl } from "@/constants/destinations";
import { LAO_PROVINCES } from "@/constants/laoProvinces";
import UserAvatar from "@/components/UserAvatar";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en-US")}`;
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
  // Format from local Y/M/D — NOT toISOString(), which converts to UTC and
  // shifts the date back a day in positive-offset zones (e.g. Laos, UTC+7),
  // making "Day 1" render as the day before the trip start.
  const d = new Date(`${dateStr.split("T")[0]}T00:00:00`);
  d.setDate(d.getDate() + days);
  if (isNaN(d.getTime())) return dateStr;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function diffDays(a: string, b: string): number {
  const da = new Date(`${a.split("T")[0]}T00:00:00`).getTime();
  const db = new Date(`${b.split("T")[0]}T00:00:00`).getTime();
  return Math.round((da - db) / 86400000);
}

export default function ExternalTripDetail() {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const s = makeStyles(colors);

  const params = useLocalSearchParams<{ id: string; edit?: string }>();
  const tripId = params.id ? Number(params.id) : 0;

  const { data, isLoading, isError, refetch } = useGetExternalTrip(tripId);

  const { mutateAsync: deleteExpense } = useDeleteExternalExpense();
  const { mutateAsync: updateTrip, isPending: savingRates } =
    useUpdateExternalTrip();
  const { mutateAsync: remapCurrency, isPending: remapping } =
    useRemapExternalCurrency();
  const { mutateAsync: deleteTrip } = useDeleteTrip();

  // Edit / Delete chooser opened from the labeled header "Edit" button.
  const [editChooserVisible, setEditChooserVisible] = useState(false);

  // Edit plan dialog (name, destination, dates, total cash, exchange rates)
  const [editPlanOpen, setEditPlanOpen] = useState(false);
  const [editPlanName, setEditPlanName] = useState("");
  const [editPlanStart, setEditPlanStart] = useState("");
  const [editPlanEnd, setEditPlanEnd] = useState("");
  const [editDestType, setEditDestType] = useState<"international" | "domestic">(
    "international",
  );
  const [editDestination, setEditDestination] = useState("");
  const [destPickerVisible, setDestPickerVisible] = useState(false);
  const [provincePickerVisible, setProvincePickerVisible] = useState(false);
  // Cash brought, entered per configured currency. Keyed by currency code;
  // values are display strings with thousands separators. The initial snapshot
  // is kept so the breakdown is only re-sent when the user actually changes a
  // cash figure (or the rates) — avoids float drift on untouched saves.
  const [editCashAmounts, setEditCashAmounts] = useState<Record<string, string>>({});
  const [editCashAmountsInitial, setEditCashAmountsInitial] = useState<
    Record<string, string>
  >({});
  // Credit-card limit rows, mirroring the web edit dialog: the toggle plus a
  // per-currency limit breakdown. Unchecking the toggle (or blanking every
  // row) sends `creditCardAmounts: []` — the server's signal to clear the
  // stored card. The initial snapshots keep untouched saves from re-sending.
  const [editHasCreditCard, setEditHasCreditCard] = useState(false);
  const [editHasCreditCardInitial, setEditHasCreditCardInitial] = useState(false);
  const [editCreditAmounts, setEditCreditAmounts] = useState<
    Record<string, string>
  >({});
  const [editCreditAmountsInitial, setEditCreditAmountsInitial] = useState<
    Record<string, string>
  >({});
  const [savingPlan, setSavingPlan] = useState(false);

  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExternalExpense | null>(null);
  // Read-only detail view: reopen a recorded expense to see its details and
  // attached receipt without entering edit mode (also the only way view-only
  // users can open the receipt).
  const [viewingExpense, setViewingExpense] = useState<ExternalExpense | null>(null);
  const [viewerAttachment, setViewerAttachment] = useState<{
    path: string;
    fileType: string;
  } | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  // Exchange rate editor state (edited inline in the edit-plan modal)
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

  const hasInvalidRate = draftRates.some(
    (r) => !isRateStringValid(draftRateInputs[r.currency] ?? ""),
  );

  // Auto-open the edit-plan dialog when arriving from the list's long-press
  // menu deep link (…?edit=plan) — mirrors the web detail page. Runs once
  // after the trip loads, clears the param, and respects the same owner-only
  // gating as the header "Edit" button: a non-owner deep link just lands on
  // the plain detail page.
  const autoEditHandled = useRef(false);
  useEffect(() => {
    if (autoEditHandled.current || !data) return;
    if (params.edit !== "plan") return;
    autoEditHandled.current = true;
    router.setParams({ edit: undefined });
    if (data.trip.isOwner) openEditPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, params.edit]);

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: getGetExternalTripQueryKey(tripId),
    });
    await queryClient.invalidateQueries({
      queryKey: getListExternalTripsQueryKey(),
    });
  }

  /** Rate for 1 unit of the trip's base currency in LAK, from a rate list. */
  function baseRateFrom(rates: ExternalExchangeRate[]): number {
    if (trip.baseCurrency === "LAK") return 1;
    return rates.find((r) => r.currency === trip.baseCurrency)?.rate ?? 0;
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

  function selectEditDestination(label: string) {
    setEditDestType("international");
    setEditDestination(label);
    setDestPickerVisible(false);
  }

  function selectEditDomestic() {
    setEditDestType("domestic");
    setEditDestination("");
    setDestPickerVisible(false);
    setProvincePickerVisible(true);
  }

  function clearEditDestination() {
    setEditDestType("international");
    setEditDestination("");
  }

  function openEditPlan() {
    setEditPlanName(trip.tripName);
    setEditPlanStart(trip.startDate.includes("T") ? trip.startDate.split("T")[0] : trip.startDate);
    setEditPlanEnd(trip.endDate.includes("T") ? trip.endDate.split("T")[0] : trip.endDate);

    // Destination — domestic (Lao province) vs international country
    const dest = trip.destination ?? "";
    setEditDestType(
      dest && LAO_PROVINCES.includes(dest) ? "domestic" : "international",
    );
    setEditDestination(dest);

    // Exchange rate draft (edited inline in this modal)
    const rates = trip.exchangeRates.map((r) => ({ ...r }));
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

    // Cash rows: seed from the stored per-currency breakdown when present.
    // Legacy trips only carry the derived LAK figure — show it as a single
    // base-currency row (converted from the stored LAK) like before.
    const seeded: Record<string, string> = {};
    if (trip.cashAmounts && trip.cashAmounts.length > 0) {
      for (const c of trip.cashAmounts) {
        seeded[c.currency] = formatLiveNumber(String(c.amount));
      }
    } else if (trip.totalCash != null) {
      const baseRate = baseRateFrom(rates);
      const inBase = baseRate > 0 ? trip.totalCash / baseRate : trip.totalCash;
      seeded[trip.baseCurrency] = formatLiveNumber(
        String(Math.round(inBase * 100) / 100),
      );
    }
    setEditCashAmounts(seeded);
    setEditCashAmountsInitial(seeded);

    // Credit-card limit rows: seeded from the stored per-currency breakdown.
    const seededCredit: Record<string, string> = {};
    if (trip.creditCardAmounts && trip.creditCardAmounts.length > 0) {
      for (const c of trip.creditCardAmounts) {
        seededCredit[c.currency] = formatLiveNumber(String(c.amount));
      }
    }
    const hasCard = Object.keys(seededCredit).length > 0;
    setEditHasCreditCard(hasCard);
    setEditHasCreditCardInitial(hasCard);
    setEditCreditAmounts(seededCredit);
    setEditCreditAmountsInitial(seededCredit);

    setEditPlanOpen(true);
  }

  async function handleSavePlan() {
    if (!editPlanName.trim()) {
      showAlert(t.errorTitle, t.errorNameRequired);
      return;
    }
    if (!editPlanStart || !editPlanEnd) {
      showAlert(t.errorTitle, t.errorDateRequired);
      return;
    }
    if (editPlanEnd < editPlanStart) {
      showAlert(t.errorTitle, t.editPlanEndBeforeStart);
      return;
    }
    for (const r of draftRates) {
      if (!Number.isFinite(r.rate) || r.rate <= 0) {
        showAlert(t.errorTitle, t.rateInvalidFor(r.currency));
        return;
      }
    }

    // Only send the fields the user actually changed.
    const payload: {
      tripName?: string;
      destination?: string | null;
      startDate?: string;
      endDate?: string;
      exchangeRates?: ExternalExchangeRate[];
      cashAmounts?: { currency: string; amount: number }[];
      creditCardAmounts?: { currency: string; amount: number }[];
    } = {};
    const name = editPlanName.trim();
    if (name !== trip.tripName) payload.tripName = name;
    const origDest = trip.destination ?? "";
    if (editDestination !== origDest) payload.destination = editDestination || null;
    const origStart = trip.startDate.includes("T") ? trip.startDate.split("T")[0] : trip.startDate;
    const origEnd = trip.endDate.includes("T") ? trip.endDate.split("T")[0] : trip.endDate;
    if (editPlanStart !== origStart) payload.startDate = editPlanStart;
    if (editPlanEnd !== origEnd) payload.endDate = editPlanEnd;

    const ratesChanged =
      JSON.stringify(draftRates.map((r) => [r.currency, r.rate])) !==
      JSON.stringify(trip.exchangeRates.map((r) => [r.currency, r.rate]));
    if (ratesChanged) payload.exchangeRates = draftRates;

    // Cash rows: send the per-currency breakdown only when the user changed a
    // cash figure, or when rates changed while cash exists (so the server can
    // restate the derived kip total with the new rates). Blank rows are
    // dropped; all rows blank sends [] which clears the stored cash.
    const cashEntries: { currency: string; amount: number }[] = [];
    for (const code of editCashRowCurrencies) {
      const raw = (editCashAmounts[code] ?? "").replace(/,/g, "").trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) {
        showAlert(t.errorTitle, t.invalidBudget);
        return;
      }
      const rate =
        code === "LAK"
          ? 1
          : draftRates.find((r) => r.currency === code)?.rate ?? 0;
      if (!(rate > 0)) {
        showAlert(t.errorTitle, t.rateInvalidFor(code));
        return;
      }
      cashEntries.push({ currency: code, amount: n });
    }
    const cashChanged =
      JSON.stringify(
        editCashRowCurrencies.map((c) => [
          c,
          (editCashAmounts[c] ?? "").replace(/,/g, "").trim(),
        ]),
      ) !==
      JSON.stringify(
        editCashRowCurrencies.map((c) => [
          c,
          (editCashAmountsInitial[c] ?? "").replace(/,/g, "").trim(),
        ]),
      );
    if (cashChanged || (ratesChanged && cashEntries.length > 0)) {
      payload.cashAmounts = cashEntries;
    }

    // Credit-card limit rows: same field-presence contract as cash. Unchecking
    // the toggle (or blanking all rows) sends [] which clears the stored card.
    const creditEntries: { currency: string; amount: number }[] = [];
    if (editHasCreditCard) {
      for (const code of editCreditRowCurrencies) {
        const raw = (editCreditAmounts[code] ?? "").replace(/,/g, "").trim();
        if (raw === "") continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n <= 0) {
          showAlert(t.errorTitle, t.invalidBudget);
          return;
        }
        const rate =
          code === "LAK"
            ? 1
            : draftRates.find((r) => r.currency === code)?.rate ?? 0;
        if (!(rate > 0)) {
          showAlert(t.errorTitle, t.rateInvalidFor(code));
          return;
        }
        creditEntries.push({ currency: code, amount: n });
      }
    }
    const creditToggleChanged = editHasCreditCard !== editHasCreditCardInitial;
    const creditChanged =
      creditToggleChanged ||
      JSON.stringify(
        editCreditRowCurrencies.map((c) => [
          c,
          (editCreditAmounts[c] ?? "").replace(/,/g, "").trim(),
        ]),
      ) !==
        JSON.stringify(
          editCreditRowCurrencies.map((c) => [
            c,
            (editCreditAmountsInitial[c] ?? "").replace(/,/g, "").trim(),
          ]),
        );
    if (creditChanged || (ratesChanged && creditEntries.length > 0)) {
      payload.creditCardAmounts = creditEntries;
    }

    if (Object.keys(payload).length === 0) {
      setEditPlanOpen(false);
      return;
    }
    setSavingPlan(true);
    try {
      await updateTrip({ tripId, data: payload });
      setEditPlanOpen(false);
      await refresh();
    } catch {
      showAlert(t.errorTitle, t.editPlanFail);
    } finally {
      setSavingPlan(false);
    }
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
        <ActivityIndicator color={colors.primaryText} />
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

  const { trip, expenses, summary } = data;

  // Cash rows shown in the edit dialog: one per currency the plan knows about —
  // the base currency, every draft-rate currency (rows react to rates added or
  // removed inside the dialog), plus any currency already carrying a seeded
  // cash value (so a stored amount never becomes invisible/uneditable).
  const editCashRowCurrencies = [
    trip.baseCurrency,
    ...draftRates.map((r) => r.currency),
    ...Object.keys(editCashAmounts).filter(
      (c) => (editCashAmounts[c] ?? "").trim() !== "",
    ),
  ].filter((code, i, arr) => arr.indexOf(code) === i);
  // Credit-limit rows follow the same currency list, plus any currency already
  // carrying a seeded credit value.
  const editCreditRowCurrencies = [
    trip.baseCurrency,
    ...draftRates.map((r) => r.currency),
    ...Object.keys(editCreditAmounts).filter(
      (c) => (editCreditAmounts[c] ?? "").trim() !== "",
    ),
  ].filter((code, i, arr) => arr.indexOf(code) === i);

  const selectedEditDest =
    editDestType === "international"
      ? DESTINATION_LIST.find((d) => d.label === editDestination) ?? null
      : null;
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
  // Percentage of the cash brought that is still unspent, mirroring the list
  // card's "N% left". Null when there is no baseline to divide by.
  const pctLeft = planBaseline > 0 ? Math.round((remaining / planBaseline) * 100) : null;

  // Funding-source split: expenses recorded as CREDIT_CARD draw on the card's
  // limit; everything else (including legacy rows with no payment method)
  // counts as cash. Only shown when the plan actually has a credit card.
  const hasCreditCard =
    (trip.creditCardAmounts != null && trip.creditCardAmounts.length > 0) ||
    (trip.totalCredit != null && trip.totalCredit > 0);
  const creditSpent = expenses
    .filter((e) => e.paymentMethod === "CREDIT_CARD")
    .reduce((sum, e) => sum + e.amountLak, 0);
  const cashSpent = summary.actualTotal - creditSpent;
  const cashBudget = trip.totalCash ?? 0;
  const creditBudget = trip.totalCredit ?? 0;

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

  const tripStart = trip.startDate.includes("T") ? trip.startDate.split("T")[0] : trip.startDate;
  const tripEnd = trip.endDate.includes("T") ? trip.endDate.split("T")[0] : trip.endDate;

  // Group expenses by day relative to trip start
  interface ExpenseGroup {
    label: string;
    expenses: ExternalExpense[];
    total: number;
    isOther?: boolean;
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
        isOther: true,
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

  function ExpenseItem({ e, showDate = false }: { e: ExternalExpense; showDate?: boolean }) {
    return (
      <View style={s.expenseRow} testID={`external-expense-${e.id}`}>
        <Pressable
          style={s.expenseTapArea}
          onPress={() => setViewingExpense(e)}
          testID={`external-expense-open-${e.id}`}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={s.expenseTitleRow}>
              <View style={s.categoryTag}>
                <Text style={s.categoryTagText} numberOfLines={1}>
                  {formatExternalExpenseType(t.expenseTypes, e.category)}
                </Text>
              </View>
              {e.remark ? (
                <Text
                  style={s.expenseDesc}
                  numberOfLines={1}
                  testID={`external-expense-desc-${e.id}`}
                >
                  {e.remark}
                </Text>
              ) : null}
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
            {showDate || e.activityName ? (
              <Text style={s.expenseMeta} numberOfLines={1}>
                {showDate ? fmtDate(e.expenseDate) : ""}
                {showDate && e.activityName ? " · " : ""}
                {e.activityName ?? ""}
              </Text>
            ) : null}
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
      <ScrollView showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: insets.bottom + 100 }}
      >
        <View style={s.titleRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.tripName}>{trip.tripName}</Text>
            <View style={s.metaWrap}>
              {trip.destination ? (
                <View style={s.metaRow}>
                  <Feather name="map-pin" size={13} color={colors.mutedForeground} />
                  <Image
                    source={{ uri: getFlagImageUrl(getCountryCode(trip.destination)) }}
                    style={s.flag}
                  />
                  <Text style={s.metaText}>{trip.destination}</Text>
                </View>
              ) : null}
              <View style={s.metaRow}>
                <Feather name="calendar" size={13} color={colors.mutedForeground} />
                <Text style={s.metaText}>
                  {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)}
                </Text>
              </View>
            </View>
            {trip.ownerName ? (
              <View style={s.travellerRow} testID="external-detail-traveller">
                <UserAvatar
                  userId={trip.ownerId}
                  name={trip.ownerName}
                  hasAvatar={!!trip.ownerAvatarUrl}
                  size={32}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.travellerLabel}>{t.travellerLabel}</Text>
                  <Text style={s.travellerName} numberOfLines={1}>
                    {trip.ownerName}
                  </Text>
                </View>
              </View>
            ) : null}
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
                onPress={() => setEditChooserVisible(true)}
                testID="external-edit-btn"
              >
                <Feather name="edit-2" size={14} color={colors.foreground} />
                <Text style={s.editRatesBtnText}>{t.edit}</Text>
              </Pressable>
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

        {/* Overall budget summary — cash brought / spent / remaining in the
            trip's base currency (matching the list card), not "Planned ₭0". */}
        <View style={s.card}>
          <View style={s.summaryRow}>
            <View style={s.summaryCard}>
              <Text style={s.summaryLabel}>{t.totalCashDisplay}</Text>
              <MoneyStacked lak={planBaseline} testID="external-planned-total" />
            </View>
            <View style={s.summaryCard}>
              <Text style={s.summaryLabel}>{t.cardSpent}</Text>
              <MoneyStacked lak={summary.actualTotal} testID="external-actual-total" />
            </View>
            <View style={s.summaryCard}>
              <Text style={s.summaryLabel}>{t.cardRemaining}</Text>
              <MoneyStacked lak={remaining} testID="external-remaining-total" over={overallOver} />
              {pctLeft != null && (
                <Text
                  style={[s.summaryPct, overallOver && { color: colors.destructive }]}
                  testID="external-remaining-pct"
                >
                  {t.pctLeft(pctLeft)}
                </Text>
              )}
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
                      backgroundColor: overallOver ? colors.destructive : overallPct >= 80 ? colors.warning : colors.primary,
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
          {/* Cash brought is already the primary figure above; only surface this
              line when the recorded cash differs from that baseline (e.g. a plan
              with activity budgets), so we don't repeat the same number twice. */}
          {trip.totalCash != null &&
            trip.totalCash > 0 &&
            Math.round(trip.totalCash) !== Math.round(planBaseline) && (
              <View style={s.totalCashRow}>
                <Text style={s.muted}>{t.totalCashDisplay}</Text>
                <Text style={s.totalCashValue} testID="text-total-cash">
                  {fmtMoneyInline(trip.totalCash)}
                </Text>
              </View>
            )}
          {hasCreditCard && (
            <View style={s.totalCashRow}>
              <Text style={s.muted}>{t.creditLimitDisplay}</Text>
              <View style={{ alignItems: "flex-end", flexShrink: 1, minWidth: 0 }}>
                {trip.creditCardAmounts && trip.creditCardAmounts.length > 0 && (
                  <Text
                    style={s.totalCashValue}
                    testID="text-credit-limit-breakdown"
                  >
                    {trip.creditCardAmounts
                      .map((c) => fmtForeignAmount(c.currency, c.amount))
                      .join(" · ")}
                  </Text>
                )}
                {creditBudget > 0 && (
                  <Text style={s.muted} testID="text-total-credit">
                    {t.approxKip(Math.round(creditBudget).toLocaleString("en-US"))}
                  </Text>
                )}
              </View>
            </View>
          )}
        </View>

        {/* Cash vs credit funding split — only when the plan has a credit card */}
        {hasCreditCard && (
          <View style={s.card} testID="card-funding-split">
            <Text style={s.cardTitle}>{t.fundingSplitTitle}</Text>
            <View style={s.summaryRow}>
              <View style={s.summaryCard}>
                <Text style={s.summaryLabel}>{t.totalCashDisplay}</Text>
                <Text style={s.fundingValue} testID="text-cash-spent">
                  {t.fundingSpent(fmtMoneyInline(cashSpent))}
                </Text>
                {cashBudget > 0 && (
                  <Text
                    style={[
                      s.muted,
                      cashSpent > cashBudget && { color: colors.destructive },
                    ]}
                    testID="text-cash-remaining"
                  >
                    {t.fundingRemaining(fmtMoneyInline(cashBudget - cashSpent))}
                  </Text>
                )}
              </View>
              <View style={s.summaryCard}>
                <Text style={s.summaryLabel}>{t.creditLimitDisplay}</Text>
                <Text style={s.fundingValue} testID="text-credit-spent">
                  {t.fundingSpent(fmtMoneyInline(creditSpent))}
                </Text>
                {creditBudget > 0 && (
                  <Text
                    style={[
                      s.muted,
                      creditSpent > creditBudget && { color: colors.destructive },
                    ]}
                    testID="text-credit-remaining"
                  >
                    {t.fundingRemaining(fmtMoneyInline(creditBudget - creditSpent))}
                  </Text>
                )}
              </View>
            </View>
          </View>
        )}

        {/* Cash exchanges + per-currency cash balances */}
        <ExternalExchangeCard
          tripId={tripId}
          canEdit={canEdit}
          baseCurrency={trip.baseCurrency}
          destination={trip.destination}
          exchanges={data?.exchanges ?? []}
          effectiveRates={trip.effectiveRates ?? trip.exchangeRates ?? []}
          cashAmounts={trip.cashAmounts}
          cashBalances={summary.cashBalances ?? []}
        />

      {/* Expenses */}
      <View style={s.card}>
        <Text style={s.cardTitle}>{t.expensesTitle(expenses.length)}</Text>
          {expenses.length === 0 ? (
            <Text style={s.muted}>{t.noExpenses}</Text>
          ) : useGroupedExpenses ? (
            <View style={{ gap: 14 }}>
              {expenseGroups.map((group) => (
                <View key={group.label} style={s.daySection}>
                  <View style={s.daySectionHeader}>
                    <Text style={s.daySectionLabel} numberOfLines={1}>
                      {group.label}
                    </Text>
                    {showBase && baseRate ? (
                      <View style={{ alignItems: "flex-end" }}>
                        <Text style={s.daySectionSubtotalBase}>
                          {t.daySubtotal(
                            fmtForeignAmount(trip.baseCurrency, group.total / baseRate),
                          )}
                        </Text>
                        <Text style={s.daySectionSubtotalKip}>
                          {t.approxKip(Math.round(group.total).toLocaleString("en-US"))}
                        </Text>
                      </View>
                    ) : (
                      <Text style={s.daySectionSubtotal}>{t.daySubtotal(fmtLak(group.total))}</Text>
                    )}
                  </View>
                  <View style={s.daySectionBody}>
                    {slotSubgroups(group.expenses).map((sub) => (
                      <View key={sub.slot ?? "none"} style={{ gap: 2 }}>
                        {sub.slot && (
                          <View style={s.slotSubheaderRow}>
                            <Feather
                              name={
                                sub.slot === "morning"
                                  ? "sunrise"
                                  : sub.slot === "noon"
                                    ? "sun"
                                    : "moon"
                              }
                              size={13}
                              color={
                                sub.slot === "morning"
                                  ? colors.warning
                                  : sub.slot === "noon"
                                    // Noon's yellow has no semantic twin in the
                                    // palette; the brand ink keeps it distinct
                                    // from morning's amber in both schemes.
                                    ? colors.primaryText
                                    : colors.info
                              }
                            />
                            <Text style={s.slotSubheader}>{slotLabel(sub.slot)}</Text>
                          </View>
                        )}
                        {sub.rows.map((e) => (
                          <ExpenseItem key={e.id} e={e} showDate={group.isOther} />
                        ))}
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={{ gap: 4 }}>
              {expenses.map((e) => <ExpenseItem key={e.id} e={e} showDate />)}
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
        exchangeRates={trip.effectiveRates ?? trip.exchangeRates ?? []}
        hasCreditCard={hasCreditCard}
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

                {/* Overview — tag chips for type, day and time of day */}
                <Text style={s.detailSectionLabel}>{t.sectionOverview}</Text>
                <View style={s.detailChipRow}>
                  <View style={s.detailChip}>
                    <Text
                      style={s.detailChipText}
                      testID="external-detail-category"
                    >
                      {formatExternalExpenseType(t.expenseTypes, viewingExpense.category)}
                    </Text>
                  </View>
                  <View style={s.detailChip}>
                    <Feather
                      name="calendar"
                      size={12}
                      color={colors.mutedForeground}
                    />
                    <Text style={s.detailChipText} testID="external-detail-date">
                      {t.dayGroup(
                        viewingExpense.dayNumber ??
                          diffDays(
                            viewingExpense.expenseDate.includes("T")
                              ? viewingExpense.expenseDate.split("T")[0]
                              : viewingExpense.expenseDate,
                            trip.startDate,
                          ) + 1,
                        fmtDateShort(viewingExpense.expenseDate),
                      )}
                    </Text>
                  </View>
                  {viewingExpense.timeSlot ? (
                    <View style={s.detailChip}>
                      <Feather
                        name={
                          viewingExpense.timeSlot === "morning"
                            ? "sunrise"
                            : viewingExpense.timeSlot === "noon"
                              ? "sun"
                              : "moon"
                        }
                        size={12}
                        color={colors.mutedForeground}
                      />
                      <Text style={s.detailChipText}>
                        {slotLabel(viewingExpense.timeSlot)}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {viewingExpense.activityName ? (
                  <View style={s.detailRow}>
                    <Text style={s.detailLabel}>{t.activityLabel}</Text>
                    <Text style={s.detailValue}>{viewingExpense.activityName}</Text>
                  </View>
                ) : null}
                {viewingExpense.remark ? (
                  <View style={s.detailRow}>
                    <Text style={s.detailLabel}>{t.detailsLabel}</Text>
                    <Text style={s.detailValue}>{viewingExpense.remark}</Text>
                  </View>
                ) : null}
                {viewingExpense.recordedByUser ? (
                  <View
                    style={s.recordedRow}
                    testID="external-detail-recorded-by"
                  >
                    <UserAvatar
                      userId={viewingExpense.recordedByUser.userId}
                      name={viewingExpense.recordedByUser.name ?? ""}
                      hasAvatar={!!viewingExpense.recordedByUser.avatarUrl}
                      size={28}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.recordedLabel}>{t.recordedByLabel}</Text>
                      <Text style={s.recordedName} numberOfLines={1}>
                        {viewingExpense.recordedByUser.name}
                      </Text>
                    </View>
                  </View>
                ) : null}

                {/* Amount — prominent, accent-coloured, kip below */}
                <View style={s.detailAmountSection}>
                  <Text style={s.detailSectionLabel}>{t.sectionAmount}</Text>
                  <Text style={s.detailAmountBig} testID="external-detail-amount">
                    {viewingExpense.currency !== "LAK"
                      ? fmtForeignAmount(
                          viewingExpense.currency,
                          viewingExpense.amountPaid,
                        )
                      : showBase && baseRate
                        ? fmtForeignAmount(
                            trip.baseCurrency,
                            viewingExpense.amountLak / baseRate,
                          )
                        : fmtLak(viewingExpense.amountLak)}
                  </Text>
                  {viewingExpense.currency !== "LAK" || (showBase && baseRate) ? (
                    <Text style={s.detailAmountSub} testID="external-detail-amount-sub">
                      {t.approxKip(
                        Math.round(viewingExpense.amountLak).toLocaleString(
                          "en-US",
                        ),
                      )}
                    </Text>
                  ) : null}
                </View>

                <Text style={s.detailAttachLabel}>{t.sectionAttachments}</Text>
                {viewingExpense.attachments.length > 0 ? (
                  <View style={s.detailAttachRow}>
                    {viewingExpense.attachments.map((a, i) => {
                      const isPdf = a.fileType.toLowerCase().includes("pdf");
                      return (
                        <Pressable
                          key={i}
                          style={s.detailAttachThumb}
                          onPress={() =>
                            setViewerAttachment({ path: a.fileUrl, fileType: a.fileType })
                          }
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
        objectPath={viewerAttachment?.path ?? null}
        fileType={viewerAttachment?.fileType ?? null}
        onClose={() => setViewerAttachment(null)}
      />

      {/* Edit plan info (name + dates) — owner only */}
      <Modal
        visible={editPlanOpen}
        animationType="slide"
        transparent
        onRequestClose={() => !savingPlan && setEditPlanOpen(false)}
        testID="modal-edit-plan"
      >
        <View style={s.modalOverlay}>
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t.editPlanTitle}</Text>
              <Pressable
                onPress={() => !savingPlan && setEditPlanOpen(false)}
                hitSlop={8}
                testID="external-edit-plan-close"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}
              style={{ maxHeight: 460 }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={{ gap: 14 }}>
                <View style={{ gap: 6 }}>
                  <Text style={s.summaryLabel}>{t.nameLabel}</Text>
                  <TextInput
                    style={[s.input, { height: 42 }]}
                    value={editPlanName}
                    onChangeText={setEditPlanName}
                    placeholder={t.namePlaceholder}
                    placeholderTextColor={colors.mutedForeground}
                    editable={!savingPlan}
                    testID="external-edit-plan-name"
                  />
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={s.summaryLabel}>{t.destinationLabel}</Text>
                  <Pressable
                    style={({ pressed }) => [
                      s.input,
                      s.destPickerRow,
                      { height: 42 },
                      pressed && { opacity: 0.7 },
                    ]}
                    onPress={() => !savingPlan && setDestPickerVisible(true)}
                    testID="external-edit-plan-destination"
                    accessibilityRole="button"
                  >
                    {editDestType === "domestic" ? (
                      <>
                        <Text style={s.flagInRow}>🇱🇦</Text>
                        <Text
                          style={[s.destPickerText, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {t.destinationDomestic}
                        </Text>
                        <Pressable
                          onPress={clearEditDestination}
                          hitSlop={8}
                          style={{ marginLeft: "auto" }}
                          accessibilityLabel="Clear destination"
                        >
                          <Feather name="x" size={16} color={colors.mutedForeground} />
                        </Pressable>
                      </>
                    ) : selectedEditDest ? (
                      <>
                        <Text style={s.flagInRow}>{selectedEditDest.emoji}</Text>
                        <Text
                          style={[s.destPickerText, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {selectedEditDest.label}
                        </Text>
                        <Pressable
                          onPress={clearEditDestination}
                          hitSlop={8}
                          style={{ marginLeft: "auto" }}
                          accessibilityLabel="Clear destination"
                        >
                          <Feather name="x" size={16} color={colors.mutedForeground} />
                        </Pressable>
                      </>
                    ) : editDestination ? (
                      <Text
                        style={[s.destPickerText, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {editDestination}
                      </Text>
                    ) : (
                      <Text style={[s.destPickerText, { color: colors.mutedForeground }]}>
                        {t.destinationPlaceholder}
                      </Text>
                    )}
                  </Pressable>
                  {editDestType === "domestic" && (
                    <Pressable
                      style={({ pressed }) => [
                        s.input,
                        s.destPickerRow,
                        { height: 42 },
                        pressed && { opacity: 0.7 },
                      ]}
                      onPress={() => !savingPlan && setProvincePickerVisible(true)}
                      testID="external-edit-plan-province"
                      accessibilityRole="button"
                    >
                      <Text
                        style={[
                          s.destPickerText,
                          {
                            color: editDestination
                              ? colors.foreground
                              : colors.mutedForeground,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {editDestination || t.selectProvince}
                      </Text>
                      <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
                    </Pressable>
                  )}
                </View>

                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={s.summaryLabel}>{t.startDateLabel}</Text>
                    <TextInput
                      style={[s.input, { height: 42 }]}
                      value={editPlanStart}
                      onChangeText={setEditPlanStart}
                      placeholder={t.datePlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="numbers-and-punctuation"
                      editable={!savingPlan}
                      testID="external-edit-plan-start"
                    />
                  </View>
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={s.summaryLabel}>{t.endDateLabel}</Text>
                    <TextInput
                      style={[s.input, { height: 42 }]}
                      value={editPlanEnd}
                      onChangeText={setEditPlanEnd}
                      placeholder={t.datePlaceholder}
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="numbers-and-punctuation"
                      editable={!savingPlan}
                      testID="external-edit-plan-end"
                    />
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={s.summaryLabel}>{t.totalCashLabel}</Text>
                  {editCashRowCurrencies.map((code) => (
                    <View key={code} style={s.destPickerRow}>
                      <TextInput
                        style={[s.input, { flex: 1, height: 42 }]}
                        value={editCashAmounts[code] ?? ""}
                        onChangeText={(v) =>
                          setEditCashAmounts((prev) => ({
                            ...prev,
                            [code]: formatLiveNumber(v),
                          }))
                        }
                        keyboardType="decimal-pad"
                        placeholder={t.totalCashPlaceholder}
                        placeholderTextColor={colors.mutedForeground}
                        editable={!savingPlan}
                        testID={
                          code === trip.baseCurrency
                            ? "external-edit-plan-total-cash"
                            : `external-edit-plan-total-cash-${code}`
                        }
                      />
                      <Text style={s.rateCurrencyLabel}>{code}</Text>
                    </View>
                  ))}
                </View>

                {/* Optional credit card with a per-currency spending limit,
                    same row pattern as cash */}
                <View style={{ gap: 6 }}>
                  <Pressable
                    style={s.toggleRow}
                    onPress={() => setEditHasCreditCard((v) => !v)}
                    disabled={savingPlan}
                    testID="external-edit-credit-card-toggle"
                  >
                    <View style={[s.checkbox, editHasCreditCard && s.checkboxOn]}>
                      {editHasCreditCard && (
                        <Feather
                          name="check"
                          size={13}
                          color={colors.primaryForeground}
                        />
                      )}
                    </View>
                    <Text style={s.summaryLabel}>{t.creditCardToggle}</Text>
                  </Pressable>
                  {editHasCreditCard && (
                    <View style={{ gap: 6 }}>
                      <Text style={s.summaryLabel}>{t.creditLimitLabel}</Text>
                      {editCreditRowCurrencies.map((code) => (
                        <View key={code} style={s.destPickerRow}>
                          <TextInput
                            style={[s.input, { flex: 1, height: 42 }]}
                            value={editCreditAmounts[code] ?? ""}
                            onChangeText={(v) =>
                              setEditCreditAmounts((prev) => ({
                                ...prev,
                                [code]: formatLiveNumber(v),
                              }))
                            }
                            keyboardType="decimal-pad"
                            placeholder={t.totalCashPlaceholder}
                            placeholderTextColor={colors.mutedForeground}
                            editable={!savingPlan}
                            testID={
                              code === trip.baseCurrency
                                ? "external-edit-credit-limit"
                                : `external-edit-credit-limit-${code}`
                            }
                          />
                          <Text style={s.rateCurrencyLabel}>{code}</Text>
                        </View>
                      ))}
                      <Text style={s.modalSubtitle}>{t.creditLimitHint}</Text>
                    </View>
                  )}
                </View>

                {/* Exchange rates (inline editor) */}
                <View style={{ gap: 6 }}>
                  <Text style={s.summaryLabel}>{t.ratesTitle}</Text>
                  <Text style={s.modalSubtitle}>{t.ratesSubtitle}</Text>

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
                            editable={!savingPlan}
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
                </View>
              </View>
            </ScrollView>

            <View style={s.modalFooter}>
              <Pressable
                style={({ pressed }) => [s.cancelBtn, pressed && { opacity: 0.8 }]}
                onPress={() => setEditPlanOpen(false)}
                disabled={savingPlan}
                testID="external-edit-plan-cancel"
              >
                <Text style={s.cancelBtnText}>{t.cancel}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  s.saveRatesBtn,
                  pressed && { opacity: 0.85 },
                  (savingPlan || savingRates || hasInvalidRate) && { opacity: 0.6 },
                ]}
                onPress={handleSavePlan}
                disabled={savingPlan || savingRates || hasInvalidRate}
                accessibilityRole="button"
                testID="external-edit-plan-save"
              >
                {savingPlan ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <Text style={s.saveRatesBtnText}>{t.save}</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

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
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 320 }}>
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

      {/* Edit / Delete chooser (header "Edit" button) */}
      <Modal
        visible={editChooserVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setEditChooserVisible(false)}
        testID="modal-edit-chooser"
      >
        <View style={s.modalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setEditChooserVisible(false)}
          />
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.modalTitle}>{t.editChooserTitle}</Text>
                <Text style={s.modalSubtitle}>{t.editChooserDesc}</Text>
              </View>
              <Pressable
                onPress={() => setEditChooserVisible(false)}
                hitSlop={8}
                testID="external-edit-chooser-close"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <Pressable
              style={({ pressed }) => [s.chooserBtn, pressed && { opacity: 0.7 }]}
              onPress={() => {
                setEditChooserVisible(false);
                openEditPlan();
              }}
              testID="external-chooser-edit-plan"
            >
              <Feather name="edit-2" size={16} color={colors.foreground} />
              <Text style={s.chooserBtnText}>{t.editPlanButton}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.chooserBtn, pressed && { opacity: 0.7 }]}
              onPress={() => {
                setEditChooserVisible(false);
                handleDeleteTrip(trip.tripName);
              }}
              testID="external-chooser-delete-trip"
            >
              <Feather name="trash-2" size={16} color={colors.destructive} />
              <Text style={[s.chooserBtnText, { color: colors.destructive }]}>
                {t.deleteTripLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Destination picker (edit plan) */}
      <Modal
        visible={destPickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDestPickerVisible(false)}
      >
        <View style={s.modalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDestPickerVisible(false)}
          />
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t.destinationLabel}</Text>
              <Pressable
                onPress={() => setDestPickerVisible(false)}
                hitSlop={8}
                testID="external-close-dest-picker"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <FlatList showsVerticalScrollIndicator={false}
              data={DESTINATION_LIST}
              keyExtractor={(item) => item.code}
              style={s.pickerList}
              ListHeaderComponent={
                <>
                  <TouchableOpacity
                    style={[
                      s.pickerItem,
                      editDestType === "domestic" && {
                        backgroundColor: colors.primarySoft,
                      },
                    ]}
                    onPress={selectEditDomestic}
                    activeOpacity={0.7}
                    testID="external-destination-domestic"
                  >
                    <Text style={s.pickerItemEmoji}>🇱🇦</Text>
                    <Text
                      style={[
                        s.pickerItemLabel,
                        editDestType === "domestic" && {
                          color: colors.primaryText,
                          fontFamily: "NotoSansLao_700Bold",
                        },
                      ]}
                    >
                      {t.destinationDomestic}
                    </Text>
                    {editDestType === "domestic" && (
                      <Feather
                        name="check"
                        size={16}
                        color={colors.primaryText}
                        style={{ marginLeft: "auto" }}
                      />
                    )}
                  </TouchableOpacity>
                  <View style={{ height: 1, backgroundColor: colors.border }} />
                </>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    s.pickerItem,
                    item.label === editDestination && {
                      backgroundColor: colors.primarySoft,
                    },
                  ]}
                  onPress={() => selectEditDestination(item.label)}
                  activeOpacity={0.7}
                >
                  <Text style={s.pickerItemEmoji}>{item.emoji}</Text>
                  <Text
                    style={[
                      s.pickerItemLabel,
                      item.label === editDestination && {
                        color: colors.primaryText,
                        fontFamily: "NotoSansLao_700Bold",
                      },
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.label === editDestination && (
                    <Feather
                      name="check"
                      size={16}
                      color={colors.primaryText}
                      style={{ marginLeft: "auto" }}
                    />
                  )}
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => (
                <View style={{ height: 1, backgroundColor: colors.border }} />
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Province picker (domestic destination, edit plan) */}
      <Modal
        visible={provincePickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setProvincePickerVisible(false)}
      >
        <View style={s.modalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setProvincePickerVisible(false)}
          />
          <View style={[s.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t.selectProvince}</Text>
              <Pressable
                onPress={() => setProvincePickerVisible(false)}
                hitSlop={8}
                testID="external-close-province-picker"
              >
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <FlatList showsVerticalScrollIndicator={false}
              data={LAO_PROVINCES}
              keyExtractor={(item) => item}
              style={s.pickerList}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    s.pickerItem,
                    item === editDestination && {
                      backgroundColor: colors.primarySoft,
                    },
                  ]}
                  onPress={() => {
                    setEditDestination(item);
                    setProvincePickerVisible(false);
                  }}
                  activeOpacity={0.7}
                  testID={`external-province-item-${item}`}
                >
                  <Text
                    style={[
                      s.pickerItemLabel,
                      item === editDestination && {
                        color: colors.primaryText,
                        fontFamily: "NotoSansLao_700Bold",
                      },
                    ]}
                  >
                    {item}
                  </Text>
                  {item === editDestination && (
                    <Feather
                      name="check"
                      size={16}
                      color={colors.primaryText}
                      style={{ marginLeft: "auto" }}
                    />
                  )}
                </TouchableOpacity>
              )}
              ItemSeparatorComponent={() => (
                <View style={{ height: 1, backgroundColor: colors.border }} />
              )}
            />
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
    flag: {
      width: 20,
      height: 13,
      borderRadius: 2,
      backgroundColor: colors.muted,
    },
    travellerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 12,
    },
    travellerLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    travellerName: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      marginTop: 1,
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
    summaryPct: {
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 11,
      color: colors.primaryText,
      marginTop: 2,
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
    daySection: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      overflow: "hidden",
    },
    daySectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      backgroundColor: colors.muted,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    daySectionBody: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      gap: 12,
    },
    daySectionLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
      flexShrink: 1,
    },
    daySectionSubtotal: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    daySectionSubtotalBase: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.foreground,
    },
    daySectionSubtotalKip: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      color: colors.mutedForeground,
      marginTop: 1,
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
    detailSectionLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      letterSpacing: 0.5,
      textTransform: "uppercase",
      color: colors.mutedForeground,
      marginBottom: 8,
    },
    detailChipRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      marginBottom: 4,
    },
    detailChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.muted,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    detailChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.foreground,
    },
    detailAmountSection: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 14,
      marginTop: 14,
    },
    detailAmountBig: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 28,
      color: colors.primaryText,
    },
    detailAmountSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    recordedRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 10,
    },
    recordedLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    recordedName: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      marginTop: 1,
    },
    detailAttachLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
      letterSpacing: 0.5,
      textTransform: "uppercase",
      color: colors.mutedForeground,
      marginTop: 14,
      marginBottom: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 14,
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
    expenseDesc: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
      flexShrink: 1,
    },
    categoryTag: {
      borderRadius: 6,
      backgroundColor: colors.muted,
      paddingHorizontal: 6,
      paddingVertical: 2,
      maxWidth: "45%",
    },
    categoryTagText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    expenseMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    slotSubheaderRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingBottom: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      marginTop: 2,
    },
    slotSubheader: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
      letterSpacing: 0.3,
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
    fundingValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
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
      backgroundColor: colors.overlay,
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
      color: colors.primaryText,
    },
    remapTargetMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    destPickerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    toggleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 4,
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
    destPickerText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      flexShrink: 1,
    },
    flagInRow: {
      fontSize: 18,
    },
    pickerList: {
      flexGrow: 0,
      maxHeight: 420,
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
    chooserBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 14,
      paddingHorizontal: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    chooserBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.foreground,
    },
  });
}
