import { useState } from "react";
import { useLocation, useRoute } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetExternalTrip,
  useCreateExternalActivity,
  useUpdateExternalActivity,
  useDeleteExternalActivity,
  useDeleteExternalExpense,
  useUpdateExternalTrip,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  type ExternalExpense,
  type ExternalExchangeRate,
} from "@workspace/api-client-react";
import ExternalExpenseModal from "@/components/ExternalExpenseModal";
import ExternalShareDialog from "@/components/ExternalShareDialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
} from "lucide-react";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en")}`;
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

export default function ExternalTripDetail() {
  const [, params] = useRoute("/external/trips/:id");
  const [, setLocation] = useLocation();
  const tripId = params?.id ? Number(params.id) : 0;
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data, isLoading, isError } = useGetExternalTrip(tripId);

  const createActivity = useCreateExternalActivity();
  const updateActivity = useUpdateExternalActivity();
  const deleteActivity = useDeleteExternalActivity();
  const deleteExpense = useDeleteExternalExpense();
  const updateTrip = useUpdateExternalTrip();

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExternalExpense | null>(
    null,
  );
  const [shareDialogOpen, setShareDialogOpen] = useState(false);

  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityAmount, setNewActivityAmount] = useState("");
  const [editingActivityId, setEditingActivityId] = useState<number | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");

  // Exchange rate editor state
  const [ratesDialogOpen, setRatesDialogOpen] = useState(false);
  const [draftRates, setDraftRates] = useState<ExternalExchangeRate[]>([]);
  const [draftRateInputs, setDraftRateInputs] = useState<Record<string, string>>({});
  const [newCurrency, setNewCurrency] = useState("");
  const [newRate, setNewRate] = useState("");
  const [expenseCurrencyCounts, setExpenseCurrencyCounts] = useState<Record<string, number>>({});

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
      toast({ variant: "destructive", title: "ອັດຕາຕ້ອງຫຼາຍກວ່າ 0" });
      return;
    }
    if (draftRates.some((r) => r.currency === currency)) {
      toast({ variant: "destructive", title: "ສະກຸນເງິນນີ້ມີຢູ່ແລ້ວ" });
      return;
    }
    const rate = Number(newRate.replace(/,/g, ""));
    setDraftRates((prev) => [...prev, { currency, rate }]);
    setDraftRateInputs((prev) => ({ ...prev, [currency]: newRate }));
    setNewCurrency("");
    setNewRate("");
  }

  function handleRemoveDraftRate(currency: string) {
    setDraftRates((prev) => prev.filter((r) => r.currency !== currency));
    setDraftRateInputs((prev) => {
      const next = { ...prev };
      delete next[currency];
      return next;
    });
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
        toast({ variant: "destructive", title: `ອັດຕາຂອງ ${r.currency} ບໍ່ຖືກຕ້ອງ` });
        return;
      }
    }
    try {
      await updateTrip.mutateAsync({ tripId, data: { exchangeRates: draftRates } });
      setRatesDialogOpen(false);
      await refresh();
      toast({ title: "ບັນທຶກອັດຕາສຳເລັດ" });
    } catch {
      toast({ variant: "destructive", title: "ບັນທຶກອັດຕາບໍ່ສຳເລັດ" });
    }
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
        },
      });
      setNewActivityName("");
      setNewActivityAmount("");
      await refresh();
    } catch {
      toast({ variant: "destructive", title: "ເພີ່ມບໍ່ສຳເລັດ" });
    }
  }

  function startEditActivity(id: number, name: string, amount: number | null) {
    setEditingActivityId(id);
    setEditName(name);
    setEditAmount(amount != null ? String(amount) : "");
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
        },
      });
      setEditingActivityId(null);
      await refresh();
    } catch {
      toast({ variant: "destructive", title: "ແກ້ໄຂບໍ່ສຳເລັດ" });
    }
  }

  async function handleDeleteActivity(id: number) {
    if (!globalThis.confirm("ລຶບກິດจะกຳນີ້? ລາຍຈ່າຍທີ່ກ່ຽວຂ້ອງຈະຍັງຄົງຢູ່.")) return;
    try {
      await deleteActivity.mutateAsync({ activityId: id });
      await refresh();
    } catch {
      toast({ variant: "destructive", title: "ລຶບບໍ່ສຳເລັດ" });
    }
  }

  async function handleDeleteExpense(id: number) {
    if (!globalThis.confirm("ລຶບລາຍຈ່າຍນີ້?")) return;
    try {
      await deleteExpense.mutateAsync({ expenseId: id });
      await refresh();
    } catch {
      toast({ variant: "destructive", title: "ລຶບບໍ່ສຳເລັດ" });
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
          onClick={() => setLocation("/external")}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          ກັບຄືນ
        </button>
        <p className="text-center text-muted-foreground py-20">
          ບໍ່ພົບການເດີນທາງ
        </p>
      </div>
    );
  }

  const { trip, activities, expenses, summary } = data;
  const remaining = summary.plannedTotal - summary.actualTotal;
  // VIEW collaborators get a read-only view; OWNER/EDIT can mutate. Only the
  // owner manages sharing.
  const canEdit = trip.permission !== "VIEW";
  const isOwner = trip.isOwner;

  return (
    <div className="space-y-6">
      <button
        onClick={() => setLocation("/external")}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        ກັບຄືນ
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{trip.tripName}</h1>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {trip.destination && (
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />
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
              ເບິ່ງເທົ່ານັ້ນ
            </span>
          )}
          {isOwner && (
            <button
              onClick={() => setShareDialogOpen(true)}
              data-testid="button-share-plan"
              className="inline-flex items-center gap-2 border border-border hover:bg-muted px-3 py-2 rounded-xl font-medium text-sm transition-all active:scale-95"
            >
              <Users className="h-4 w-4" />
              ແບ່ງປັນ
            </button>
          )}
          {canEdit && (
            <>
              <button
                onClick={() => openRatesDialog(trip.exchangeRates)}
                data-testid="button-edit-exchange-rates"
                className="inline-flex items-center gap-2 border border-border hover:bg-muted px-3 py-2 rounded-xl font-medium text-sm transition-all active:scale-95"
              >
                <RefreshCw className="h-4 w-4" />
                ອັດຕາແລກປ່ຽນ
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
                ບັນທຶກລາຍຈ່າຍ
              </button>
            </>
          )}
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] text-muted-foreground">ແຜນ</p>
          <p data-testid="text-planned-total" className="text-lg font-bold">
            {fmtLak(summary.plannedTotal)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] text-muted-foreground">ໃຊ້ຈິງ</p>
          <p data-testid="text-actual-total" className="text-lg font-bold">
            {fmtLak(summary.actualTotal)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] text-muted-foreground">ຍັງເຫຼືອ</p>
          <p
            data-testid="text-remaining-total"
            className={`text-lg font-bold ${
              remaining < 0 ? "text-destructive" : ""
            }`}
          >
            {fmtLak(remaining)}
          </p>
        </div>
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
              ແກ້ໄຂ
            </button>
          )}
        </div>
      )}

      {/* Activities */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <h2 className="font-bold">ກິດจะกຳ (ແຜນ ທຽບ ໃຊ້ຈິງ)</h2>

        <div className="space-y-2">
          {activities.length === 0 && (
            <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີກິດจะกຳ</p>
          )}
          {activities.map((a) => {
            const isEditing = editingActivityId === a.id;
            return (
              <div
                key={a.id}
                data-testid={`row-activity-${a.id}`}
                className="flex items-center gap-2 border-b border-border pb-2 last:border-0 last:pb-0"
              >
                {isEditing ? (
                  <>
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
                        placeholder="ງົບ"
                        inputMode="decimal"
                        className="w-24 h-9"
                      />
                      {isAmountStringInvalid(editAmount) && (
                        <p className="text-xs text-destructive px-1">ຈຳນວນຕ້ອງຫຼາຍກວ່າ 0</p>
                      )}
                    </div>
                    <button
                      onClick={() => saveEditActivity(a.id)}
                      disabled={isAmountStringInvalid(editAmount)}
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
                  </>
                ) : (
                  <>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{a.name}</p>
                      <p className="text-xs text-muted-foreground">
                        ແຜນ:{" "}
                        {a.plannedAmount != null
                          ? fmtLak(a.plannedAmount)
                          : "—"}{" "}
                        · ໃຊ້ຈິງ: {fmtLak(a.actualLak)}
                      </p>
                    </div>
                    {canEdit && (
                      <>
                        <button
                          onClick={() =>
                            startEditActivity(a.id, a.name, a.plannedAmount)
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
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Add activity inline */}
        {canEdit && (
        <div className="flex gap-2 pt-2 border-t border-border">
          <Input
            data-testid="input-new-activity-name"
            value={newActivityName}
            onChange={(e) => setNewActivityName(e.target.value)}
            placeholder="ເພີ່ມກິດจะกຳ"
            className="flex-1 h-9"
          />
          <div className="flex flex-col gap-0.5">
            <Input
              data-testid="input-new-activity-amount"
              value={newActivityAmount}
              onChange={(e) =>
                setNewActivityAmount(e.target.value.replace(/[^0-9.]/g, ""))
              }
              placeholder="ງົບ"
              inputMode="decimal"
              className="w-24 h-9"
            />
            {isAmountStringInvalid(newActivityAmount) && (
              <p className="text-xs text-destructive px-1">ຈຳນວນຕ້ອງຫຼາຍກວ່າ 0</p>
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
        )}
      </div>

      {/* Expenses */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <h2 className="font-bold">ລາຍຈ່າຍ ({expenses.length})</h2>
        {expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີລາຍຈ່າຍ</p>
        ) : (
          <div className="space-y-2">
            {expenses.map((e) => (
              <div
                key={e.id}
                data-testid={`row-expense-${e.id}`}
                className="flex items-center gap-3 border-b border-border pb-2 last:border-0 last:pb-0"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium truncate">{e.category}</p>
                    {e.attachments.length > 0 &&
                      (e.attachments[0].fileType
                        .toLowerCase()
                        .includes("pdf") ? (
                        <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {fmtDate(e.expenseDate)}
                    {e.activityName ? ` · ${e.activityName}` : ""}
                    {e.currency !== "LAK"
                      ? ` · ${e.amountPaid.toLocaleString("en")} ${e.currency}`
                      : ""}
                  </p>
                </div>
                <p className="font-bold text-sm whitespace-nowrap">
                  {fmtLak(e.amountLak)}
                </p>
                {canEdit && (
                  <>
                    <button
                      onClick={() => {
                        setEditingExpense(e);
                        setExpenseModalOpen(true);
                      }}
                      data-testid={`button-edit-expense-${e.id}`}
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteExpense(e.id)}
                      data-testid={`button-delete-expense-${e.id}`}
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ExternalExpenseModal
        tripId={tripId}
        exchangeRates={trip.exchangeRates}
        activities={activities}
        expense={editingExpense}
        open={expenseModalOpen}
        onOpenChange={setExpenseModalOpen}
      />

      {/* Exchange rate editor dialog */}
      <Dialog open={ratesDialogOpen} onOpenChange={setRatesDialogOpen}>
        <DialogContent className="max-w-md" data-testid="dialog-exchange-rates">
          <DialogHeader>
            <DialogTitle>ແກ້ໄຂອັດຕາແລກປ່ຽນ</DialogTitle>
            <p className="text-xs text-muted-foreground pt-1">
              ອັດຕາໃໝ່ໃຊ້ກັບລາຍຈ່າຍທີ່ບັນທຶກຫຼັງຈາກນີ້ເທົ່ານັ້ນ
            </p>
          </DialogHeader>

          {Object.keys(expenseCurrencyCounts).length > 0 && (
            <div
              className="rounded-lg border border-border bg-muted px-3 py-2.5 space-y-1"
              data-testid="callout-affected-expenses"
            >
              <p className="text-xs font-medium">
                ລາຍຈ່າຍທີ່ໃຊ້ອັດຕາເກົ່າ (ຈຳນວນເງິນຍັງຄົງເດີມ):
              </p>
              {Object.entries(expenseCurrencyCounts).map(([currency, count]) => (
                <p
                  key={currency}
                  className="text-xs text-muted-foreground"
                  data-testid={`callout-row-${currency}`}
                >
                  · {count} ລາຍຈ່າຍ {currency}
                </p>
              ))}
            </div>
          )}

          <div className="space-y-3 py-2">
            {draftRates.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-2">
                ຍັງບໍ່ມີອັດຕາ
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
                      placeholder="ອັດຕາ"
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
                      ອັດຕາຕ້ອງຫຼາຍກວ່າ 0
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
                placeholder="ອັດຕາ"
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
              ຍົກເລີກ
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
              {updateTrip.isPending ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກ"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {isOwner && (
        <ExternalShareDialog
          tripId={tripId}
          open={shareDialogOpen}
          onOpenChange={setShareDialogOpen}
        />
      )}
    </div>
  );
}
