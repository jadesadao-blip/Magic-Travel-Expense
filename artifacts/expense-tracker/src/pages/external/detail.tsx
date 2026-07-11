import { useEffect, useRef, useState } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetExternalTrip,
  useDeleteExternalExpense,
  useUpdateExternalTrip,
  useRemapExternalCurrency,
  useDeleteTrip,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  type ExternalExpense,
  type ExternalExchangeRate,
} from "@workspace/api-client-react";
import { BudgetBar } from "@/components/BudgetBar";
import ExternalExchangeCard from "@/components/ExternalExchangeCard";
import ExternalExpenseModal from "@/components/ExternalExpenseModal";
import ExternalShareDialog from "@/components/ExternalShareDialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { formatExternalExpenseType } from "@/lib/externalExpenseTypes";
import { storageUrl } from "@/lib/storage";
import {
  DESTINATION_LIST,
  getFlagImageUrl,
  getCountryCodePreview,
} from "@/constants/destinations";
import { LAO_PROVINCES } from "@/constants/laoProvinces";
import {
  parseAmountInput,
  formatAmountInput,
} from "@workspace/currency";
import UserAvatar from "@/components/UserAvatar";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ArrowLeft,
  Plus,
  Calendar,
  MapPin,
  Pencil,
  Trash2,
  FileText,
  ImageIcon,
  Users,
  Eye,
  Sunrise,
  Sun,
  Moon,
} from "lucide-react";

/** Sentinel option value for the domestic (within-Laos) destination choice. */
const DOMESTIC_OPTION = "__DOMESTIC__";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en")}`;
}

