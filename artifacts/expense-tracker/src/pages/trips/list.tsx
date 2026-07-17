import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "wouter";
import { getListTripsQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey, useTransitionTripStatus, useListExternalTrips, customFetch, ApiError } from "@workspace/api-client-react";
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
import { DESTINATION_LIST, localizeDestination, getFlagImageUrl } from "@/constants/destinations";
import { DEPARTMENTS } from "@workspace/external";
import TripPeopleRow from "@/components/TripPeopleRow";
import { useI18n } from "@/i18n";
import { useToast } from "@/hooks/use-toast";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";

/** Sent as ?destination= for the single "ພາຍໃນ (Domestic)" filter option. */
const DOMESTIC_DESTINATION_FILTER = "__domestic__";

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

const FILTER_TAB_VALUES: TripStatus[] = [
  "all",
  "ACTIVE",
  "SUBMITTED",
  "APPROVED",
  "CLEARED",
  "REJECTED",
];

const STATUS_BADGE_CLS: Record<string, string> = {
  DRAFT:     "bg-muted/70 text-muted-foreground border-muted-foreground/30",
  ACTIVE:    "bg-blue-500/10 text-blue-600 border-blue-500/40",
  SUBMITTED: "bg-orange-500/10 text-orange-600 border-orange-500/40",
  APPROVED:  "bg-yellow-400/10 text-yellow-600 border-yellow-400/50",
  CLEARED:   "bg-emerald-500/10 text-emerald-600 border-emerald-500/40",
  REJECTED:  "bg-destructive/10 text-destructive border-destructive/40",
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];

function RoleBadge({ role }: { role?: string | null }) {
  const { t } = useI18n();
  if (!role || role === "OWNER") return null;
  if (role === "EDITOR") return (
    <Badge className="text-[9px] px-1.5 py-0 font-semibold border bg-blue-500/10 text-blue-600 border-blue-500/30 dark:text-blue-400">{t.tripsList.roleEditor}</Badge>
  );
  return (
    <Badge className="text-[9px] px-1.5 py-0 font-semibold border bg-muted text-muted-foreground border-border/40">{t.tripsList.roleViewer}</Badge>
  );
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const cls = STATUS_BADGE_CLS[status];
  const label = t.status.badge[status];
  if (cls && label) {
    return <Badge className={`text-[10px] px-2 py-0.5 font-medium border ${cls}`}>{label}</Badge>;
  }
  return <Badge variant="secondary" className="text-[10px]">{status}</Badge>;
}

