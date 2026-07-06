import { useState, useRef } from "react";
import { useLocation, useRoute } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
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
  type ExternalExpense,
  type ExternalActivity,
  type ExternalExchangeRate,
} from "@workspace/api-client-react";
import { BudgetBar } from "@/components/BudgetBar";
import ExternalExpenseModal from "@/components/ExternalExpenseModal";
import ExternalShareDialog from "@/components/ExternalShareDialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { storageUrl } from "@/lib/storage";
import { getFlagEmoji, getCountryCodePreview } from "@/constants/destinations";
import {
  Dialog,
  DialogContent,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ArrowLeft,
  Plus,
  Calendar,
  MapPin,
  Pencil,
  Trash2,
  Check,
  X,
  FileText,
  ImageIcon,
  RefreshCw,
  Users,
  Eye,
  MoreVertical,
} from "lucide-react";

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
  const d = new Date(dateStr.includes("T") ? dateStr : `${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

function diffDays(a: string, b: string): number {
  const da = new Date(a.includes("T") ? a : `${a}T00:00:00`).getTime();
  const db = new Date(b.includes("T") ? b : `${b}T00:00:00`).getTime();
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

  const createActivity = useCreateExternalActivity();
  const updateActivity = useUpdateExternalActivity();
  const deleteActivity = useDeleteExternalActivity();
  const deleteExpense = useDeleteExternalExpense();
  const updateTrip = useUpdateExternalTrip();
  const remapCurrency = useRemapExternalCurrency();
  const { mutateAsync: deleteTrip, isPending: isDeleting } = useDeleteTrip();

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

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

  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityAmount, setNewActivityAmount] = useState("");
  const [newActivityDayNumber, setNewActivityDayNumber] = useState<number | null>(null);
  const newActivityNameRef = useRef<HTMLInputElement>(null);
  const [editingActivityId, setEditingActivityId] = useState<number | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDayNumber, setEditDayNumber] = useState<number | null>(null);

  // Exchange rate editor state
  const [ratesDialogOpen, setRatesDialogOpen] = useState(false);
  const [draftRates, setDraftRates] = useState<ExternalExchangeRate[]>([]);
  const [draftRateInputs, setDraftRateInputs] = useState<Record<string, string>>({});
  const [newCurrency, setNewCurrency] = useState("");
  const [newRate, setNewRate] = useState("");
  const [expenseCurrencyCounts, setExpenseCurrencyCounts] = useState<Record<string, number>>({});
  const [pendingRemoveCurrency, setPendingRemoveCurrency] = useState<string | null>(null);
  const [remapStep, setRemapStep] = useState<"pick" | null>(null);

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

  async function refresh() {
    await qc.invalidateQueries({ queryKey: getGetExternalTripQueryKey(tripId) });
    await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
  }

  function openRatesDialog(currentRates: ExternalExchangeRate[]) {
    const rates = currentRates.map((r) => ({ ...r }));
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
    setRatesDialogOpen(true);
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

  async function handleSaveRates() {
    for (const r of draftRates) {
      if (!Number.isFinite(r.rate) || r.rate <= 0) {
        toast({ variant: "destructive", title: t.external.rateInvalidFor(r.currency) });
        return;
      }
    }
    try {
      await updateTrip.mutateAsync({ tripId, data: { exchangeRates: draftRates } });
      setRatesDialogOpen(false);
      await refresh();
      toast({ title: t.external.saveRatesSuccess });
    } catch {
      toast({ variant: "destructive", title: t.external.saveRatesFail });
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
      toast({ title: t.external.activityAlreadyExists });
      return;
    }
    setNewActivityName(label);
    requestAnimationFrame(() => newActivityNameRef.current?.focus());
  }

  async function handleAddActivity() {
    if (!newActivityName.trim()) return;
    if (isAmountStringInvalid(newActivityAmount)) return;
    try {
      await createActivity.mutateAsync({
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
      toast({ variant: "destructive", title: t.external.addFail });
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
      await updateActivity.mutateAsync({
        activityId: id,
        data: {
          name: editName.trim(),
          plannedAmount:
            editAmount.trim() === ""
              ? null
              : Number(editAmount.replace(/,/g, "")),
          dayNumber: editDayNumber,
        },
      });
      setEditingActivityId(null);
      await refresh();
    } catch {
      toast({ variant: "destructive", title: t.external.editFail });
    }
  }

  async function handleDeleteActivity(id: number) {
    if (!globalThis.confirm(t.external.deleteActivityConfirm)) return;
    try {
      await deleteActivity.mutateAsync({ activityId: id });
      await refresh();
    } catch {
      toast({ variant: "destructive", title: t.external.deleteFail });
    }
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

  const { trip, activities, expenses, summary } = data;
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

  const tripLength = diffDays(trip.endDate, trip.startDate) + 1;

  // Per-activity foreign-currency totals derived from already-fetched expenses.
  // Map: activityId -> [{currency, amount}] (non-LAK only, sorted by currency).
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

  function ActivityRow({ a }: { a: ExternalActivity }) {
    const isEditing = editingActivityId === a.id;
    const actOver = a.plannedAmount != null && a.actualLak > a.plannedAmount;
    return (
      <div
        key={a.id}
        data-testid={`row-activity-${a.id}`}
        className="border-b border-border pb-3 last:border-0 last:pb-0 space-y-1.5"
      >
        {isEditing ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="flex-1 h-9"
              />
              <div className="flex flex-col gap-0.5">
                <Input
                  value={editAmount}
                  onChange={(e) =>
                    setEditAmount(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                  placeholder={t.external.budgetPlaceholder}
                  inputMode="decimal"
                  className="w-24 h-9"
                />
                {isAmountStringInvalid(editAmount) && (
                  <p className="text-xs text-destructive px-1">{t.external.amountMustBePositive}</p>
                )}
              </div>
              <button
                onClick={() => saveEditActivity(a.id)}
                disabled={isAmountStringInvalid(editAmount)}
                data-testid={`button-save-activity-${a.id}`}
                className="h-8 w-8 flex items-center justify-center rounded-lg text-primary hover:bg-primary/10 disabled:opacity-40"
              >
                <Check className="h-4 w-4" />
              </button>
              <button
                onClick={() => setEditingActivityId(null)}
                className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {hasDaySplit && (
              <div className="flex items-center gap-2 pl-0.5">
                <span className="text-xs text-muted-foreground shrink-0">
                  {t.external.dayPickerLabel}:
                </span>
                <select
                  value={editDayNumber ?? ""}
                  onChange={(e) =>
                    setEditDayNumber(e.target.value === "" ? null : Number(e.target.value))
                  }
                  data-testid={`select-activity-day-${a.id}`}
                  className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">{t.external.noDayOption}</option>
                  {Array.from({ length: tripLength }, (_, i) => {
                    const dn = i + 1;
                    const dateStr = addDays(trip.startDate, i);
                    return (
                      <option key={dn} value={dn}>
                        {t.external.daySection(dn, fmtDateShort(dateStr))}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{a.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t.external.planLabel}{" "}
                  {a.plannedAmount != null
                    ? fmtMoneyInline(a.plannedAmount)
                    : "—"}{" "}
                  · {t.external.actualLabel} {fmtMoneyInline(a.actualLak)}
                  {actOver && (
                    <span className="ml-1 text-destructive font-medium">
                      {t.external.overBudget}
                    </span>
                  )}
                </p>
                {(activityCurrencyTotals.get(a.id) ?? []).length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {(activityCurrencyTotals.get(a.id) ?? []).map((c) => (
                      <span
                        key={c.currency}
                        className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                      >
                        {fmtForeignAmount(c.currency, c.amount)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {canEdit && (
                <>
                  <button
                    onClick={() =>
                      startEditActivity(a.id, a.name, a.plannedAmount, a.dayNumber ?? null)
                    }
                    data-testid={`button-edit-activity-${a.id}`}
                    className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => handleDeleteActivity(a.id)}
                    data-testid={`button-delete-activity-${a.id}`}
                    className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
            <BudgetBar actual={a.actualLak} planned={a.plannedAmount} size="sm" testId={`activity-${a.id}`} />
          </>
        )}
      </div>
    );
  }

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

  function ExpenseRow({ e }: { e: ExternalExpense }) {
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
        className="flex items-center gap-3 border-b border-border pb-2 last:border-0 last:pb-0 cursor-pointer rounded-lg hover:bg-muted/40 transition-colors"
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-medium truncate">{e.category}</p>
            {e.timeSlot && (
              <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {slotLabel(e.timeSlot)}
              </span>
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
          {e.remark && (
            <p className="text-xs text-foreground/80 truncate">{e.remark}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {fmtDate(e.expenseDate)}
            {e.activityName ? ` · ${e.activityName}` : ""}
          </p>
        </div>
        {e.currency !== "LAK" ? (
          <div className="text-right whitespace-nowrap">
            <p
              data-testid={`expense-amount-${e.id}`}
              className="font-bold text-sm"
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
            className="font-bold text-sm whitespace-nowrap"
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
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{trip.tripName}</h1>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {trip.destination && (
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
                <span>{getFlagEmoji(getCountryCodePreview(trip.destination))}</span>
                {trip.destination}
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!canEdit && (
            <span
              data-testid="badge-view-only"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground"
            >
              <Eye className="h-3.5 w-3.5" />
              {t.external.viewOnly}
            </span>
          )}
          {isOwner && (
            <button
              onClick={() => setShareDialogOpen(true)}
              data-testid="button-share-plan"
              className="inline-flex items-center gap-2 border border-border hover:bg-muted px-3 py-2 rounded-xl font-medium text-sm transition-all active:scale-95"
            >
              <Users className="h-4 w-4" />
              {t.external.share}
            </button>
          )}
          {isOwner && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  data-testid="button-trip-menu"
                  className="inline-flex items-center justify-center w-9 h-9 border border-border hover:bg-muted rounded-xl transition-all active:scale-95"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  data-testid="button-delete-trip"
                  className="text-destructive focus:text-destructive gap-2"
                  onSelect={() => setDeleteConfirmOpen(true)}
                >
                  <Trash2 className="h-4 w-4" />
                  {t.external.deleteTripLabel}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canEdit && (
            <>
              <button
                onClick={() => openRatesDialog(trip.exchangeRates)}
                data-testid="button-edit-exchange-rates"
                className="inline-flex items-center gap-2 border border-border hover:bg-muted px-3 py-2 rounded-xl font-medium text-sm transition-all active:scale-95"
              >
                <RefreshCw className="h-4 w-4" />
                {t.external.exchangeRatesBtn}
              </button>
              <button
                onClick={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                data-testid="button-add-external-expense"
                className="inline-flex items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-xl font-bold text-sm shadow-md transition-all active:scale-95"
              >
                <Plus className="h-4 w-4" />
                {t.external.recordExpense}
              </button>
            </>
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
        {trip.totalCash != null && trip.totalCash > 0 && (
          <div className="flex items-center justify-between pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground">
              {t.external.totalCashDisplay}
            </p>
            <p
              data-testid="text-total-cash"
              className="text-sm font-semibold whitespace-nowrap"
            >
              {fmtMoneyInline(trip.totalCash)}
            </p>
          </div>
        )}
      </div>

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
          {canEdit && (
            <button
              onClick={() => openRatesDialog(trip.exchangeRates)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
              data-testid="button-edit-exchange-rates-badge"
            >
              <Pencil className="h-3 w-3" />
              {t.external.edit}
            </button>
          )}
        </div>
      )}

      {/* Activities */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <h2 className="font-bold">{t.external.activitiesCompare}</h2>

        {hasDaySplit ? (
          <div className="space-y-4">
            {generalActivities.length > 0 && (
              <div className="space-y-1" data-testid="activity-section-general">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {t.external.generalSection}
                </p>
                <div className="space-y-2">
                  {generalActivities.map((a) => <ActivityRow key={a.id} a={a} />)}
                </div>
              </div>
            )}
            {sortedDayNumbers.map((dn) => {
              const dayDate = addDays(trip.startDate, dn - 1);
              return (
                <div key={dn} className="space-y-1" data-testid={`activity-section-day-${dn}`}>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {t.external.daySection(dn, fmtDateShort(dayDate))}
                  </p>
                  <div className="space-y-2">
                    {(dayActivitiesMap.get(dn) ?? []).map((a) => <ActivityRow key={a.id} a={a} />)}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2">
            {activities.length === 0 && (
              <p className="text-sm text-muted-foreground">{t.external.noActivities}</p>
            )}
            {activities.map((a) => <ActivityRow key={a.id} a={a} />)}
          </div>
        )}

        {/* Activities totals summary */}
        {activities.length > 0 && (() => {
          const totalPlanned = activities.reduce((s, a) => s + (a.plannedAmount ?? 0), 0);
          const totalActual = activities.reduce((s, a) => s + a.actualLak, 0);
          const hasAnyPlanned = activities.some((a) => a.plannedAmount != null);
          const totalsOver = hasAnyPlanned && totalActual > totalPlanned;
          const isForeignBase = trip.baseCurrency !== "LAK";
          const baseRate = isForeignBase
            ? (trip.exchangeRates.find((r) => r.currency === trip.baseCurrency)?.rate ?? null)
            : null;

          function fmtTotal(lakAmount: number): React.ReactNode {
            if (isForeignBase && baseRate) {
              const foreignAmt = lakAmount / baseRate;
              return (
                <span>
                  {fmtForeignAmount(trip.baseCurrency, foreignAmt)}
                  <span className="text-xs text-muted-foreground ml-1">
                    {t.external.approxKip(Math.round(lakAmount).toLocaleString("en"))}
                  </span>
                </span>
              );
            }
            return fmtLak(lakAmount);
          }

          return (
            <div
              data-testid="activities-totals-row"
              className="flex items-center justify-between border-t border-border pt-3 mt-1"
            >
              <span className="text-xs font-bold text-foreground uppercase tracking-wide">
                {t.external.activitiesTotalLabel}
              </span>
              <div className="flex items-center gap-3 text-sm">
                {hasAnyPlanned && (
                  <span className="text-muted-foreground">
                    <span className="text-xs mr-1">{t.external.activitiesTotalPlanned}</span>
                    <span data-testid="activities-total-planned" className="font-semibold">
                      {fmtTotal(totalPlanned)}
                    </span>
                  </span>
                )}
                <span className={totalsOver ? "text-destructive" : ""}>
                  <span className="text-xs mr-1 text-muted-foreground">{t.external.activitiesTotalActual}</span>
                  <span
                    data-testid="activities-total-actual"
                    className="font-bold"
                  >
                    {fmtTotal(totalActual)}
                  </span>
                </span>
              </div>
            </div>
          );
        })()}

        {/* Add activity inline */}
        {canEdit && (
          <div className="space-y-3 pt-2 border-t border-border">
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">
                {t.external.activitySuggestionsLabel}
              </p>
              <div className="flex flex-wrap gap-2">
                {t.external.activitySuggestions.map((sug) => (
                  <button
                    key={sug.key}
                    type="button"
                    onClick={() => applySuggestion(sug.key, sug.label)}
                    disabled={createActivity.isPending}
                    data-testid={`chip-activity-suggestion-detail-${sug.key}`}
                    className="inline-flex items-center rounded-full border border-border bg-muted/50 px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted hover:border-primary/40 active:scale-95 transition-all disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {sug.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Input
                ref={newActivityNameRef}
                data-testid="input-new-activity-name"
                value={newActivityName}
                onChange={(e) => setNewActivityName(e.target.value)}
                placeholder={t.external.addActivityPlaceholder}
                className="flex-1 h-9"
              />
              <div className="flex flex-col gap-0.5">
                <Input
                  data-testid="input-new-activity-amount"
                  value={newActivityAmount}
                  onChange={(e) =>
                    setNewActivityAmount(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                  placeholder={t.external.budgetPlaceholder}
                  inputMode="decimal"
                  className="w-24 h-9"
                />
                {isAmountStringInvalid(newActivityAmount) && (
                  <p className="text-xs text-destructive px-1">{t.external.amountMustBePositive}</p>
                )}
              </div>
              <button
                onClick={handleAddActivity}
                disabled={createActivity.isPending || isAmountStringInvalid(newActivityAmount)}
                data-testid="button-add-activity"
                className="h-9 px-3 rounded-lg bg-primary text-primary-foreground font-medium text-sm flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {hasDaySplit && (
              <div className="flex items-center gap-2 pl-0.5">
                <span className="text-xs text-muted-foreground shrink-0">
                  {t.external.dayPickerLabel}:
                </span>
                <select
                  value={newActivityDayNumber ?? ""}
                  onChange={(e) =>
                    setNewActivityDayNumber(e.target.value === "" ? null : Number(e.target.value))
                  }
                  data-testid="select-new-activity-day"
                  className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="">{t.external.noDayOption}</option>
                  {Array.from({ length: tripLength }, (_, i) => {
                    const dn = i + 1;
                    const dateStr = addDays(trip.startDate, i);
                    return (
                      <option key={dn} value={dn}>
                        {t.external.daySection(dn, fmtDateShort(dateStr))}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expenses */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <h2 className="font-bold">{t.external.expensesTitle(expenses.length)}</h2>
        {expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.external.noExpenses}</p>
        ) : useGroupedExpenses ? (
          <div className="space-y-4">
            {expenseGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {group.label}
                  </p>
                  <p className="text-xs font-medium text-muted-foreground">
                    {t.external.daySubtotal(fmtLak(group.total))}
                  </p>
                </div>
                <div className="space-y-3">
                  {slotSubgroups(group.expenses).map((sub) => (
                    <div key={sub.slot ?? "__none__"} className="space-y-2">
                      {sub.slot && (
                        <p
                          data-testid={`slot-header-${sub.slot}`}
                          className="text-[11px] font-medium text-muted-foreground"
                        >
                          {slotLabel(sub.slot)}
                        </p>
                      )}
                      {sub.rows.map((e) => <ExpenseRow key={e.id} e={e} />)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {expenses.map((e) => <ExpenseRow key={e.id} e={e} />)}
          </div>
        )}
      </div>

      <ExternalExpenseModal
        tripId={tripId}
        tripStartDate={trip.startDate}
        tripEndDate={trip.endDate}
        baseCurrency={trip.baseCurrency}
        exchangeRates={trip.exchangeRates}
        expense={editingExpense}
        open={expenseModalOpen}
        onOpenChange={setExpenseModalOpen}
      />

      {/* Exchange rate editor dialog */}
      <Dialog
        open={ratesDialogOpen}
        onOpenChange={(open) => {
          if (!open) setPendingRemoveCurrency(null);
          setRatesDialogOpen(open);
        }}
      >
        <DialogContent className="max-w-md" data-testid="dialog-exchange-rates">
          <DialogHeader>
            <DialogTitle>{t.external.rateEditTitle}</DialogTitle>
            <p className="text-xs text-muted-foreground pt-1">
              {t.external.rateEditHint}
            </p>
          </DialogHeader>

          {/* Inline remove-rate confirmation */}
          {pendingRemoveCurrency !== null ? (
            <div
              className="space-y-4"
              data-testid="confirm-remove-rate"
            >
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

              <div className="space-y-3 py-2">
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

              <DialogFooter>
                <button
                  onClick={() => setRatesDialogOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border text-sm font-medium hover:bg-muted transition-all"
                >
                  {t.external.cancel}
                </button>
                <button
                  onClick={handleSaveRates}
                  disabled={
                    updateTrip.isPending ||
                    draftRates.some(
                      (r) => !isRateStringValid(draftRateInputs[r.currency] ?? ""),
                    )
                  }
                  data-testid="button-save-rates"
                  className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:bg-primary/90 transition-all disabled:opacity-50"
                >
                  {updateTrip.isPending ? t.external.saving : t.external.save}
                </button>
              </DialogFooter>
            </>
          )}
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
              <div className="space-y-4">
                <div className="space-y-3 text-sm">
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-muted-foreground shrink-0">
                      {t.external.expenseTypeLabel}
                    </span>
                    <span
                      className="font-medium text-right"
                      data-testid="detail-category"
                    >
                      {viewingExpense.category}
                    </span>
                  </div>
                  {viewingExpense.timeSlot && (
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-muted-foreground shrink-0">
                        {t.external.slotLabel}
                      </span>
                      <span
                        className="font-medium text-right"
                        data-testid="detail-slot"
                      >
                        {slotLabel(viewingExpense.timeSlot)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-muted-foreground shrink-0">
                      {t.external.detailDate}
                    </span>
                    <span
                      className="font-medium text-right"
                      data-testid="detail-date"
                    >
                      {fmtDate(viewingExpense.expenseDate)}
                    </span>
                  </div>
                  {viewingExpense.activityName && (
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-muted-foreground shrink-0">
                        {t.external.activityFieldLabel}
                      </span>
                      <span
                        className="font-medium text-right"
                        data-testid="detail-activity"
                      >
                        {viewingExpense.activityName}
                      </span>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-muted-foreground shrink-0">
                      {t.external.detailAmount}
                    </span>
                    <span
                      className="font-bold text-right"
                      data-testid="detail-amount"
                    >
                      {viewingExpense.currency !== "LAK"
                        ? `${fmtForeignAmount(viewingExpense.currency, viewingExpense.amountPaid)} · ${t.external.approxKip(Math.round(viewingExpense.amountLak).toLocaleString("en"))}`
                        : fmtMoneyInline(viewingExpense.amountLak)}
                    </span>
                  </div>
                  {viewingExpense.remark && (
                    <div className="flex items-start justify-between gap-4">
                      <span className="text-muted-foreground shrink-0">
                        {t.external.remarkLabel}
                      </span>
                      <span
                        className="font-medium text-right"
                        data-testid="detail-remark"
                      >
                        {viewingExpense.remark}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t.external.attachedFile}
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