function fmtForeignAmount(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString("en", { maximumFractionDigits: 2 })}`;
}

function fmtDate(d: string): string {
  const date = new Date(d.includes("T") ? d : `${d}T00:00:00`);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function fmtDateShort(d: string): string {
  const date = new Date(d.includes("T") ? d : `${d}T00:00:00`);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

function addDays(dateStr: string, days: number): string {
  // Format from local Y/M/D components — NOT toISOString(), which converts to
  // UTC and shifts the date back a day in positive-offset zones (e.g. Laos,
  // UTC+7), producing an off-by-one where "Day 1" renders as the day before
  // the trip start.
  const d = new Date(`${dateStr.split("T")[0]}T00:00:00`);
  d.setDate(d.getDate() + days);
  if (isNaN(d.getTime())) return dateStr;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function diffDays(a: string, b: string): number {
  // Normalize both sides to local midnight of their date-only component so a
  // stored ISO timestamp (…T…Z) never skews the day count against a date-only
  // string.
  const da = new Date(`${a.split("T")[0]}T00:00:00`).getTime();
  const db = new Date(`${b.split("T")[0]}T00:00:00`).getTime();
  return Math.round((da - db) / 86400000);
}

export default function ExternalTripDetail() {
  const [, params] = useRoute("/external/trips/:id");
  const [, setLocation] = useLocation();
  const tripId = params?.id ? Number(params.id) : 0;
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();

  const { data, isLoading, isError } = useGetExternalTrip(tripId);

  const deleteExpense = useDeleteExternalExpense();
  const updateTrip = useUpdateExternalTrip();
  const remapCurrency = useRemapExternalCurrency();
  const { mutateAsync: deleteTrip, isPending: isDeleting } = useDeleteTrip();

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  // Edit/Delete chooser opened from the labeled header "Edit" button.
  const [editChooserOpen, setEditChooserOpen] = useState(false);

  // Edit plan dialog (name, destination, dates, total cash, exchange rates)
  const [editPlanOpen, setEditPlanOpen] = useState(false);
  const [editPlanName, setEditPlanName] = useState("");
  const [editPlanStart, setEditPlanStart] = useState("");
  const [editPlanEnd, setEditPlanEnd] = useState("");
  const [editDestType, setEditDestType] = useState<"international" | "domestic">(
    "international",
  );
  const [editDestination, setEditDestination] = useState("");
  // Per-currency cash rows keyed by currency code (display strings). The
  // initial snapshot detects real user edits so untouched saves send nothing.
  const [editCashAmounts, setEditCashAmounts] = useState<Record<string, string>>({});
  const [editCashAmountsInitial, setEditCashAmountsInitial] = useState<
    Record<string, string>
  >({});
  // Credit-card limit rows (same shape as the cash rows). The toggle mirrors
  // whether the plan carries a credit card; unchecking clears it on save.
  const [editHasCreditCard, setEditHasCreditCard] = useState(false);
  const [editHasCreditCardInitial, setEditHasCreditCardInitial] = useState(false);
  const [editCreditAmounts, setEditCreditAmounts] = useState<
    Record<string, string>
  >({});
  const [editCreditAmountsInitial, setEditCreditAmountsInitial] = useState<
    Record<string, string>
  >({});

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExternalExpense | null>(
    null,
  );
  // Read-only detail view: external users record an expense and later want to
  // reopen it to see what they logged (type, date, amount, receipt) without
  // having to enter edit mode.
  const [viewingExpense, setViewingExpense] = useState<ExternalExpense | null>(
    null,
  );
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);

  // Exchange rate editor state
  const [draftRates, setDraftRates] = useState<ExternalExchangeRate[]>([]);
  const [draftRateInputs, setDraftRateInputs] = useState<Record<string, string>>({});
  const [newCurrency, setNewCurrency] = useState("");
  const [newRate, setNewRate] = useState("");
  const [expenseCurrencyCounts, setExpenseCurrencyCounts] = useState<Record<string, number>>({});
  const [pendingRemoveCurrency, setPendingRemoveCurrency] = useState<string | null>(null);
  const [remapStep, setRemapStep] = useState<"pick" | null>(null);

  // Auto-open the edit-plan dialog when arriving from the list's three-dot
  // menu deep link (…?edit=plan). Runs once after the trip loads, cleans the
  // query string, and respects the same owner-only gating as the header
  // "Edit" button — a non-owner deep link just lands on the plain detail page.
  const searchString = useSearch();
  const autoEditHandled = useRef(false);
  useEffect(() => {
    if (autoEditHandled.current || !data) return;
    if (new URLSearchParams(searchString).get("edit") !== "plan") return;
    autoEditHandled.current = true;
    setLocation(`/external/trips/${tripId}`, { replace: true });
    if (data.trip.isOwner) openEditPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, searchString]);

  function isRateStringValid(s: string): boolean {
    if (!s.trim()) return false;
    const n = Number(s.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0;
  }

  async function refresh() {
    await qc.invalidateQueries({ queryKey: getGetExternalTripQueryKey(tripId) });
    await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
  }

  /** Rate for 1 unit of the trip's base currency in LAK, from a rate list. */
  function baseRateFrom(rates: ExternalExchangeRate[]): number {
    if (trip.baseCurrency === "LAK") return 1;
    return rates.find((r) => r.currency === trip.baseCurrency)?.rate ?? 0;
  }

  function openEditPlan() {
    setEditPlanName(trip.tripName);
    setEditPlanStart(trip.startDate.split("T")[0]);
    setEditPlanEnd(trip.endDate.split("T")[0]);

    // Destination — domestic (Lao province) vs international country
    const dest = trip.destination ?? "";
    setEditDestType(
      dest && LAO_PROVINCES.includes(dest) ? "domestic" : "international",
    );
    setEditDestination(dest);

    // Exchange rate draft (edited inline in this dialog)
    const rates = trip.exchangeRates.map((r) => ({ ...r }));
    setDraftRates(rates);
    setDraftRateInputs(
      Object.fromEntries(rates.map((r) => [r.currency, String(r.rate)])),
    );
    setNewCurrency("");
    setNewRate("");
    setPendingRemoveCurrency(null);
    setRemapStep(null);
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
        seeded[c.currency] = formatAmountInput(String(c.amount));
      }
    } else if (trip.totalCash != null) {
      const baseRate = baseRateFrom(rates);
      const inBase = baseRate > 0 ? trip.totalCash / baseRate : trip.totalCash;
      seeded[trip.baseCurrency] = formatAmountInput(
        String(Math.round(inBase * 100) / 100),
      );
    }
    setEditCashAmounts(seeded);
    setEditCashAmountsInitial(seeded);

    // Credit-card limit rows: seeded from the stored per-currency breakdown.
    const seededCredit: Record<string, string> = {};
    if (trip.creditCardAmounts && trip.creditCardAmounts.length > 0) {
      for (const c of trip.creditCardAmounts) {
        seededCredit[c.currency] = formatAmountInput(String(c.amount));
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
      toast({ variant: "destructive", title: t.external.validateName });
      return;
    }
    if (!editPlanStart || !editPlanEnd) {
      toast({ variant: "destructive", title: t.external.validateDates });
      return;
    }
    if (editPlanEnd < editPlanStart) {
      toast({ variant: "destructive", title: t.external.editPlanEndBeforeStart });
      return;
    }
    for (const r of draftRates) {
      if (!Number.isFinite(r.rate) || r.rate <= 0) {
        toast({ variant: "destructive", title: t.external.rateInvalidFor(r.currency) });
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
    if (editPlanStart !== trip.startDate.split("T")[0]) payload.startDate = editPlanStart;
    if (editPlanEnd !== trip.endDate.split("T")[0]) payload.endDate = editPlanEnd;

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
      const raw = parseAmountInput(editCashAmounts[code] ?? "");
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) {
        toast({ variant: "destructive", title: t.external.amountMustBePositive });
        return;
      }
      const rate =
        code === "LAK"
          ? 1
          : draftRates.find((r) => r.currency === code)?.rate ?? 0;
      if (!(rate > 0)) {
        toast({ variant: "destructive", title: t.external.rateInvalidFor(code) });
        return;
      }
      cashEntries.push({ currency: code, amount: n });
    }
    const cashChanged =
      JSON.stringify(
        editCashRowCurrencies.map((c) => [c, parseAmountInput(editCashAmounts[c] ?? "")]),
      ) !==
      JSON.stringify(
        editCashRowCurrencies.map((c) => [c, parseAmountInput(editCashAmountsInitial[c] ?? "")]),
      );
    if (cashChanged || (ratesChanged && cashEntries.length > 0)) {
      payload.cashAmounts = cashEntries;
    }

    // Credit-card limit rows: same field-presence contract as cash. Unchecking
    // the toggle (or blanking all rows) sends [] which clears the stored card.
    const creditEntries: { currency: string; amount: number }[] = [];
    if (editHasCreditCard) {
      for (const code of editCreditRowCurrencies) {
        const raw = parseAmountInput(editCreditAmounts[code] ?? "");
        if (raw === "") continue;
        const n = Number(raw);
        if (!Number.isFinite(n) || n <= 0) {
          toast({ variant: "destructive", title: t.external.amountMustBePositive });
          return;
        }
        const rate =
          code === "LAK"
            ? 1
            : draftRates.find((r) => r.currency === code)?.rate ?? 0;
        if (!(rate > 0)) {
          toast({ variant: "destructive", title: t.external.rateInvalidFor(code) });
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
          parseAmountInput(editCreditAmounts[c] ?? ""),
        ]),
      ) !==
        JSON.stringify(
          editCreditRowCurrencies.map((c) => [
            c,
            parseAmountInput(editCreditAmountsInitial[c] ?? ""),
          ]),
        );
    if (creditChanged || (ratesChanged && creditEntries.length > 0)) {
      payload.creditCardAmounts = creditEntries;
    }

    if (Object.keys(payload).length === 0) {
      setEditPlanOpen(false);
      return;
    }
    try {
      await updateTrip.mutateAsync({ tripId, data: payload });
      setEditPlanOpen(false);
      await refresh();
      toast({ title: t.external.editPlanSuccess });
    } catch {
      toast({ variant: "destructive", title: t.external.editPlanFail });
    }
  }

  function handleAddDraftRate() {
    const currency = newCurrency.trim().toUpperCase();
    if (!currency) return;
    if (!isRateStringValid(newRate)) {
      toast({ variant: "destructive", title: t.external.rateMustBePositive });
      return;
    }
    if (draftRates.some((r) => r.currency === currency)) {
      toast({ variant: "destructive", title: t.external.currencyExists });
      return;
    }
    const rate = Number(newRate.replace(/,/g, ""));
    setDraftRates((prev) => [...prev, { currency, rate }]);
    setDraftRateInputs((prev) => ({ ...prev, [currency]: newRate }));
    setNewCurrency("");
    setNewRate("");
  }

  function doRemoveDraftRate(currency: string) {
    setDraftRates((prev) => prev.filter((r) => r.currency !== currency));
    setDraftRateInputs((prev) => {
      const next = { ...prev };
      delete next[currency];
      return next;
    });
    setPendingRemoveCurrency(null);
    setRemapStep(null);
  }

  async function handleConfirmRemap(toCurrency: string) {
    if (!pendingRemoveCurrency) return;
    const fromCurrency = pendingRemoveCurrency;
    try {
      await remapCurrency.mutateAsync({ tripId, data: { fromCurrency, toCurrency } });
      // Update the local expense-currency counts so the callout reflects reality
      setExpenseCurrencyCounts((prev) => {
        const next = { ...prev };
        const moved = next[fromCurrency] ?? 0;
        delete next[fromCurrency];
        if (moved > 0) next[toCurrency] = (next[toCurrency] ?? 0) + moved;
        return next;
      });
      doRemoveDraftRate(fromCurrency);
      await refresh();
      toast({ title: t.external.remapSuccess(fromCurrency, toCurrency) });
    } catch (err) {
      const apiMsg = (err as { data?: { error?: unknown } })?.data?.error;
      const title = typeof apiMsg === "string" && apiMsg ? apiMsg : t.external.remapFail;
      toast({ variant: "destructive", title });
    }
  }

  function handleRemoveDraftRate(currency: string) {
    const usedCount = expenseCurrencyCounts[currency] ?? 0;
    if (usedCount > 0) {
      setPendingRemoveCurrency(currency);
      return;
    }
    doRemoveDraftRate(currency);
  }

  function handleEditDraftRate(currency: string, value: string) {
    setDraftRateInputs((prev) => ({ ...prev, [currency]: value }));
    const rate = Number(value.replace(/,/g, ""));
    setDraftRates((prev) =>
      prev.map((r) => (r.currency === currency ? { ...r, rate } : r)),
    );
  }

  async function handleDeleteExpense(id: number) {
    if (!globalThis.confirm(t.external.deleteExpenseConfirm)) return;
    try {
      await deleteExpense.mutateAsync({ expenseId: id });
      await refresh();
    } catch {
      toast({ variant: "destructive", title: t.external.deleteFail });
    }
  }

  async function handleConfirmDeleteTrip() {
    try {
      await deleteTrip({ tripId });
      await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      toast({ title: t.external.deleteTripSuccess });
      setLocation("/external");
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 403 || status === 400) {
        toast({ variant: "destructive", title: t.external.deleteTripStatusError });
      } else {
        toast({ variant: "destructive", title: t.external.deleteFail });
      }
    } finally {
      setDeleteConfirmOpen(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => window.history.back()}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t.external.back}
        </button>
        <p className="text-center text-muted-foreground py-20">
          {t.external.notFound}
        </p>
      </div>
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
  // For external users, recording spend IS the plan — there is no separate
  // activity budget. When no activities carry a planned amount, the "Plan"
  // figure falls back to the cash the traveler brought, so the summary shows a
  // meaningful baseline instead of 0.
  const planBaseline =
    summary.plannedTotal > 0
      ? summary.plannedTotal
      : trip.totalCash != null && trip.totalCash > 0
        ? trip.totalCash
        : 0;
  const remaining = planBaseline - summary.actualTotal;
  const overallPct = planBaseline > 0
    ? Math.round((summary.actualTotal / planBaseline) * 100)
    : null;
  const overallOver = summary.actualTotal > planBaseline;

  const canEdit = trip.permission !== "VIEW";
  const isOwner = trip.isOwner;

  // Funding-source split: expenses recorded as CREDIT_CARD draw on the card's
  // limit; everything else (including legacy rows with no payment method)
  // counts as cash. Only shown when the plan actually has a credit card.
  const hasCreditCard =
    (trip.creditCardAmounts != null && trip.creditCardAmounts.length > 0) ||
    (trip.totalCredit != null && trip.totalCredit > 0);
  const creditSpent = expenses
    .filter((e) => e.paymentMethod === "CREDIT_CARD")
    .reduce((s, e) => s + e.amountLak, 0);
  const cashSpent = summary.actualTotal - creditSpent;
  const cashBudget = trip.totalCash ?? 0;
  const creditBudget = trip.totalCredit ?? 0;

  // When the plan's budget is in a foreign currency, show amounts in that
  // currency first with the kip (₭) equivalent underneath. All amounts are
  // stored in LAK, so we divide by the base-currency rate for display.
  //
  // CONTRACT — "derive foreign display from the stored rate":
  //   foreignShown = storedLak / baseRate
  // The base rate is a *display lens*, not a stored amount. If a traveler edits
  // it mid-trip, the foreign figures MUST shift while the kip totals (source of
  // truth) stay fixed. Do NOT store the foreign amount or couple the kip line to
  // the rate. Pinned by external-detail-rate-edit-recompute.test.tsx.
  const isForeignBase = trip.baseCurrency !== "LAK";
  const baseRate = isForeignBase
    ? (trip.exchangeRates.find((r) => r.currency === trip.baseCurrency)?.rate ?? null)
    : null;
  const showBase = isForeignBase && baseRate != null && baseRate > 0;

  /** Inline "USD 200 (≈ ₭3,300,000)" when a foreign base currency applies, else "₭…". */
  function fmtMoneyInline(lak: number): string {
    if (showBase && baseRate) {
      return `${fmtForeignAmount(trip.baseCurrency, lak / baseRate)} (${t.external.approxKip(
        Math.round(lak).toLocaleString("en"),
      )})`;
    }
    return fmtLak(lak);
  }

  /** Stacked total: foreign value (bold) with kip equivalent below, or kip only. */
  function MoneyStacked({
    lak,
    testId,
    over = false,
  }: {
    lak: number;
    testId: string;
    over?: boolean;
  }) {
    if (showBase && baseRate) {
      return (
        <>
          <p data-testid={testId} className={`text-xl font-bold ${over ? "text-destructive" : ""}`}>
            {fmtForeignAmount(trip.baseCurrency, lak / baseRate)}
          </p>
          <p
            data-testid={`${testId}-kip`}
            className="text-xs font-normal text-muted-foreground"
          >
            {t.external.approxKip(Math.round(lak).toLocaleString("en"))}
          </p>
        </>
      );
    }
    return (
      <p data-testid={testId} className={`text-xl font-bold ${over ? "text-destructive" : ""}`}>
        {fmtLak(lak)}
      </p>
    );
  }

  // Group expenses by day relative to trip start
  interface ExpenseGroup {
    label: string;
    date: string | null;
    dayNumber: number | null;
    expenses: ExternalExpense[];
    total: number;
  }
  const expenseGroups: ExpenseGroup[] = [];
  const otherExpenses: ExternalExpense[] = [];

  if (expenses.length > 0) {
    const tripStart = trip.startDate;
    const tripEnd = trip.endDate;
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
        label: t.external.dayGroup(dn, fmtDateShort(dateStr)),
        date: dateStr,
        dayNumber: dn,
        expenses: dayExpenses,
        total: dayExpenses.reduce((s, e) => s + e.amountLak, 0),
      });
    }
    if (otherExpenses.length > 0) {
      expenseGroups.push({
        label: t.external.otherGroup,
        date: null,
        dayNumber: null,
        expenses: otherExpenses,
        total: otherExpenses.reduce((s, e) => s + e.amountLak, 0),
      });
    }
  }

  const useGroupedExpenses = expenseGroups.length > 0;

  function slotLabel(slot: string): string {
    return slot === "morning"
      ? t.external.slotMorning
      : slot === "noon"
        ? t.external.slotNoon
        : slot === "night"
          ? t.external.slotNight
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
    for (const s of order) {
      if (buckets.has(s)) out.push({ slot: s, rows: buckets.get(s)! });
    }
    if (buckets.has(null)) out.push({ slot: null, rows: buckets.get(null)! });
    return out;
  }

  function ExpenseRow({ e, showDate = false }: { e: ExternalExpense; showDate?: boolean }) {
    return (
      <div
        key={e.id}
        data-testid={`row-expense-${e.id}`}
        role="button"
        tabIndex={0}
        onClick={() => setViewingExpense(e)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            setViewingExpense(e);
          }
        }}
        className="flex items-center gap-3 border-b border-border/60 py-2 first:pt-0 last:border-0 last:pb-0 cursor-pointer rounded-lg hover:bg-muted/40 transition-colors"
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {formatExternalExpenseType(t.external.expenseTypes, e.category)}
            </span>
            {e.remark && (
              <p
                data-testid={`expense-desc-${e.id}`}
                className="font-medium truncate"
              >
                {e.remark}
              </p>
            )}
            {e.attachments.length > 0 &&
              (e.attachments[0].fileType
                .toLowerCase()
                .includes("pdf") ? (
                <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              ))}
          </div>
          {(showDate || e.activityName) && (
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              {showDate ? fmtDate(e.expenseDate) : ""}
              {showDate && e.activityName ? " · " : ""}
              {e.activityName ?? ""}
            </p>
          )}
        </div>
        {e.currency !== "LAK" ? (
          <div className="text-right whitespace-nowrap">
            <p
              data-testid={`expense-amount-${e.id}`}
              className="font-bold text-sm text-primary/90"
            >
              {fmtForeignAmount(e.currency, e.amountPaid)}
            </p>
            <p
              data-testid={`expense-amount-${e.id}-kip`}
              className="text-xs font-normal text-muted-foreground"
            >
              {t.external.approxKip(Math.round(e.amountLak).toLocaleString("en"))}
            </p>
          </div>
        ) : (
          <p
            data-testid={`expense-amount-${e.id}`}
            className="font-bold text-sm text-primary/90 whitespace-nowrap"
          >
            {fmtMoneyInline(e.amountLak)}
          </p>
        )}
        {canEdit && (
          <>
            <button
              onClick={(ev) => {
                ev.stopPropagation();
                setEditingExpense(e);
                setExpenseModalOpen(true);
              }}
              data-testid={`button-edit-expense-${e.id}`}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={(ev) => {
                ev.stopPropagation();
                handleDeleteExpense(e.id);
              }}
              data-testid={`button-delete-expense-${e.id}`}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <button
        onClick={() => window.history.back()}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        {t.external.back}
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight break-words">{trip.tripName}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {trip.destination && (
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                <img
                  src={getFlagImageUrl(getCountryCodePreview(trip.destination))}
                  alt=""
                  className="h-3.5 w-5 rounded-[2px] object-cover"
                />
                {trip.destination}
              </span>
            )}
            <span
              className="flex items-center gap-1.5"
              data-testid="text-trip-dates"
            >
              <Calendar className="h-3.5 w-3.5" />
              {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)}
            </span>
          </div>
          {trip.ownerName && (
            <div
              className="mt-3 flex items-center gap-2"
              data-testid="detail-traveller"
            >
              <UserAvatar
                userId={trip.ownerId}
                name={trip.ownerName}
                hasAvatar={!!trip.ownerAvatarUrl}
                size={32}
              />
              <div className="min-w-0 leading-tight">
                <p className="text-[11px] text-muted-foreground">
                  {t.external.travellerLabel}
                </p>
                <p className="text-sm font-semibold truncate">{trip.ownerName}</p>
              </div>
            </div>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {!canEdit && (
            <span
              data-testid="badge-view-only"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground"
            >
              <Eye className="h-3.5 w-3.5" />
              {t.external.viewOnly}
            </span>
          )}
          {isOwner && (
            <button
              onClick={() => setShareDialogOpen(true)}
              data-testid="button-share-plan"
              className="inline-flex items-center gap-2 whitespace-nowrap border border-border hover:bg-muted px-3 py-2 rounded-xl font-medium text-sm transition-all active:scale-95"
            >
              <Users className="h-4 w-4 shrink-0" />
              {t.external.share}
            </button>
          )}
          {isOwner && (
            <button
              onClick={() => setEditChooserOpen(true)}
              data-testid="button-edit-trip"
              className="inline-flex items-center gap-2 whitespace-nowrap border border-border hover:bg-muted px-3 py-2 rounded-xl font-medium text-sm transition-all active:scale-95"
            >
              <Pencil className="h-4 w-4 shrink-0" />
              {t.external.edit}
            </button>
          )}
          {canEdit && (
            <button
              onClick={() => {
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
              data-testid="button-add-external-expense"
              className="inline-flex w-full basis-full items-center justify-center gap-2 whitespace-nowrap bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 sm:w-auto sm:basis-auto sm:flex-none"
            >
              <Plus className="h-4 w-4 shrink-0" />
              {t.external.recordExpense}
            </button>
          )}
        </div>
      </div>

      {/* Overall budget bar */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">{t.external.colPlanned}</p>
            <MoneyStacked lak={planBaseline} testId="text-planned-total" />
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">{t.external.colActual}</p>
            <MoneyStacked lak={summary.actualTotal} testId="text-actual-total" />
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">{t.external.remaining}</p>
            <MoneyStacked lak={remaining} testId="text-remaining-total" over={overallOver} />
          </div>
        </div>
        {planBaseline > 0 && (
          <div className="space-y-1">
            <BudgetBar actual={summary.actualTotal} planned={planBaseline} testId="overall" />
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              {overallPct != null && (
                <span className={overallOver ? "text-destructive font-medium" : ""}>
                  {overallOver
                    ? t.external.overBudget
                    : t.external.budgetUsed(overallPct)}
                </span>
              )}
              <span className={overallOver ? "text-destructive" : ""}>
                {overallOver ? `+${fmtMoneyInline(summary.actualTotal - planBaseline)}` : ""}
              </span>
            </div>
          </div>
        )}
        {summary.currencyTotals.filter((c) => c.currency !== "LAK").length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border">
            {summary.currencyTotals
              .filter((c) => c.currency !== "LAK")
              .map((c) => (
                <span
                  key={c.currency}
                  className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground"
                >
                  {fmtForeignAmount(c.currency, c.amount)}
                </span>
              ))}
          </div>
        )}
        {((trip.totalCash != null && trip.totalCash > 0) ||
          (trip.cashAmounts != null && trip.cashAmounts.length > 0)) && (
          <div className="flex items-start justify-between gap-2 pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground pt-0.5">
              {t.external.totalCashDisplay}
            </p>
            <div className="flex flex-col items-end gap-1">
              {trip.cashAmounts != null && trip.cashAmounts.length > 0 && (
                <div
                  data-testid="text-total-cash-breakdown"
                  className="flex flex-wrap justify-end gap-1.5"
                >
                  {trip.cashAmounts.map((c) => (
                    <span
                      key={c.currency}
                      className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground"
                    >
                      {c.currency === "LAK"
                        ? fmtMoneyInline(c.amount)
                        : fmtForeignAmount(c.currency, c.amount)}
                    </span>
                  ))}
                </div>
              )}
              {trip.totalCash != null && trip.totalCash > 0 && (
                <p
                  data-testid="text-total-cash"
                  className="text-sm font-semibold whitespace-nowrap"
                >
                  {fmtMoneyInline(trip.totalCash)}
                </p>
              )}
            </div>
          </div>
        )}
        {hasCreditCard && (
          <div className="flex items-start justify-between gap-2 pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground pt-0.5">
              {t.external.creditLimitDisplay}
            </p>
            <div className="flex flex-col items-end gap-1">
              {trip.creditCardAmounts != null &&
                trip.creditCardAmounts.length > 0 && (
                  <div
                    data-testid="text-credit-limit-breakdown"
                    className="flex flex-wrap justify-end gap-1.5"
                  >
                    {trip.creditCardAmounts.map((c) => (
                      <span
                        key={c.currency}
                        className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground"
                      >
                        {c.currency === "LAK"
                          ? fmtMoneyInline(c.amount)
                          : fmtForeignAmount(c.currency, c.amount)}
                      </span>
                    ))}
                  </div>
                )}
              {trip.totalCredit != null && trip.totalCredit > 0 && (
                <p
                  data-testid="text-total-credit"
                  className="text-sm font-semibold whitespace-nowrap"
                >
                  {fmtMoneyInline(trip.totalCredit)}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Cash vs credit-card split balances */}
      {hasCreditCard && (
        <div
          data-testid="card-funding-split"
          className="rounded-2xl border border-border bg-card p-5 space-y-3"
        >
          <h2 className="text-sm font-bold">{t.external.fundingSplitTitle}</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border p-3 space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                {t.external.payCash}
              </p>
              <p
                data-testid="text-cash-spent"
                className="text-sm font-semibold"
              >
                {t.external.fundingSpent(fmtMoneyInline(cashSpent))}
              </p>
              {cashBudget > 0 && (
                <p
                  data-testid="text-cash-remaining"
                  className={`text-sm font-semibold ${
                    cashBudget - cashSpent < 0 ? "text-destructive" : ""
                  }`}
                >
                  {t.external.fundingRemaining(
                    fmtMoneyInline(cashBudget - cashSpent),
                  )}
                </p>
              )}
            </div>
            <div className="rounded-xl border border-border p-3 space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                {t.external.payCredit}
              </p>
              <p
                data-testid="text-credit-spent"
                className="text-sm font-semibold"
              >
                {t.external.fundingSpent(fmtMoneyInline(creditSpent))}
              </p>
              {creditBudget > 0 && (
                <p
                  data-testid="text-credit-remaining"
                  className={`text-sm font-semibold ${
                    creditBudget - creditSpent < 0 ? "text-destructive" : ""
                  }`}
                >
                  {t.external.fundingRemaining(
                    fmtMoneyInline(creditBudget - creditSpent),
                  )}
                </p>
              )}
            </div>
          </div>
        </div>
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

      {/* Exchange rates badge row */}
      {trip.exchangeRates.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {trip.exchangeRates.map((r) => (
            <span
              key={r.currency}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium"
            >
              1 {r.currency} = {r.rate.toLocaleString("en")} ₭
            </span>
          ))}
          {isOwner && (
            <button
              onClick={openEditPlan}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
              data-testid="button-edit-exchange-rates-badge"
            >
              <Pencil className="h-3 w-3" />
              {t.external.edit}
            </button>
          )}
        </div>
      )}

      {/* Expenses */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <h2 className="font-bold">{t.external.expensesTitle(expenses.length)}</h2>
        {expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.external.noExpenses}</p>
        ) : useGroupedExpenses ? (
          <div className="space-y-4">
            {expenseGroups.map((group) => (
              <div
                key={group.label}
                className="rounded-xl border border-border overflow-hidden"
              >
                <div className="flex items-center justify-between gap-2 bg-muted/60 px-3 py-2 border-b border-border">
                  <p className="text-sm font-bold truncate">{group.label}</p>
                  {showBase && baseRate ? (
                    <div className="text-right shrink-0">
                      <p
                        data-testid={`day-subtotal-${group.dayNumber ?? "other"}`}
                        className="text-xs font-semibold whitespace-nowrap"
                      >
                        {t.external.daySubtotal(
                          fmtForeignAmount(trip.baseCurrency, group.total / baseRate),
                        )}
                      </p>
                      <p
                        data-testid={`day-subtotal-${group.dayNumber ?? "other"}-kip`}
                        className="text-[10px] text-muted-foreground whitespace-nowrap"
                      >
                        {t.external.approxKip(Math.round(group.total).toLocaleString("en"))}
                      </p>
                    </div>
                  ) : (
                    <p
                      data-testid={`day-subtotal-${group.dayNumber ?? "other"}`}
                      className="text-xs font-semibold text-muted-foreground whitespace-nowrap"
                    >
                      {t.external.daySubtotal(fmtLak(group.total))}
                    </p>
                  )}
                </div>
                <div className="px-3 py-2.5 space-y-4">
                  {slotSubgroups(group.expenses).map((sub) => (
                    <div key={sub.slot ?? "__none__"} className="space-y-1">
                      {sub.slot && (
                        <p
                          data-testid={`slot-header-${sub.slot}`}
                          className="flex items-center gap-1.5 pb-1 border-b border-border/60 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                        >
                          {sub.slot === "morning" ? (
                            <Sunrise className="h-3.5 w-3.5 text-amber-500" />
                          ) : sub.slot === "noon" ? (
                            <Sun className="h-3.5 w-3.5 text-yellow-500" />
                          ) : (
                            <Moon className="h-3.5 w-3.5 text-indigo-400" />
                          )}
                          {slotLabel(sub.slot)}
                        </p>
                      )}
                      {sub.rows.map((e) => (
                        <ExpenseRow key={e.id} e={e} showDate={group.dayNumber == null} />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {expenses.map((e) => <ExpenseRow key={e.id} e={e} showDate />)}
          </div>
        )}
      </div>

      <ExternalExpenseModal
        tripId={tripId}
        tripStartDate={trip.startDate}
        tripEndDate={trip.endDate}
        baseCurrency={trip.baseCurrency}
        exchangeRates={trip.effectiveRates ?? trip.exchangeRates ?? []}
        hasCreditCard={hasCreditCard}
        expense={editingExpense}
        open={expenseModalOpen}
        onOpenChange={setExpenseModalOpen}
      />

      {/* Edit / Delete chooser (from the header "Edit" button) */}
      <Dialog open={editChooserOpen} onOpenChange={setEditChooserOpen}>
        <DialogContent className="max-w-sm" data-testid="dialog-edit-chooser">
          <DialogHeader>
            <DialogTitle>{t.external.editChooserTitle}</DialogTitle>
            <DialogDescription>{t.external.editChooserDesc}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 py-1">
            <button
              type="button"
              onClick={() => {
                setEditChooserOpen(false);
                openEditPlan();
              }}
              data-testid="button-edit-plan"
              className="flex items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm font-medium hover:bg-muted transition-all text-left"
            >
              <Pencil className="h-4 w-4 shrink-0" />
              {t.external.editPlanButton}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditChooserOpen(false);
                setDeleteConfirmOpen(true);
              }}
              data-testid="button-delete-trip"
              className="flex items-center gap-3 rounded-xl border border-destructive/40 px-4 py-3 text-sm font-medium text-destructive hover:bg-destructive/10 transition-all text-left"
            >
              <Trash2 className="h-4 w-4 shrink-0" />
              {t.external.deleteTripLabel}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {isOwner && (
        <ExternalShareDialog
          tripId={tripId}
          open={shareDialogOpen}
          onOpenChange={setShareDialogOpen}
        />
      )}

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.external.deleteTripConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.external.deleteTripConfirmDesc(trip?.tripName ?? "")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.external.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleConfirmDeleteTrip}
              disabled={isDeleting}
            >
              {t.external.deleteTripLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Read-only expense detail — lets any user (incl. view-only) reopen a
          recorded expense to see its details and attached receipt. */}
      <Dialog
        open={viewingExpense !== null}
        onOpenChange={(o) => {
          if (!o) setViewingExpense(null);
        }}
      >
        <DialogContent className="max-w-md" data-testid="dialog-expense-detail">
          {viewingExpense && (
            <>
              <DialogHeader>
                <DialogTitle>{t.external.viewDetails}</DialogTitle>
              </DialogHeader>
              <div className="space-y-5">
                {/* Overview — scannable tag chips for type, day and time of day */}
                <div className="space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t.external.sectionOverview}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium"
                      data-testid="detail-category"
                    >
                      {formatExternalExpenseType(
                        t.external.expenseTypes,
                        viewingExpense.category,
                      )}
                    </span>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium"
                      data-testid="detail-date"
                    >
                      <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                      {t.external.dayGroup(
                        viewingExpense.dayNumber ??
                          diffDays(
                            viewingExpense.expenseDate.includes("T")
                              ? viewingExpense.expenseDate.split("T")[0]
                              : viewingExpense.expenseDate,
                            trip.startDate,
                          ) + 1,
                        fmtDateShort(viewingExpense.expenseDate),
                      )}
                    </span>
                    {viewingExpense.timeSlot && (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium"
                        data-testid="detail-slot"
                      >
                        {viewingExpense.timeSlot === "morning" ? (
                          <Sunrise className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : viewingExpense.timeSlot === "noon" ? (
                          <Sun className="h-3.5 w-3.5 text-muted-foreground" />
                        ) : (
                          <Moon className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                        {slotLabel(viewingExpense.timeSlot)}
                      </span>
                    )}
                  </div>
                  {viewingExpense.activityName && (
                    <div className="flex items-start justify-between gap-4 text-sm">
                      <span className="shrink-0 text-muted-foreground">
                        {t.external.activityFieldLabel}
                      </span>
                      <span
                        className="text-right font-medium"
                        data-testid="detail-activity"
                      >
                        {viewingExpense.activityName}
                      </span>
                    </div>
                  )}
                  {viewingExpense.remark && (
                    <div className="flex items-start justify-between gap-4 text-sm">
                      <span className="shrink-0 text-muted-foreground">
                        {t.external.detailsLabel}
                      </span>
                      <span
                        className="text-right font-medium"
                        data-testid="detail-remark"
                      >
                        {viewingExpense.remark}
                      </span>
                    </div>
                  )}
                  {viewingExpense.recordedByUser && (
                    <div
                      className="flex items-center gap-2 pt-1"
                      data-testid="detail-recorded-by"
                    >
                      <UserAvatar
                        userId={viewingExpense.recordedByUser.userId}
                        name={viewingExpense.recordedByUser.name ?? ""}
                        hasAvatar={!!viewingExpense.recordedByUser.avatarUrl}
                        size={28}
                      />
                      <div className="min-w-0 leading-tight">
                        <p className="text-[11px] text-muted-foreground">
                          {t.external.recordedByLabel}
                        </p>
                        <p className="truncate text-sm font-semibold">
                          {viewingExpense.recordedByUser.name}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Amount — prominent, accent-coloured, with kip equivalent below */}
                <div className="space-y-1 border-t border-border pt-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t.external.sectionAmount}
                  </p>
                  {viewingExpense.currency !== "LAK" ? (
                    <>
                      <p
                        className="text-3xl font-bold text-primary"
                        data-testid="detail-amount"
                      >
                        {fmtForeignAmount(
                          viewingExpense.currency,
                          viewingExpense.amountPaid,
                        )}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {t.external.approxKip(
                          Math.round(viewingExpense.amountLak).toLocaleString(
                            "en",
                          ),
                        )}
                      </p>
                    </>
                  ) : showBase && baseRate ? (
                    <>
                      <p
                        className="text-3xl font-bold text-primary"
                        data-testid="detail-amount"
                      >
                        {fmtForeignAmount(
                          trip.baseCurrency,
                          viewingExpense.amountLak / baseRate,
                        )}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {t.external.approxKip(
                          Math.round(viewingExpense.amountLak).toLocaleString(
                            "en",
                          ),
                        )}
                      </p>
                    </>
                  ) : (
                    <p
                      className="text-3xl font-bold text-primary"
                      data-testid="detail-amount"
                    >
                      {fmtLak(viewingExpense.amountLak)}
                    </p>
                  )}
                </div>

                {/* Attachments — own section; click opens full size */}
                <div className="space-y-2 border-t border-border pt-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t.external.sectionAttachments}
                  </p>
                  {viewingExpense.attachments.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {viewingExpense.attachments.map((a, i) => {
                        const isPdf = a.fileType.toLowerCase().includes("pdf");
                        const url = storageUrl(a.fileUrl);
                        return isPdf ? (
                          <a
                            key={i}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            data-testid={`detail-attachment-${i}`}
                            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-muted/70"
                          >
                            <FileText className="h-6 w-6" />
                            <span className="text-[10px] font-medium">
                              {t.external.openFile}
                            </span>
                          </a>
                        ) : (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setLightboxUrl(url)}
                            data-testid={`detail-attachment-${i}`}
                            className="h-20 w-20 overflow-hidden rounded-lg border border-border bg-muted"
                          >
                            <img
                              src={url}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p
                      className="text-sm text-muted-foreground"
                      data-testid="detail-no-attachment"
                    >
                      {t.external.noAttachment}
                    </p>
                  )}
                </div>
              </div>
              <DialogFooter>
                <button
                  onClick={() => setViewingExpense(null)}
                  data-testid="button-close-detail"
                  className="px-4 py-2 rounded-xl border border-border text-sm font-medium hover:bg-muted transition-all"
                >
                  {t.external.closeLabel}
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit plan dialog — name, destination, dates, total cash, rates */}
      <Dialog
        open={editPlanOpen}
        onOpenChange={(open) => {
          if (!open) {
            setPendingRemoveCurrency(null);
            setRemapStep(null);
          }
          setEditPlanOpen(open);
        }}
      >
        <DialogContent
          className="max-w-md max-h-[90vh] overflow-y-auto"
          data-testid="dialog-edit-plan"
        >
          <DialogHeader>
            <DialogTitle>{t.external.editPlanTitle}</DialogTitle>
            <DialogDescription className="sr-only">
              {t.external.editPlanTitle}
            </DialogDescription>
          </DialogHeader>

          {/* Inline remove-rate confirmation (shown instead of the form) */}
          {pendingRemoveCurrency !== null ? (
            <div className="space-y-4" data-testid="confirm-remove-rate">
              {remapStep === "pick" ? (
                /* Step 2: currency picker */
                <>
                  <div className="rounded-lg border border-border bg-muted px-4 py-3 space-y-1">
                    <p className="text-sm font-semibold">
                      {t.external.remapPickTitle(
                        expenseCurrencyCounts[pendingRemoveCurrency] ?? 0,
                        pendingRemoveCurrency,
                      )}
                    </p>
                  </div>
                  {draftRates.filter((r) => r.currency !== pendingRemoveCurrency).length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-2">
                      {t.external.remapNoTargets}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {draftRates
                        .filter((r) => r.currency !== pendingRemoveCurrency)
                        .map((r) => (
                          <button
                            key={r.currency}
                            onClick={() => handleConfirmRemap(r.currency)}
                            disabled={remapCurrency.isPending}
                            data-testid={`button-remap-to-${r.currency}`}
                            className="px-4 py-2 rounded-xl border border-primary text-primary text-sm font-semibold hover:bg-primary/10 transition-all disabled:opacity-50"
                          >
                            {r.currency}
                          </button>
                        ))}
                    </div>
                  )}
                  <div className="flex justify-end">
                    <button
                      onClick={() => setRemapStep(null)}
                      data-testid="button-remap-back"
                      className="px-4 py-2 rounded-xl border border-border text-sm font-medium hover:bg-muted transition-all"
                    >
                      {t.external.cancel}
                    </button>
                  </div>
                </>
              ) : (
                /* Step 1: choice — keep / remap / remove */
                <>
                  <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 space-y-2">
                    <p className="text-sm font-semibold text-destructive">
                      {t.external.removeRateInUseTitle(
                        expenseCurrencyCounts[pendingRemoveCurrency] ?? 0,
                        pendingRemoveCurrency,
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t.external.removeRateInUseBody}
                    </p>
                  </div>
                  <div className="flex gap-2 justify-end flex-wrap">
                    <button
                      onClick={() => setPendingRemoveCurrency(null)}
                      data-testid="button-keep-rate"
                      className="px-4 py-2 rounded-xl border border-border text-sm font-medium hover:bg-muted transition-all"
                    >
                      {t.external.keepRate}
                    </button>
                    <button
                      onClick={() => setRemapStep("pick")}
                      data-testid="button-remap-expenses"
                      className="px-4 py-2 rounded-xl border border-primary text-primary text-sm font-semibold hover:bg-primary/10 transition-all"
                    >
                      {t.external.remapExpenses}
                    </button>
                    <button
                      onClick={() => doRemoveDraftRate(pendingRemoveCurrency)}
                      data-testid="button-confirm-remove-rate"
                      className="px-4 py-2 rounded-xl bg-destructive text-destructive-foreground text-sm font-bold hover:bg-destructive/90 transition-all"
                    >
                      {t.external.removeRateAnyway}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-plan-name">{t.external.tripNameLabel}</Label>
                  <Input
                    id="edit-plan-name"
                    data-testid="input-edit-plan-name"
                    value={editPlanName}
                    onChange={(e) => setEditPlanName(e.target.value)}
                    placeholder={t.external.tripNameLabel}
                  />
                </div>

                {/* Destination picker (same canonical list as the create form) */}
                <div className="space-y-2">
                  <Label>{t.external.destinationLabel}</Label>
                  <Select
                    value={editDestType === "domestic" ? DOMESTIC_OPTION : editDestination}
                    onValueChange={(v) => {
                      if (v === DOMESTIC_OPTION) {
                        setEditDestType("domestic");
                        setEditDestination("");
                      } else {
                        setEditDestType("international");
                        setEditDestination(v);
                      }
                    }}
                  >
                    <SelectTrigger data-testid="select-edit-destination">
                      <SelectValue placeholder={t.external.destinationPlaceholder}>
                        {editDestType === "domestic" ? (
                          <span className="flex items-center gap-2">
                            <img
                              src={getFlagImageUrl("LA")}
                              alt=""
                              className="w-5 h-[14px] rounded-[2px] shrink-0 object-cover"
                            />
                            {t.external.destinationDomestic}
                          </span>
                        ) : (
                          editDestination &&
                          (() => {
                            const found = DESTINATION_LIST.find(
                              (d) => d.label === editDestination,
                            );
                            if (!found) return editDestination;
                            return (
                              <span className="flex items-center gap-2">
                                <img
                                  src={getFlagImageUrl(found.code)}
                                  alt=""
                                  className="w-5 h-[14px] rounded-[2px] shrink-0 object-cover"
                                />
                                {found.label}
                              </span>
                            );
                          })()
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={DOMESTIC_OPTION}>
                        <span className="flex items-center gap-2">
                          <img
                            src={getFlagImageUrl("LA")}
                            alt=""
                            className="w-5 h-[14px] rounded-[2px] shrink-0 object-cover"
                          />
                          {t.external.destinationDomestic}
                        </span>
                      </SelectItem>
                      {DESTINATION_LIST.map((d) => (
                        <SelectItem key={d.code} value={d.label}>
                          <span className="flex items-center gap-2">
                            <img
                              src={getFlagImageUrl(d.code)}
                              alt=""
                              className="w-5 h-[14px] rounded-[2px] shrink-0 object-cover"
                            />
                            {d.label}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {editDestType === "domestic" && (
                    <Select value={editDestination} onValueChange={setEditDestination}>
                      <SelectTrigger data-testid="select-edit-province">
                        <SelectValue placeholder={t.external.selectProvince} />
                      </SelectTrigger>
                      <SelectContent>
                        {LAO_PROVINCES.map((p) => (
                          <SelectItem key={p} value={p}>
                            {p}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="edit-plan-start">{t.external.startDateLabel}</Label>
                    <Input
                      id="edit-plan-start"
                      type="date"
                      data-testid="input-edit-plan-start"
                      value={editPlanStart}
                      onChange={(e) => setEditPlanStart(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-plan-end">{t.external.endDateLabel}</Label>
                    <Input
                      id="edit-plan-end"
                      type="date"
                      data-testid="input-edit-plan-end"
                      value={editPlanEnd}
                      onChange={(e) => setEditPlanEnd(e.target.value)}
                    />
                  </div>
                </div>

                {/* Total cash brought, one row per configured currency */}
                <div className="space-y-2">
                  <Label>{t.external.totalCashLabel}</Label>
                  {editCashRowCurrencies.map((code) => (
                    <div key={code} className="flex items-center gap-2">
                      <Input
                        data-testid={
                          code === trip.baseCurrency
                            ? "input-edit-total-cash"
                            : `input-edit-total-cash-${code}`
                        }
                        value={editCashAmounts[code] ?? ""}
                        onChange={(e) =>
                          setEditCashAmounts((prev) => ({
                            ...prev,
                            [code]: formatAmountInput(e.target.value),
                          }))
                        }
                        placeholder={t.external.totalCashPlaceholder}
                        inputMode="decimal"
                        className="flex-1"
                      />
                      <span className="text-sm text-muted-foreground w-12 text-center">
                        {code}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Credit card limit, same row pattern as cash */}
                <div className="space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="checkbox-edit-credit-card"
                      checked={editHasCreditCard}
                      onChange={(e) => setEditHasCreditCard(e.target.checked)}
                      className="h-4 w-4 rounded border-border accent-primary"
                    />
                    <span className="text-sm font-medium">
                      {t.external.creditCardToggle}
                    </span>
                  </label>
                  {editHasCreditCard && (
                    <>
                      <Label>{t.external.creditLimitLabel}</Label>
                      {editCreditRowCurrencies.map((code) => (
                        <div key={code} className="flex items-center gap-2">
                          <Input
                            data-testid={
                              code === trip.baseCurrency
                                ? "input-edit-credit-limit"
                                : `input-edit-credit-limit-${code}`
                            }
                            value={editCreditAmounts[code] ?? ""}
                            onChange={(e) =>
                              setEditCreditAmounts((prev) => ({
                                ...prev,
                                [code]: formatAmountInput(e.target.value),
                              }))
                            }
                            placeholder={t.external.totalCashPlaceholder}
                            inputMode="decimal"
                            className="flex-1"
                          />
                          <span className="text-sm text-muted-foreground w-12 text-center">
                            {code}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>

                {/* Exchange rates editor */}
                <div className="space-y-3 border-t border-border pt-4">
                  <div>
                    <p className="text-sm font-semibold">{t.external.exchangeRatesBtn}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.external.rateEditHint}
                    </p>
                  </div>

                  {Object.keys(expenseCurrencyCounts).length > 0 && (
                    <div
                      className="rounded-lg border border-border bg-muted px-3 py-2.5 space-y-1"
                      data-testid="callout-affected-expenses"
                    >
                      <p className="text-xs font-medium">
                        {t.external.affectedTitle}
                      </p>
                      {Object.entries(expenseCurrencyCounts).map(([currency, count]) => (
                        <p
                          key={currency}
                          className="text-xs text-muted-foreground"
                          data-testid={`callout-row-${currency}`}
                        >
                          {t.external.affectedRow(count, currency)}
                        </p>
                      ))}
                    </div>
                  )}

                  {draftRates.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-2">
                      {t.external.noRates}
                    </p>
                  )}
                  {draftRates.map((r) => {
                    const rawInput = draftRateInputs[r.currency] ?? "";
                    const fieldInvalid = !isRateStringValid(rawInput);
                    return (
                      <div key={r.currency} className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="w-16 shrink-0 text-sm font-medium">
                            {r.currency}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            1 {r.currency} =
                          </span>
                          <Input
                            value={rawInput}
                            onChange={(e) =>
                              handleEditDraftRate(
                                r.currency,
                                e.target.value.replace(/[^0-9.]/g, ""),
                              )
                            }
                            inputMode="decimal"
                            placeholder={t.external.ratePlaceholder}
                            className={`flex-1 h-9 ${fieldInvalid ? "border-destructive focus-visible:ring-destructive" : ""}`}
                            data-testid={`input-rate-${r.currency}`}
                          />
                          <span className="text-xs text-muted-foreground shrink-0">₭</span>
                          <button
                            onClick={() => handleRemoveDraftRate(r.currency)}
                            data-testid={`button-remove-rate-${r.currency}`}
                            className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {fieldInvalid && (
                          <p
                            className="text-xs text-destructive pl-[88px]"
                            data-testid={`error-rate-${r.currency}`}
                          >
                            {t.external.rateMustBePositive}
                          </p>
                        )}
                      </div>
                    );
                  })}

                  {/* Add new rate row */}
                  <div className="flex items-center gap-2 border-t border-border pt-3">
                    <Input
                      value={newCurrency}
                      onChange={(e) =>
                        setNewCurrency(e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase())
                      }
                      placeholder="USD"
                      maxLength={5}
                      className="w-20 h-9 uppercase"
                      data-testid="input-new-rate-currency"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleAddDraftRate();
                      }}
                    />
                    <span className="text-xs text-muted-foreground shrink-0">=</span>
                    <Input
                      value={newRate}
                      onChange={(e) =>
                        setNewRate(e.target.value.replace(/[^0-9.]/g, ""))
                      }
                      inputMode="decimal"
                      placeholder={t.external.ratePlaceholder}
                      className="flex-1 h-9"
                      data-testid="input-new-rate-value"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleAddDraftRate();
                      }}
                    />
                    <span className="text-xs text-muted-foreground shrink-0">₭</span>
                    <button
                      onClick={handleAddDraftRate}
                      data-testid="button-add-rate"
                      className="h-9 px-3 rounded-lg bg-muted hover:bg-muted/80 font-medium text-sm flex items-center gap-1"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
              <DialogFooter className="gap-2">
                <button
                  type="button"
                  onClick={() => setEditPlanOpen(false)}
                  className="flex-1 h-10 rounded-xl border border-border text-sm font-medium hover:bg-muted transition-all"
                >
                  {t.external.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleSavePlan}
                  disabled={
                    !editPlanName.trim() ||
                    !editPlanStart ||
                    !editPlanEnd ||
                    updateTrip.isPending ||
                    draftRates.some(
                      (r) => !isRateStringValid(draftRateInputs[r.currency] ?? ""),
                    )
                  }
                  data-testid="button-save-plan"
                  className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center gap-2 hover:bg-primary/90 transition-all disabled:opacity-50"
                >
                  {updateTrip.isPending && (
                    <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  )}
                  {t.external.save}
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Full-size receipt image lightbox */}
      <Dialog
        open={lightboxUrl !== null}
        onOpenChange={(o) => {
          if (!o) setLightboxUrl(null);
        }}
      >
        <DialogContent
          className="max-w-3xl p-2"
          data-testid="dialog-receipt-lightbox"
        >
          {lightboxUrl && (
            <img
              src={lightboxUrl}
              alt=""
              className="max-h-[80vh] w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