// External (ບຸກຄົນພາຍນອກ) plans an employee has been invited onto. Employees
// cannot own external plans, so everything returned here was shared with them.
function SharedExternalPlans() {
  const { data: extTrips } = useListExternalTrips();
  const shared = (extTrips ?? []).filter((t) => !t.isOwner);
  if (shared.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="section-shared-external-plans">
      <div className="flex items-center gap-2">
        <Users2 className="w-4 h-4 text-primary" />
        <h2 className="text-sm font-bold tracking-tight">
          ແຜນທີ່ແບ່ງປັນກັບຂ້ອຍ
        </h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {shared.map((trip) => (
          <Link
            key={trip.id}
            href={`/external/trips/${trip.id}`}
            data-testid={`card-shared-external-${trip.id}`}
            className="block rounded-xl border border-border bg-card p-3.5 hover:border-primary/40 hover:bg-muted/40 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-sm truncate">{trip.tripName}</p>
              <Badge className="text-[9px] px-1.5 py-0 font-semibold border bg-muted text-muted-foreground border-border/40 shrink-0">
                {trip.permission === "EDIT" ? "ແກ້ໄຂ" : "ເບິ່ງ"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {format(parseLocalDate(trip.startDate), "dd/MM/yyyy")} –{" "}
              {format(parseLocalDate(trip.endDate), "dd/MM/yyyy")}
              {" · "}
              {trip.expenseCount} ລາຍຈ່າຍ
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function TripsList() {
  const { t, lang } = useI18n();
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
          toast({ title: t.tripsList.statusUpdated, description: t.status.badge[status] ?? status });
        },
        onError: () => {
          toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripsList.statusChangeFailed });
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
      setClearError(t.tripsList.selectPaymentMethodError);
      return;
    }
    if (method === "BANK_TRANSFER" && !ref) {
      setClearError(t.tripsList.bankRefError);
      return;
    }
    if (method === "SALARY_DEDUCTION" && !note) {
      setClearError(t.tripsList.salaryDeductNoteError);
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
      await customFetch("/api/admin/trips/bulk", {
        method: "DELETE",
        body: JSON.stringify({ tripIds: Array.from(selectedIds) }),
      });
      setSelectedIds(new Set());
      setShowBulkConfirm(false);
      await queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
    } catch (err) {
      if (err instanceof ApiError) {
        alert(t.tripsList.deleteFailedWith((err.data as { error?: string } | null)?.error ?? err.status));
      } else {
        alert(t.tripsList.deleteFailedNetwork);
      }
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
      await customFetch(`/api/trips/${id}`, { method: "DELETE" });
      await queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
    } catch (err) {
      if (err instanceof ApiError) {
        alert(t.tripsList.deleteFailedWith((err.data as { error?: string } | null)?.error ?? err.status));
      } else {
        alert(t.tripsList.deleteFailedNetwork);
      }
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
      ? t.common.offlineHint
      : isServerError
        ? t.common.serverErrorHint
        : t.tripsList.fetchTripsError;
    return (
      <div
        role="alert"
        data-testid="trips-error"
        className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-destructive/40 rounded-xl bg-destructive/5"
      >
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <FileX className="w-8 h-8 text-destructive" />
        </div>
        <h3 className="text-base font-bold mb-1.5 text-destructive">{t.common.loadFailed}</h3>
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
              {t.common.loading}…
            </>
          ) : (
            t.common.retry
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
            <h1 className="text-2xl font-bold tracking-tight">{t.tripsList.title}</h1>
            <RefreshIndicator {...refreshIndicator} />
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            {pagination ? t.tripsList.totalItems(pagination.total) : "—"}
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
            {t.tripsList.selectAll}
          </button>
        )}
      </div>

      {/* External plans shared with this employee */}
      <SharedExternalPlans />

      {/* Search + Department filter */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            data-testid="input-trip-search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t.tripsList.searchPlaceholder}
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
        <Select
          value={destFilter}
          onValueChange={(v) => { setDestFilter(v); setPage(1); }}
        >
          <SelectTrigger
            data-testid="select-dest-filter"
            className="w-full sm:w-44 pl-3 py-2.5 h-auto rounded-xl bg-card border-border text-sm"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Globe className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="truncate">
                {destFilter === "all"
                  ? t.tripsList.allDestinations
                  : destFilter === DOMESTIC_DESTINATION_FILTER
                    ? t.tripsList.domesticDestination
                    : localizeDestination(destFilter, lang)}
              </span>
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" data-testid="dest-option-all">{t.tripsList.allDestinations}</SelectItem>
            <SelectItem value={DOMESTIC_DESTINATION_FILTER} data-testid="dest-option-domestic">
              <span className="flex items-center gap-2">
                <img src={getFlagImageUrl("LA")} alt="" className="w-5 h-auto rounded-[2px] shrink-0" />
                {t.tripsList.domesticDestination}
              </span>
            </SelectItem>
            {DESTINATION_LIST.map((d) => (
              <SelectItem key={d.code} value={d.label} data-testid={`dest-option-${d.code}`}>
                <span className="flex items-center gap-2">
                  <img src={getFlagImageUrl(d.code)} alt="" className="w-5 h-auto rounded-[2px] shrink-0" />
                  {localizeDestination(d.label, lang)}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canSeeAll && (
          <Select
            value={department || "all"}
            onValueChange={(v) => handleDepartmentChange(v === "all" ? "" : v)}
          >
            <SelectTrigger
              data-testid="select-dept-filter"
              className="w-full sm:w-44 pl-3 py-2.5 h-auto rounded-xl bg-card border-border text-sm"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="truncate">{department || t.tripsList.allDepartments}</span>
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" data-testid="dept-option-all">{t.tripsList.allDepartments}</SelectItem>
              {DEPARTMENTS.map((d) => (
                <SelectItem key={d.value} value={d.value} data-testid={`dept-option-${d.value}`}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
        {FILTER_TAB_VALUES.map((value) => (
          <button
            key={value}
            data-testid={`filter-chip-${value.toLowerCase()}`}
            onClick={() => handleTabChange(value)}
            className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-full text-sm font-semibold transition-all ${
              !overBudgetOnly && tab === value
                ? "bg-primary text-black"
                : "bg-card border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {value === "all" ? t.common.all : t.status.badge[value]}
            {!overBudgetOnly && tab === value && pagination && (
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
          {t.tripsList.overBudget}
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
            {t.tripsList.itemsSelected(selectedIds.size)}
          </span>
          <button
            type="button"
            onClick={() => setShowBulkConfirm(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-destructive text-white text-xs font-semibold hover:bg-destructive/90 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t.tripsList.deleteSelected}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            {t.common.cancel}
          </button>
        </div>
      )}

      {/* Trip list */}
      {trips.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
            <Plane className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-base font-bold mb-1.5">{t.tripsList.emptyTitle}</h3>
          <p className="text-sm text-muted-foreground max-w-xs">
            {t.tripsList.emptyDesc}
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
                              <span className="text-xs truncate">{localizeDestination(trip.destination, lang)}</span>
                              {(trip as { myRole?: string | null }).myRole && (trip as { myRole?: string | null }).myRole !== "OWNER" && (
                                <Users2 className="w-2.5 h-2.5 text-muted-foreground/60 shrink-0" />
                              )}
                            </div>
                          ) : user?.role !== "EMPLOYEE" && trip.ownerName ? (
                            <div className="flex items-center gap-1 mt-0.5 text-muted-foreground">
                              {(trip as { myRole?: string | null }).myRole && (trip as { myRole?: string | null }).myRole !== "OWNER" && (
                                <Users2 className="w-2.5 h-2.5 shrink-0" />
                              )}
                              <p className="text-xs">{t.tripsList.by(trip.ownerName)}</p>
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

                      <TripPeopleRow trip={trip} />

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">{t.tripsList.spent}</span>
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">{t.tripsList.budget}</span>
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
                                ? t.tripsList.overBy(formatMoney(spent - budget))
                                : t.tripsList.remaining(formatMoney(budget - spent))}
                            </span>
                            <span className="text-[10px] font-bold opacity-60">·</span>
                            <span className="text-[10px] font-bold tabular-nums">
                              {budgetPct}% {over ? t.tripsList.overSuffix : t.tripsList.ofBudget}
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
                                ? t.tripsList.overBudgetCategory(trip.topCategory.categoryName)
                                : t.tripsList.overBudgetCategoryGeneric}
                            </span>
                          </div>
                        )}

                        {/* No-bill badge */}
                        {(trip.noBillCount ?? 0) > 0 && (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-muted text-muted-foreground w-fit">
                            <FileX className="w-3 h-3 shrink-0" />
                            <span className="text-[10px] font-semibold">{t.tripsList.noBill(trip.noBillCount ?? 0)}</span>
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
                            {t.tripsList.approve}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 flex items-center justify-center gap-1.5 border-destructive/50 text-destructive hover:bg-destructive/10 text-xs h-8"
                            disabled={isPending}
                            onClick={() => openRejectDialog(trip.id)}
                          >
                            <XCircle className="w-3 h-3" />
                            {t.tripsList.reject}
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
                          {t.tripsList.clear}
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
                      title={t.tripsList.selectToggle}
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
                              {t.common.edit}
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="gap-2 text-destructive focus:text-destructive focus:bg-destructive/10"
                            onClick={() => setDeleteTarget({ id: trip.id, name: trip.tripName })}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {t.tripsList.deleteTrip}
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
                  {t.tripsList.items(n)}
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
                  {t.tripsList.items(n)}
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
            <AlertDialogTitle>{t.tripsList.deleteTripTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.tripsList.deleteConfirmPrefix}{" "}
              <span className="font-semibold text-foreground">'{deleteTarget?.name}'</span>{" "}
              {t.tripsList.deleteConfirmSuffix}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={!!deletingId}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              {t.tripsList.deletePermanent}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Confirm Dialog */}
      <AlertDialog open={showBulkConfirm} onOpenChange={setShowBulkConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.tripsList.bulkDeleteTitle(selectedIds.size)}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.tripsList.bulkDeleteDesc(selectedIds.size)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkDeleting}>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkDelete}
              disabled={isBulkDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBulkDeleting
                ? <span className="flex items-center gap-2"><span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />{t.tripsList.deleting}…</span>
                : t.tripsList.deleteAll
              }
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reject Dialog */}
      <Dialog open={rejectDialogOpen} onOpenChange={(open) => { if (!open) { setRejectDialogOpen(false); setActionTripId(null); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.tripsList.rejectDialogTitle}</DialogTitle>
            <DialogDescription>
              {t.tripsList.rejectDialogDescPrefix} <span className="font-semibold text-foreground">{t.tripsList.rejectReasonLabel}</span> {t.tripsList.rejectDialogDescSuffix}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder={t.tripsList.rejectPlaceholder}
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
              {t.common.cancel}
            </Button>
            <Button
              variant="destructive"
              className="flex-1"
              onClick={confirmReject}
              disabled={isPending || rejectionNoteInput.trim() === ""}
            >
              <XCircle className="w-4 h-4 mr-1.5" />
              {t.tripsList.confirmReject}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clear / Settlement Dialog */}
      <Dialog open={clearDialogOpen} onOpenChange={(open) => { if (!open) { setClearDialogOpen(false); setActionTripId(null); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.tripsList.clearDialogTitle}</DialogTitle>
            <DialogDescription>
              {t.tripsList.clearDialogDescPrefix} <span className="font-semibold text-foreground">{t.tripsList.paymentMethodLabel}</span> {t.tripsList.clearDialogDescSuffix}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">{t.tripsList.paymentMethodLabel}</label>
              <Select
                value={clearPaymentMethod}
                onValueChange={(v) => { setClearPaymentMethod(v as "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION"); setClearError(null); }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t.tripsList.selectPaymentMethod} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">{t.status.payment.CASH}</SelectItem>
                  <SelectItem value="BANK_TRANSFER">{t.status.payment.BANK_TRANSFER}</SelectItem>
                  <SelectItem value="SALARY_DEDUCTION">{t.status.payment.SALARY_DEDUCTION}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {clearPaymentMethod === "BANK_TRANSFER" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">{t.tripsList.bankRefLabel}</label>
                <Input
                  placeholder={t.tripsList.bankRefPlaceholder}
                  value={clearBankReference}
                  onChange={(e) => { setClearBankReference(e.target.value); setClearError(null); }}
                />
              </div>
            )}

            {clearPaymentMethod === "SALARY_DEDUCTION" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">{t.tripsList.salaryDeductNoteLabel}</label>
                <Textarea
                  placeholder={t.tripsList.salaryDeductPlaceholder}
                  className="min-h-[80px]"
                  value={clearPaymentNote}
                  onChange={(e) => { setClearPaymentNote(e.target.value); setClearError(null); }}
                />
              </div>
            )}

            {clearPaymentMethod === "CASH" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">{t.tripsList.cashRefLabel}</label>
                <Input
                  placeholder={t.tripsList.cashRefPlaceholder}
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
              {t.common.cancel}
            </Button>
            <Button
              className="flex-1"
              onClick={confirmClear}
              disabled={isPending}
            >
              <Banknote className="w-4 h-4 mr-1.5" />
              {t.tripsList.confirmClear}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
