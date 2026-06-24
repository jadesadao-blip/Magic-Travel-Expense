import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { getListTripsQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey, useTransitionTripStatus } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import { MapPin, Calendar, Plane, AlertTriangle, Trash2, Search, ChevronLeft, ChevronRight, Building2, X, FileX, Globe, Users2, CheckSquare, Square, MoreVertical, Pencil, CheckCircle, XCircle, Banknote, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTrips } from "@/hooks/useTrips";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DESTINATION_LIST } from "@/constants/destinations";
import { useToast } from "@/hooks/use-toast";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(val)
    .replace("LAK", "₭");

type TripStatus = "all" | "DRAFT" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "CLEARED" | "REJECTED";

const STATUS_PARAM: Record<TripStatus, string | undefined> = {
  all: "DRAFT,ACTIVE,SUBMITTED,APPROVED,REJECTED,CLEARED",
  DRAFT: "DRAFT",
  ACTIVE: "ACTIVE",
  SUBMITTED: "SUBMITTED",
  APPROVED: "APPROVED",
  CLEARED: "CLEARED",
  REJECTED: "REJECTED",
};

const FILTER_TABS: { label: string; value: TripStatus }[] = [
  { label: "ທັງໝົດ", value: "all" },
  { label: "ກຳລັງເດີນທາງ", value: "ACTIVE" },
  { label: "ລໍຖ້າອະນຸມັດ", value: "SUBMITTED" },
  { label: "ລໍຖ້າສະສາງ", value: "APPROVED" },
  { label: "ສະສາງສຳເລັດ", value: "CLEARED" },
  { label: "ຕ້ອງແກ້ໄຂ", value: "REJECTED" },
];

const PAGE_SIZE_OPTIONS = [10, 20, 50];

function RoleBadge({ role }: { role?: string | null }) {
  if (!role || role === "OWNER") return null;
  if (role === "EDITOR") return (
    <Badge className="text-[9px] px-1.5 py-0 font-semibold border bg-blue-500/10 text-blue-600 border-blue-500/30 dark:text-blue-400">ດັດແກ້</Badge>
  );
  return (
    <Badge className="text-[9px] px-1.5 py-0 font-semibold border bg-muted text-muted-foreground border-border/40">ເບິ່ງໄດ້</Badge>
  );
}

function StatusBadge({ status }: { status: string }) {
  const CONFIGS: Record<string, { label: string; cls: string }> = {
    DRAFT:     { label: "ຮ່າງ",           cls: "bg-muted/70 text-muted-foreground border-muted-foreground/30" },
    ACTIVE:    { label: "ກຳລັງເດີນທາງ",   cls: "bg-blue-500/10 text-blue-600 border-blue-500/40" },
    SUBMITTED: { label: "ລໍຖ້າອະນຸມັດ",   cls: "bg-orange-500/10 text-orange-600 border-orange-500/40" },
    APPROVED:  { label: "ລໍຖ້າສະສາງ",    cls: "bg-yellow-400/10 text-yellow-600 border-yellow-400/50" },
    CLEARED:   { label: "ສະສາງສຳເລັດ",   cls: "bg-emerald-500/10 text-emerald-600 border-emerald-500/40" },
    REJECTED:  { label: "ຕ້ອງແກ້ໄຂ",     cls: "bg-destructive/10 text-destructive border-destructive/40" },
  };
  const cfg = CONFIGS[status];
  if (cfg) {
    return <Badge className={`text-[10px] px-2 py-0.5 font-medium border ${cfg.cls}`}>{cfg.label}</Badge>;
  }
  return <Badge variant="secondary" className="text-[10px]">{status}</Badge>;
}

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "ຮ່າງ",
  ACTIVE: "ກຳລັງເດີນທາງ",
  SUBMITTED: "ລໍຖ້າອະນຸມັດ",
  APPROVED: "ລໍຖ້າສະສາງ",
  CLEARED: "ສະສາງສຳເລັດ",
  REJECTED: "ຕ້ອງແກ້ໄຂ",
};

