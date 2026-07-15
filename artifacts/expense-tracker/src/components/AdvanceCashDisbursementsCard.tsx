import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import { Plus, Trash2, Banknote, Loader2, TrendingDown, TrendingUp } from "lucide-react";
import { formatNumberInput, parseNumberInput } from "@/lib/format";
import { Button } from "@/components/ui/button";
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
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { customFetch } from "@workspace/api-client-react";

const CURRENCIES = ["LAK", "USD", "THB", "VND", "CNY", "EUR", "SGD", "JPY", "KRW", "MYR", "GBP"];

function getCurrencySymbol(c: string): string {
  const m: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return m[c] ?? c;
}

function fmtAmt(val: number, currency: string): string {
  const decimals = ["LAK", "VND", "KRW", "JPY"].includes(currency) ? 0 : 2;
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: decimals,
    minimumFractionDigits: 0,
  }).format(val);
}

function fmtUsd(val: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

function formatMoneyCompact(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000_000_000) return `${sign}${(abs / 1_000_000_000_000).toFixed(1)}T₭`;
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B₭`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M₭`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}K₭`;
  return `${sign}${abs.toFixed(0)}₭`;
}

function todayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function DateSelectFields({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  const now = new Date();
  const currentYear = now.getFullYear();
  const years = Array.from({ length: 8 }, (_, i) => currentYear - 3 + i);

  const parts = value.split("-");
  const [year, setYear] = useState(() => parts[0] ?? String(currentYear));
  const [month, setMonth] = useState(() => parts[1] ? String(parseInt(parts[1])) : String(now.getMonth() + 1));
  const [day, setDay] = useState(() => parts[2] ? String(parseInt(parts[2])) : String(now.getDate()));

  function update(y: string, m: string, d: string) {
    onChange(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
  }

  return (
    <div className="flex gap-2">
      <select
        value={day}
        onChange={(e) => { setDay(e.target.value); update(year, month, e.target.value); }}
        className="flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
          <option key={d} value={String(d)}>{d}</option>
        ))}
      </select>
      <select
        value={month}
        onChange={(e) => { setMonth(e.target.value); update(year, e.target.value, day); }}
        className="flex-[2] rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {t.cardAdvanceDisb.months.map((name, i) => (
          <option key={i + 1} value={String(i + 1)}>{name}</option>
        ))}
      </select>
      <select
        value={year}
        onChange={(e) => { setYear(e.target.value); update(e.target.value, month, day); }}
        className="flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
      </select>
    </div>
  );
}

interface AdvanceCashRecord {
  id: number;
  tripId: number;
  amount: number;
  currency: string;
  exchangeRate: number;
  amountLak: number;
  givenById: number | null;
  givenByName: string | null;
  givenAt: string;
  note: string | null;
  createdAt: string;
}

interface AdvanceCashResponse {
  records: AdvanceCashRecord[];
  totalAdvanceLak: number;
}

interface UserListItem {
  id: number;
  fullName: string;
  employeeCode?: string | null;
}

interface AddDisbursementFormProps {
  tripId: number;
  users: UserListItem[];
  currentUserId: number;
  onSave: () => void;
  onCancel: () => void;
}

function AddDisbursementForm({ tripId, users, currentUserId, onSave, onCancel }: AddDisbursementFormProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [givenById, setGivenById] = useState<string>(String(currentUserId));
  const [givenAt, setGivenAt] = useState(todayStr());
  const [note, setNote] = useState("");

  const amountLak = (parseFloat(amount) || 0) * (parseFloat(exchangeRate) || 1);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/trips/${tripId}/advance-cash`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parseFloat(amount),
          currency,
          exchangeRate: parseFloat(exchangeRate) || 1,
          givenById: parseInt(givenById) || currentUserId,
          givenAt,
          note: note.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["advance-cash-records", tripId] });
      toast({ title: t.cardAdvanceDisb.addSuccess });
      onSave();
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.cardAdvanceDisb.addFailed, description: err.message });
    },
  });

  function handleSave() {
    if (!amount || parseFloat(amount) <= 0) {
      toast({ variant: "destructive", title: t.cardAdvanceDisb.enterAmount });
      return;
    }
    if (currency !== "LAK" && (parseFloat(exchangeRate) || 0) <= 0) {
      toast({ variant: "destructive", title: t.cardAdvanceDisb.enterRate });
      return;
    }
    mutation.mutate();
  }

  return (
    <>
      <div className="space-y-4 py-1">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">{t.cardAdvanceDisb.amountLabel}</label>
            <input
              type="text"
              inputMode="decimal"
              value={formatNumberInput(amount)}
              onChange={(e) => {
                const raw = parseNumberInput(e.target.value);
                if (/^\d*\.?\d*$/.test(raw)) setAmount(raw);
              }}
              placeholder="0"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-num tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">{t.cardAdvanceDisb.currencyLabel}</label>
            <select
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                if (e.target.value === "LAK") setExchangeRate("1");
              }}
              className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        {currency !== "LAK" && (
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
              {t.cardAdvanceDisb.exchangeRateLabel(currency)}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={formatNumberInput(exchangeRate)}
              onChange={(e) => {
                const raw = parseNumberInput(e.target.value);
                if (/^\d*\.?\d*$/.test(raw)) setExchangeRate(raw);
              }}
              placeholder={t.cardAdvanceDisb.exchangeRatePlaceholder}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-num tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
            />
            {amountLak > 0 && (
              <p className="mt-1 text-[11px] text-amber-400 font-semibold">
                ≈ {formatMoneyCompact(amountLak)} LAK
              </p>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-muted-foreground mb-1.5">{t.cardAdvanceDisb.dateLabel}</label>
          <DateSelectFields value={givenAt} onChange={setGivenAt} />
        </div>

        {users.length > 0 && (
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">{t.cardAdvanceDisb.giverLabel}</label>
            <select
              value={givenById}
              onChange={(e) => setGivenById(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            >
              {users.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.fullName}{u.employeeCode ? ` (${u.employeeCode})` : ""}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-muted-foreground mb-1.5">{t.cardAdvanceDisb.noteLabel}</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.cardAdvanceDisb.notePlaceholder}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      </div>

      <DialogFooter className="gap-2 pt-2">
        <Button variant="ghost" onClick={onCancel} disabled={mutation.isPending}>
          {t.common.cancel}
        </Button>
        <Button onClick={handleSave} disabled={mutation.isPending}>
          {mutation.isPending && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}
          {t.common.save}
        </Button>
      </DialogFooter>
    </>
  );
}

interface DisbursementRowProps {
  record: AdvanceCashRecord;
  tripId: number;
  isFinance: boolean;
  onDeleted: () => void;
}

function DisbursementRow({ record, tripId, isFinance, onDeleted }: DisbursementRowProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/trips/${tripId}/advance-cash/${record.id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["advance-cash-records", tripId] });
      toast({ title: t.cardAdvanceDisb.deleteSuccess });
      onDeleted();
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.cardAdvanceDisb.deleteFailed, description: err.message });
    },
  });

  const sym = getCurrencySymbol(record.currency);
  const givenAtDate = record.givenAt ? parseLocalDate(record.givenAt) : null;

  return (
    <>
      <div className="flex items-center gap-3 py-2.5 px-3 hover:bg-muted/10 rounded-lg group">
        <div className="w-14 shrink-0">
          <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {givenAtDate ? format(givenAtDate, "dd/MM") : "—"}
          </span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-num font-bold tabular-nums text-sm text-amber-400">
              {sym !== record.currency ? sym : ""}{fmtAmt(record.amount, record.currency)}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground/60">{record.currency}</span>
            {record.currency !== "LAK" && record.amountLak > 0 && (
              <span className="text-[10px] text-muted-foreground/50 font-mono">
                ≈ {formatMoneyCompact(record.amountLak)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {record.givenByName && (
              <span className="text-[10px] text-muted-foreground/70 font-semibold">
                {record.givenByName}
              </span>
            )}
            {record.note && (
              <span className="text-[10px] text-muted-foreground/50 truncate max-w-[160px]">
                · {record.note}
              </span>
            )}
            {record.currency !== "LAK" && record.exchangeRate !== 1 && (
              <span className="text-[10px] text-muted-foreground/40 font-mono">
                · ₭{fmtAmt(record.exchangeRate, "LAK")}/{record.currency}
              </span>
            )}
          </div>
        </div>

        {isFinance && (
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            disabled={deleteMutation.isPending}
            className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity w-7 h-7 rounded-lg flex items-center justify-center hover:bg-destructive/10 text-muted-foreground hover:text-destructive disabled:opacity-50"
            title={t.cardAdvanceDisb.deleteRowTitle}
          >
            {deleteMutation.isPending
              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
              : <Trash2 className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.cardAdvanceDisb.deleteConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {sym !== record.currency ? sym : ""}{fmtAmt(record.amount, record.currency)} {record.currency}
              {record.givenByName ? t.cardAdvanceDisb.deleteFrom(record.givenByName) : ""}
              {" "}{t.cardAdvanceDisb.deletePermanent}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { setDeleteOpen(false); deleteMutation.mutate(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface AdvanceCashDisbursementsCardProps {
  tripId: number;
  isFinance: boolean;
  totalSpentLak: number;
  currentUserId: number;
  tripStatus: string;
  plannedAdvanceUsd?: number;
  usdRate?: number;
}

export default function AdvanceCashDisbursementsCard({
  tripId,
  isFinance,
  totalSpentLak,
  currentUserId,
  tripStatus,
  plannedAdvanceUsd = 0,
  usdRate = 0,
}: AdvanceCashDisbursementsCardProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);

  const { data, isLoading } = useQuery<AdvanceCashResponse>({
    queryKey: ["advance-cash-records", tripId],
    queryFn: async () => {
      const res = await fetch(`/api/trips/${tripId}/advance-cash`);
      if (!res.ok) throw new Error(`advance-cash: ${res.status}`);
      return res.json() as Promise<AdvanceCashResponse>;
    },
    enabled: !!tripId,
  });

  const { data: users = [] } = useQuery<UserListItem[]>({
    queryKey: ["/api/users/list"],
    enabled: isFinance,
    queryFn: async () => {
      try {
        return await customFetch<UserListItem[]>("/api/users/list");
      } catch {
        return [];
      }
    },
  });

  const records = data?.records ?? [];
  const totalAdvanceLak = data?.totalAdvanceLak ?? 0;
  const remaining = totalAdvanceLak - totalSpentLak;

  const canAdd = isFinance && (tripStatus === "ACTIVE" || tripStatus === "APPROVED");

  // Planned (budget) vs actual (disbursed) advance, compared in USD. The actual
  // figure sums ALL disbursements converted to USD — USD records directly, other
  // currencies via their stored LAK value and the trip's USD rate — so a mixed-
  // currency disbursement set still rolls up to a correct USD total. Hidden when
  // no USD plan.
  const usdRateEff =
    usdRate > 0
      ? usdRate
      : records.find((r) => r.currency === "USD" && r.exchangeRate > 0)?.exchangeRate ?? 0;
  const actualAdvanceUsd = records.reduce((sum, r) => {
    if (r.currency === "USD") return sum + r.amount;
    if (usdRateEff > 0 && r.amountLak > 0) return sum + r.amountLak / usdRateEff;
    return sum;
  }, 0);
  const showPlanCompare = plannedAdvanceUsd > 0;
  const advanceDiff = actualAdvanceUsd - plannedAdvanceUsd;
  const advanceMatches = Math.abs(advanceDiff) < 0.01;

  function handleSaved() {
    setAddOpen(false);
    queryClient.invalidateQueries({ queryKey: ["advance-cash-records", tripId] });
  }

  if (isLoading) {
    return (
      <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 animate-pulse h-24" />
    );
  }

  return (
    <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-amber-500/15 flex items-center justify-center shrink-0">
            <Banknote className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <h3 className="text-sm font-bold text-amber-500">{t.cardAdvanceDisb.title}</h3>
        </div>
        {canAdd && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs font-semibold gap-1 border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
            onClick={() => setAddOpen(true)}
          >
            <Plus className="w-3 h-3" />
            {t.common.add}
          </Button>
        )}
      </div>

      {/* Planned vs actual (USD) */}
      {showPlanCompare && (
        <div
          data-testid="advance-plan-compare"
          className="rounded-lg border border-amber-500/20 bg-background/40 px-3 py-2 space-y-1"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground font-semibold">{t.cardAdvanceDisb.planLabel}</span>
            <span
              data-testid="advance-planned-usd"
              className="text-[12px] font-num font-bold tabular-nums text-foreground"
            >
              ${fmtUsd(plannedAdvanceUsd)} USD
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-muted-foreground font-semibold">{t.cardAdvanceDisb.actualLabel}</span>
            <div className="flex items-center gap-2">
              <span
                data-testid="advance-actual-usd"
                className="text-[12px] font-num font-bold tabular-nums text-foreground"
              >
                ${fmtUsd(actualAdvanceUsd)} USD
              </span>
              <span
                data-testid="advance-plan-status"
                className={`text-[11px] font-semibold ${
                  advanceMatches
                    ? "text-emerald-500"
                    : advanceDiff < 0
                      ? "text-amber-500"
                      : "text-red-500"
                }`}
              >
                {advanceMatches
                  ? t.cardAdvanceDisb.planMatches
                  : advanceDiff < 0
                    ? t.cardAdvanceDisb.planUnder(fmtUsd(Math.abs(advanceDiff)))
                    : t.cardAdvanceDisb.planOver(fmtUsd(advanceDiff))}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Balance summary */}
      <div className={`rounded-lg border px-3 py-2.5 flex items-center justify-between gap-2 ${
        remaining >= 0
          ? "border-emerald-500/30 bg-emerald-500/8"
          : "border-destructive/30 bg-destructive/8"
      }`}>
        <div className="flex items-center gap-2">
          {remaining >= 0
            ? <TrendingDown className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            : <TrendingUp className="w-3.5 h-3.5 text-destructive shrink-0" />}
          <div>
            <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">{t.cardAdvanceDisb.balanceLabel}</p>
            <p className={`text-sm font-num font-extrabold tabular-nums ${remaining >= 0 ? "text-emerald-500" : "text-destructive"}`}>
              {remaining >= 0 ? "" : "-"}{formatMoneyCompact(Math.abs(remaining))}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-muted-foreground font-semibold">{t.cardAdvanceDisb.transferredSpent}</p>
          <p className="text-[11px] font-mono tabular-nums text-muted-foreground">
            {formatMoneyCompact(totalAdvanceLak)} / {formatMoneyCompact(totalSpentLak)}
          </p>
        </div>
      </div>

      {/* Records list */}
      {records.length === 0 ? (
        <div className="text-center py-4">
          <p className="text-xs text-muted-foreground/60">{t.cardAdvanceDisb.noRecords}</p>
        </div>
      ) : (
        <div className="rounded-lg border border-amber-500/20 bg-background/40 overflow-hidden divide-y divide-amber-500/10">
          {records.map((record) => (
            <DisbursementRow
              key={record.id}
              record={record}
              tripId={tripId}
              isFinance={isFinance}
              onDeleted={() => {
                queryClient.invalidateQueries({ queryKey: ["advance-cash-records", tripId] });
              }}
            />
          ))}
          {records.length > 1 && (
            <div className="flex justify-between items-center px-3 py-2 bg-amber-500/5">
              <span className="text-[10px] font-semibold text-amber-500/70 uppercase tracking-wide">
                {t.cardAdvanceDisb.total}
              </span>
              <span className="font-num font-bold text-amber-400 tabular-nums text-sm">
                {formatMoneyCompact(totalAdvanceLak)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Add dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.cardAdvanceDisb.addTitle}</DialogTitle>
          </DialogHeader>
          <AddDisbursementForm
            tripId={tripId}
            users={users}
            currentUserId={currentUserId}
            onSave={handleSaved}
            onCancel={() => setAddOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
