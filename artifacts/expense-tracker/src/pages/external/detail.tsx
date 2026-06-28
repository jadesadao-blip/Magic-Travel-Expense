import { useState } from "react";
import { useLocation, useRoute } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetExternalTrip,
  useCreateExternalActivity,
  useUpdateExternalActivity,
  useDeleteExternalActivity,
  useDeleteExternalExpense,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  type ExternalExpense,
} from "@workspace/api-client-react";
import ExternalExpenseModal from "@/components/ExternalExpenseModal";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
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

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExternalExpense | null>(
    null,
  );

  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityAmount, setNewActivityAmount] = useState("");
  const [editingActivityId, setEditingActivityId] = useState<number | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");

  async function refresh() {
    await qc.invalidateQueries({ queryKey: getGetExternalTripQueryKey(tripId) });
    await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
  }

  async function handleAddActivity() {
    if (!newActivityName.trim()) return;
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
    if (!globalThis.confirm("ລຶບກິดจะกຳນີ້? ລາຍຈ່າຍທີ່ກ່ຽວຂ້ອງຈະຍັງຄົງຢູ່.")) return;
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

      {/* Activities */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <h2 className="font-bold">ກິดจะกຳ (ແຜນ ທຽບ ໃຊ້ຈິງ)</h2>

        <div className="space-y-2">
          {activities.length === 0 && (
            <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີກິดจะกຳ</p>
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
                    <Input
                      value={editAmount}
                      onChange={(e) =>
                        setEditAmount(e.target.value.replace(/[^0-9.]/g, ""))
                      }
                      placeholder="ງົບ"
                      inputMode="decimal"
                      className="w-24 h-9"
                    />
                    <button
                      onClick={() => saveEditActivity(a.id)}
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-primary hover:bg-primary/10"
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
              </div>
            );
          })}
        </div>

        {/* Add activity inline */}
        <div className="flex gap-2 pt-2 border-t border-border">
          <Input
            data-testid="input-new-activity-name"
            value={newActivityName}
            onChange={(e) => setNewActivityName(e.target.value)}
            placeholder="ເພີ່ມກິดจะกຳ"
            className="flex-1 h-9"
          />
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
          <button
            onClick={handleAddActivity}
            disabled={createActivity.isPending}
            data-testid="button-add-activity"
            className="h-9 px-3 rounded-lg bg-primary text-primary-foreground font-medium text-sm flex items-center gap-1 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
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
    </div>
  );
}