export default function TripsList() {
  const { data: user } = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey() } });
  const [, setLocation] = useLocation();
  const [tab, setTab] = useState<TripStatus>("all");
  const [overBudgetOnly, setOverBudgetOnly] = useState(
    () => new URLSearchParams(window.location.search).get("overBudget") === "1"
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [destFilter, setDestFilter] = useState("all");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const queryClient = useQueryClient();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toast } = useToast();

  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const canSeeAll = user?.role !== "EMPLOYEE";
  const isManager = user?.role === "PRESIDENT" || user?.role === "ADMIN" || isSuperAdmin;
  const isFinance = user?.role === "FINANCE" || user?.role === "ADMIN" || isSuperAdmin;

  const transitionMutation = useTransitionTripStatus();
  const isPending = transitionMutation.isPending;

  const [actionTripId, setActionTripId] = useState<number | null>(null);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectionNoteInput, setRejectionNoteInput] = useState("");
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearPaymentMethod, setClearPaymentMethod] = useState<"CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION" | "">("");
  const [clearBankReference, setClearBankReference] = useState("");
  const [clearPaymentNote, setClearPaymentNote] = useState("");
  const [clearError, setClearError] = useState<string | null>(null);

  function transition(
    tripId: number,
    status: string,
    reason?: string,
    extra?: {
      paymentMethod?: "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION";
      bankReference?: string;
      paymentNote?: string;
    },
  ) {
    transitionMutation.mutate(
      { tripId, data: { status: status as never, reason, ...extra } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
          toast({ title: "ສະຖານະອັບເດດແລ້ວ", description: STATUS_LABELS[status] ?? status });
        },
        onError: () => {
          toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດປ່ຽນສະຖານະໄດ້" });
        },
      },
    );
  }

  function openRejectDialog(tripId: number) {
    setActionTripId(tripId);
    setRejectionNoteInput("");
    setRejectDialogOpen(true);
  }

  function confirmReject() {
    if (!actionTripId) return;
    setRejectDialogOpen(false);
    transition(actionTripId, "REJECTED", rejectionNoteInput.trim() || undefined);
    setActionTripId(null);
  }

  function openClearDialog(tripId: number) {
    setActionTripId(tripId);
    setClearPaymentMethod("");
    setClearBankReference("");
    setClearPaymentNote("");
    setClearError(null);
    setClearDialogOpen(true);
  }

  function confirmClear() {
    if (!actionTripId) return;
    const method = clearPaymentMethod;
    const ref = clearBankReference.trim();
    const note = clearPaymentNote.trim();
    if (!method) {
      setClearError("ກະລຸນາເລືອກວິທີການຈ່າຍເງິນ");
      return;
    }
    if (method === "BANK_TRANSFER" && !ref) {
      setClearError("ກະລຸນາໃສ່ເລກອ້າງອີງທະນາຄານ");
      return;
    }
    if (method === "SALARY_DEDUCTION" && !note) {
      setClearError("ກະລຸນາໃສ່ໝາຍເຫດການຫັກເງິນເດືອນ");
      return;
    }
    setClearError(null);
    setClearDialogOpen(false);
    transition(actionTripId, "CLEARED", undefined, {
      paymentMethod: method,
      bankReference: ref || undefined,
      paymentNote: note || undefined,
    });
    setActionTripId(null);
  }

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchInput]);

  function handleTabChange(newTab: TripStatus) {
    setTab(newTab);
    setPage(1);
    setSelectedIds(new Set());
  }

  function handleOverBudgetToggle() {
    const next = !overBudgetOnly;
    setOverBudgetOnly(next);
    setPage(1);
    setSelectedIds(new Set());
    const params = new URLSearchParams(window.location.search);
    if (next) {
      params.set("overBudget", "1");
    } else {
      params.delete("overBudget");
    }
    const qs = params.toString();
    setLocation(`/trips${qs ? `?${qs}` : ""}`, { replace: true });
  }

  function handleDepartmentChange(val: string) {
    setDepartment(val);
    setPage(1);
    setSelectedIds(new Set());
  }

  function toggleSelect(e: React.MouseEvent, tripId: number) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tripId)) next.delete(tripId);
      else next.add(tripId);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === trips.length && trips.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(trips.map((t) => t.id)));
    }
  }

  async function handleBulkDelete() {
    setIsBulkDeleting(true);
    try {
      const res = await fetch("/api/admin/trips/bulk", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripIds: Array.from(selectedIds) }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(`ລຶບບໍ່ສຳເລັດ: ${(body as { error?: string }).error ?? res.status}`);
        return;
      }
      setSelectedIds(new Set());
      setShowBulkConfirm(false);
      await queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
    } catch {
      alert("ລຶບບໍ່ສຳເລັດ — ກວດການເຊື່ອມຕໍ່ network.");
    } finally {
      setIsBulkDeleting(false);
    }
  }

  // The search box and destination dropdown are independent filters that
  // compose with AND: `q` (free-text search across name/destination/code) and
  // `destination` (exact destination match) are sent as separate params so the
  // server narrows by both at once. They no longer share a single slot.
  const effectiveSearch = debouncedSearch || undefined;
  const effectiveDest = destFilter !== "all" ? destFilter : undefined;

  const { data, isLoading, isError, error, isFetching, dataUpdatedAt, refetch } = useTrips({
    page,
    limit,
    status: overBudgetOnly ? undefined : STATUS_PARAM[tab],
    q: overBudgetOnly ? undefined : effectiveSearch,
    department: (canSeeAll && department && !overBudgetOnly) ? department : undefined,
    destination: overBudgetOnly ? undefined : effectiveDest,
    hasOverBudget: overBudgetOnly || undefined,
  });

  const trips = data?.data ?? [];
  const pagination = data?.pagination;

  const refreshIndicator = useLastRefreshed(isFetching, dataUpdatedAt ?? 0);

  async function handleDelete() {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    setDeletingId(id);
    setDeleteTarget(null);
    try {
      const res = await fetch(`/api/trips/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(`ລຶບບໍ່ສຳເລັດ: ${(body as { error?: string }).error ?? res.status}`);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
    } catch {
      alert("ລຶບບໍ່ສຳເລັດ — ກວດການເຊື່ອມຕໍ່ network.");
    } finally {
      setDeletingId(null);
    }
  }

  if (isLoading && !data) {
    return (
      <div className="space-y-4 pb-24">
        <div className="flex justify-between items-center">
          <Skeleton className="h-8 w-36" />
        </div>
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-full" />
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-40 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (isError) {
    const isNetworkError = error instanceof TypeError;
    const isServerError =
      !isNetworkError &&
      error != null &&
      typeof error === "object" &&
      "status" in error &&
      typeof (error as { status: unknown }).status === "number" &&
      (error as { status: number }).status >= 500;
    const errorHint = isNetworkError
      ? "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່."
      : isServerError
        ? "ເຊີບເວີມີບັນຫາ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້."
        : "ເກີດຄວາມຜິດພາດໃນການດຶງຂໍ້ມູນການເດີນທາງ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ.";
    return (
      <div
        role="alert"
        data-testid="trips-error"
        className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-destructive/40 rounded-xl bg-destructive/5"
      >
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <FileX className="w-8 h-8 text-destructive" />
        </div>
        <h3 className="text-base font-bold mb-1.5 text-destructive">ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ</h3>
        <p className="text-sm text-muted-foreground max-w-xs" data-testid="trips-error-hint">
          {errorHint}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="trips-retry-button"
        >
          {isFetching ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin mr-1.5" />
              ກຳລັງໂຫຼດ…
            </>
          ) : (
            "ລອງໃໝ່"
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-24">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">ການເດີນທາງ</h1>
            <RefreshIndicator {...refreshIndicator} />
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            {pagination ? `${pagination.total} ລາຍການທັງໝົດ` : "—"}
          </p>
        </div>
        {isSuperAdmin && trips.length > 0 && (
          <button
            type="button"
            onClick={toggleSelectAll}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1.5 rounded-lg hover:bg-muted"
          >
            {selectedIds.size === trips.length && trips.length > 0
              ? <CheckSquare className="w-4 h-4 text-primary" />
              : <Square className="w-4 h-4" />
            }
            ເລືອກທັງໝົດ
          </button>
        )}
      </div>

      {/* Search + Department filter */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            data-testid="input-trip-search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="ຄົ້ນຫາຊື່ ຫຼື ປາຍທາງ…"
            className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-card border border-border text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
          />
          {searchInput && (
            <button
              data-testid="btn-search-clear"
              onClick={() => setSearchInput("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="relative">
          <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none z-10" />
          <select
            data-testid="select-dest-filter"
            value={destFilter}
            onChange={(e) => { setDestFilter(e.target.value); setPage(1); }}
            className="pl-9 pr-3 py-2.5 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors appearance-none w-full sm:w-36"
          >
            <option value="all">ທຸກປາຍທາງ</option>
            {DESTINATION_LIST.map((d) => (
              <option key={d.code} value={d.label}>{d.code} · {d.label.split(" (")[1]?.replace(")", "") ?? d.label}</option>
            ))}
          </select>
        </div>
        {canSeeAll && (
          <div className="relative">
            <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              data-testid="input-dept-filter"
              value={department}
              onChange={(e) => handleDepartmentChange(e.target.value)}
              placeholder="ພະແນກ…"
              className="w-full sm:w-32 pl-9 pr-3 py-2.5 rounded-xl bg-card border border-border text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
            />
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
        {FILTER_TABS.map((t) => (
          <button
            key={t.value}
            data-testid={`filter-chip-${t.value.toLowerCase()}`}
            onClick={() => handleTabChange(t.value)}
            className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-full text-sm font-semibold transition-all ${
              !overBudgetOnly && tab === t.value
                ? "bg-primary text-black"
                : "bg-card border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
            {!overBudgetOnly && tab === t.value && pagination && (
              <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full bg-black/15 text-black">
                {pagination.total}
              </span>
            )}
          </button>
        ))}
        <button
          data-testid="filter-chip-over_budget"
          onClick={handleOverBudgetToggle}
          className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-full text-sm font-semibold transition-all ${
            overBudgetOnly
              ? "bg-destructive text-white"
              : "bg-card border border-destructive/40 text-destructive hover:bg-destructive/10"
          }`}
        >
          <AlertTriangle className="w-3 h-3 shrink-0" />
          ເກີນງົບ
          {overBudgetOnly && pagination && (
            <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full bg-white/20 text-white">
              {pagination.total}
            </span>
          )}
        </button>
      </div>

      {/* Bulk actions bar */}
      {isSuperAdmin && selectedIds.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-destructive/10 border border-destructive/30 animate-in fade-in slide-in-from-top-2 duration-200">
          <span className="text-sm font-semibold text-destructive flex-1">
            {selectedIds.size} ລາຍການຖືກເລືອກ
          </span>
          <button
            type="button"
            onClick={() => setShowBulkConfirm(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-destructive text-white text-xs font-semibold hover:bg-destructive/90 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            ລຶບທີ່ເລືອກ
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            ຍົກເລີກ
          </button>
        </div>
      )}

      {/* Trip list */}
      {trips.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
            <Plane className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-base font-bold mb-1.5">ຍັງບໍ່ມີລາຍການ</h3>
          <p className="text-sm text-muted-foreground max-w-xs">
            ຍັງບໍ່ມີລາຍການໃນໝວດໝູ່ນີ້.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {trips.map((trip) => {
            const spent = trip.totalSpent ?? 0;
            const budget = trip.totalBudget ?? 0;
            const pct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
            const budgetPct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
            const over = spent > budget;
            const isDeleting = deletingId === trip.id;

            const isSelected = selectedIds.has(trip.id);

            const showApproveReject = isManager && trip.status === "SUBMITTED";
            const showClear = isFinance && trip.status === "APPROVED";
            const showActionStrip = showApproveReject || showClear;

            return (
              <div key={trip.id} data-testid={`trip-card-${trip.id}`} className="relative">
                <div className={`group rounded-xl bg-card border overflow-hidden transition-all ${
                  isSelected ? "border-destructive ring-1 ring-destructive/40" : "border-border hover:border-primary/40"
                }`}>
                <Link href={`/trips/${trip.id}`} className="block cursor-pointer active:scale-[0.99]">
                    <div
                      className={`h-1 w-full ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : "bg-primary"}`}
                      style={{ opacity: 0.7 }}
                    />

                    <div className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className={`min-w-0 flex-1 ${isSuperAdmin ? "pr-8 pl-7" : ""}`}>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-sm text-foreground truncate leading-tight line-clamp-1">{trip.tripName}</h3>
                            {trip.projectCode && (
                              <span className="font-mono text-[10px] font-bold tracking-wide bg-foreground text-background px-1.5 py-0.5 rounded shrink-0">
                                {trip.projectCode}
                              </span>
                            )}
                          </div>
                          {trip.destination ? (
                            <div className="flex items-center gap-1.5 mt-1 text-muted-foreground">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="text-xs truncate">{trip.destination}</span>
                              {(trip as { myRole?: string | null }).myRole && (trip as { myRole?: string | null }).myRole !== "OWNER" && (
                                <Users2 className="w-2.5 h-2.5 text-muted-foreground/60 shrink-0" />
                              )}
                            </div>
                          ) : user?.role !== "EMPLOYEE" && trip.ownerName ? (
                            <div className="flex items-center gap-1 mt-0.5 text-muted-foreground">
                              {(trip as { myRole?: string | null }).myRole && (trip as { myRole?: string | null }).myRole !== "OWNER" && (
                                <Users2 className="w-2.5 h-2.5 shrink-0" />
                              )}
                              <p className="text-xs">ໂດຍ: {trip.ownerName}</p>
                            </div>
                          ) : null}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <StatusBadge status={trip.status} />
                          <RoleBadge role={(trip as { myRole?: string | null }).myRole} />
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs truncate">
                          {format(parseLocalDate(trip.startDate), "dd MMM")} → {format(parseLocalDate(trip.endDate), "dd MMM yyyy")}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">ໃຊ້ຈ່າຍ</span>
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">ງົບ</span>
                        </div>
                        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${over ? "bg-destructive" : "bg-primary"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-num font-bold tabular-nums ${over ? "text-destructive" : "text-foreground"}`}>
                            {formatMoney(spent)}
                          </span>
                          <span className="text-xs font-num text-muted-foreground tabular-nums">
                            {formatMoney(budget)}
                          </span>
                        </div>

                        {budget > 0 && (
                          <div className={`flex items-center gap-1.5 text-[11px] font-num font-semibold tabular-nums ${over ? "text-destructive" : "text-muted-foreground"}`}>
                            <span>
                              {over
                                ? `${formatMoney(spent - budget)} ເກີນງົບ`
                                : `${formatMoney(budget - spent)} ຍັງໃຊ້ໄດ້`}
                            </span>
                            <span className="text-[10px] font-bold opacity-60">·</span>
                            <span className="text-[10px] font-bold tabular-nums">
                              {budgetPct}% {over ? "ເກີນ" : "ຂອງງົບ"}
                            </span>
                          </div>
                        )}

                        {/* Show topCategory pill only when it is NOT over budget (informational) */}
                        {trip.topCategory && !trip.topCategory.over && (
                          <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg w-fit max-w-full ${
                            trip.topCategory.pct >= 80
                              ? "bg-warning/10 text-warning"
                              : "bg-primary/10 text-primary"
                          }`}>
                            <span className="text-[10px] font-semibold truncate">{trip.topCategory.categoryName}</span>
                            <span className="text-[10px] font-num font-bold tabular-nums shrink-0">{trip.topCategory.pct}%</span>
                          </div>
                        )}

                        {/* Over-budget badge — include category name when available */}
                        {trip.hasOverBudget && (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-destructive/10 text-destructive w-fit max-w-full">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span className="text-[10px] font-semibold truncate">
                              {trip.topCategory?.over
                                ? `ເກີນງົບ · ${trip.topCategory.categoryName}`
                                : "ເກີນງົບໝວດໝູ່"}
                            </span>
                          </div>
                        )}

                        {/* No-bill badge */}
                        {(trip.noBillCount ?? 0) > 0 && (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-muted text-muted-foreground w-fit">
                            <FileX className="w-3 h-3 shrink-0" />
                            <span className="text-[10px] font-semibold">ບໍ່ມີໃບບິນ {trip.noBillCount} ລາຍການ</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </Link>

                  {/* Inline status action strip */}
                  {showActionStrip && (
                    <div
                      className="border-t border-border/30 px-4 py-3 flex gap-2"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    >
                      {showApproveReject && (
                        <>
                          <Button
                            size="sm"
                            className="flex-1 flex items-center justify-center gap-1.5 bg-success text-success-foreground hover:bg-success/90 text-xs h-8"
                            disabled={isPending}
                            onClick={() => transition(trip.id, "APPROVED")}
                          >
                            {isPending && actionTripId === trip.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3" />}
                            ອະນຸມັດ
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 flex items-center justify-center gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10 text-xs h-8"
                            disabled={isPending}
                            onClick={() => openRejectDialog(trip.id)}
                          >
                            <XCircle className="w-3 h-3" />
                            ຕີກັບ
                          </Button>
                        </>
                      )}
                      {showClear && (
                        <Button
                          size="sm"
                          className="flex-1 flex items-center justify-center gap-1.5 text-xs h-8"
                          disabled={isPending}
                          onClick={() => openClearDialog(trip.id)}
                        >
                          {isPending && actionTripId === trip.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Banknote className="w-3 h-3" />}
                          ສະສາງ
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {isSuperAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => toggleSelect(e, trip.id)}
                      title="ເລືອກ / ຍົກເລີກ"
                      className={`absolute top-3 left-3 z-10 flex items-center justify-center w-6 h-6 transition-all ${
                        isSelected ? "text-destructive" : "text-muted-foreground/60 hover:text-foreground"
                      }`}
                    >
                      {isSelected
                        ? <CheckSquare className="w-4.5 h-4.5" />
                        : <Square className="w-4.5 h-4.5" />
                      }
                    </button>
                    <div
                      className="absolute top-2.5 right-2.5 z-10"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            disabled={isDeleting}
                            className="flex items-center justify-center w-7 h-7 rounded-full bg-black/40 hover:bg-black/60 text-white shadow-md transition-all disabled:opacity-50"
                          >
                            {isDeleting
                              ? <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                              : <MoreVertical className="w-3.5 h-3.5" />
                            }
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-[160px]">
                          <DropdownMenuItem asChild>
                            <Link href={`/trips/${trip.id}`} className="flex items-center gap-2">
                              <Pencil className="w-3.5 h-3.5" />
                              ແກ້ໄຂ
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="gap-2 text-destructive focus:text-destructive focus:bg-destructive/10"
                            onClick={() => setDeleteTarget({ id: trip.id, name: trip.tripName })}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            ລົບແຜນເດີນທາງ
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={!pagination.hasPrev}
              className="flex items-center justify-center w-8 h-8 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs text-muted-foreground tabular-nums px-2">
              {pagination.page} / {pagination.totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={!pagination.hasNext}
              className="flex items-center justify-center w-8 h-8 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <Select
            value={String(limit)}
            onValueChange={(v) => { setLimit(Number(v)); setPage(1); }}
          >
            <SelectTrigger className="w-24 h-8 text-xs rounded-lg border-border bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZE_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)} className="text-xs">
                  {n} ລາຍການ
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Page size selector even when single page */}
      {pagination && pagination.totalPages <= 1 && pagination.total > 0 && (
        <div className="flex justify-end pt-1">
          <Select
            value={String(limit)}
            onValueChange={(v) => { setLimit(Number(v)); setPage(1); }}
          >
            <SelectTrigger className="w-24 h-8 text-xs rounded-lg border-border bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZE_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)} className="text-xs">
                  {n} ລາຍການ
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {/* Single Delete Confirm Dialog (Super Admin) */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ລຶບແຜນການເດີນທາງ?</AlertDialogTitle>
            <AlertDialogDescription>
              ທ່ານຕ້ອງການລົບ{" "}
              <span className="font-semibold text-foreground">'{deleteTarget?.name}'</span>{" "}
              ແທ້ບໍ່? ຂໍ້ມູນທັງໝົດຈະຖືກລົບຖາວອນ
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ຍົກເລີກ</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={!!deletingId}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              ລົບຖາວອນ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Confirm Dialog */}
      <AlertDialog open={showBulkConfirm} onOpenChange={setShowBulkConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ລຶບ {selectedIds.size} ລາຍການ?</AlertDialogTitle>
            <AlertDialogDescription>
              ທ່ານຕ້ອງການລຶບ {selectedIds.size} ລາຍການ ແມ່ນ ຫຼື ບໍ່?
              ການລຶບນີ້ ບໍ່ສາມາດກູ້ຄືນໄດ້ ລວມທັງຄ່າໃຊ້ຈ່າຍ ແລະ ໃບບິນທັງໝົດ.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkDeleting}>ຍົກເລີກ</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={isBulkDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBulkDeleting
                ? <span className="flex items-center gap-2"><span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />ກຳລັງລຶບ…</span>
                : "ລຶບທັງໝົດ"
              }
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reject Dialog */}
      <Dialog open={rejectDialogOpen} onOpenChange={(open) => { if (!open) { setRejectDialogOpen(false); setActionTripId(null); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>ຕີກັບ / ຍົກເລີກການອະນຸມັດ</DialogTitle>
            <DialogDescription>
              ກະລຸນາໃສ່ <span className="font-semibold text-foreground">ເຫດຜົນໃນການຕີກັບ</span> ເພື່ອໃຫ້ຜູ້ຍື່ນຮູ້ວ່າຕ້ອງແກ້ໄຂຫຍັງ
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="ເຊັ່ນ: ໃບບິນບໍ່ຄົບ, ຈຳນວນບໍ່ຖືກຕ້ອງ…"
            className="min-h-[100px]"
            value={rejectionNoteInput}
            onChange={(e) => setRejectionNoteInput(e.target.value)}
          />
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => { setRejectDialogOpen(false); setActionTripId(null); }}
            >
              ຍົກເລີກ
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              onClick={confirmReject}
              disabled={isPending || rejectionNoteInput.trim() === ""}
            >
              <XCircle className="w-4 h-4 mr-1.5" />
              ຢືນຢັນຕີກັບ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear / Settlement Dialog */}
      <Dialog open={clearDialogOpen} onOpenChange={(open) => { if (!open) { setClearDialogOpen(false); setActionTripId(null); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>ສະສາງການເດີນທາງ</DialogTitle>
            <DialogDescription>
              ກະລຸນາເລືອກ <span className="font-semibold text-foreground">ວິທີການຈ່າຍເງິນ</span> ເພື່ອສະສາງ (ຈຳເປັນ)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">ວິທີການຈ່າຍເງິນ</label>
              <Select
                value={clearPaymentMethod}
                onValueChange={(v) => { setClearPaymentMethod(v as "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION"); setClearError(null); }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="ເລືອກວິທີການຈ່າຍເງິນ" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">ເງິນສົດ</SelectItem>
                  <SelectItem value="BANK_TRANSFER">ໂອນທະນາຄານ</SelectItem>
                  <SelectItem value="SALARY_DEDUCTION">ຫັກຈາກເງິນເດືອນ</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {clearPaymentMethod === "BANK_TRANSFER" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">ເລກອ້າງອີງທະນາຄານ</label>
                <Input
                  placeholder="ເຊັ່ນ: TXN123456"
                  value={clearBankReference}
                  onChange={(e) => { setClearBankReference(e.target.value); setClearError(null); }}
                />
              </div>
            )}

            {clearPaymentMethod === "SALARY_DEDUCTION" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">ໝາຍເຫດການຫັກເງິນເດືອນ</label>
                <Textarea
                  placeholder="ເຊັ່ນ: ຫັກເດືອນ 06/2026"
                  className="min-h-[80px]"
                  value={clearPaymentNote}
                  onChange={(e) => { setClearPaymentNote(e.target.value); setClearError(null); }}
                />
              </div>
            )}

            {clearPaymentMethod === "CASH" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">ເລກອ້າງອີງ ຫຼື ໝາຍເຫດ (ຖ້າມີ)</label>
                <Input
                  placeholder="ເລກອ້າງອີງ ຫຼື ໝາຍເຫດ"
                  value={clearBankReference}
                  onChange={(e) => { setClearBankReference(e.target.value); setClearError(null); }}
                />
              </div>
            )}

            {clearError && (
              <p className="text-xs font-semibold text-destructive">{clearError}</p>
            )}
          </div>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => { setClearDialogOpen(false); setActionTripId(null); }}
            >
              ຍົກເລີກ
            </Button>
            <Button
              className="flex-1"
              onClick={confirmClear}
              disabled={isPending}
            >
              <Banknote className="w-4 h-4 mr-1.5" />
              ຢືນຢັນສະສາງ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
