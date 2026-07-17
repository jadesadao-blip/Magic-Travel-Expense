import React, { useMemo, useState, useEffect } from "react";
import { useRefetchIndicator, useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";
import { useRoute, useLocation, Link } from "wouter";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import {
  useGetTrip, getGetTripQueryKey,
  useGetTripTimeline, getGetTripTimelineQueryKey,
  useGetCurrentUser, getGetCurrentUserQueryKey,
  useTransitionTripStatus,
  useDeleteTrip,
  getListTripsQueryKey,
  getGetDashboardQueryKey,
  useGetTripCollaborators,
  getGetTripCollaboratorsQueryKey,
  useAddTripCollaborator,
  useRemoveTripCollaborator,
  useUpdateTripCollaborator,
  customFetch,
  ApiError,
} from "@workspace/api-client-react";
import type { TripCollaborator } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { parseLocalDate } from "@/lib/date";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format } from "date-fns";
import {
  ArrowLeft, Receipt, TrendingDown, TrendingUp, Minus,
  CheckCircle, XCircle, Banknote, SendHorizonal, Play,
  MoreVertical, Pencil, Trash2, AlertTriangle, FileText, RotateCcw,
  ChevronDown, ChevronUp, Clock, ArrowRight, LayoutTemplate,
  Download, FileSpreadsheet, Copy, Users2, UserPlus, UserMinus, Shield,
  CalendarDays, MapPin, Lock, FileX, Loader2, Wallet, RefreshCw,
  Search,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { categoryLabel } from "@/lib/utils";
import { storageUrl } from "@/lib/storage";
import { formatParticipantName } from "@/lib/participantName";
import { isOverBudget } from "@workspace/budget";
import ExpenseEntryModal from "@/components/ExpenseEntryModal";
import TripLedgerCard from "@/components/TripLedgerCard";
import EditExpenseModal from "@/components/EditExpenseModal";
import ExchangeLogCard from "@/components/ExchangeLogCard";
import ExchangeSummaryCard from "@/components/ExchangeSummaryCard";
import { BalanceDirectionBanner } from "@/components/BalanceDirectionBanner";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { localizeDestination } from "@/constants/destinations";
import type { Expense, TripDetail } from "@workspace/api-client-react";

const TRIP_PREFILL_KEY = "trip_prefill";

const CATEGORY_DOT_COLORS = [
  "bg-blue-500", "bg-violet-500", "bg-amber-500", "bg-emerald-500",
  "bg-rose-500", "bg-cyan-500", "bg-orange-500", "bg-pink-500",
  "bg-teal-500", "bg-indigo-500",
];

const CATEGORY_BAR_COLORS = [
  "#22D3EE", "#A78BFA", "#FB923C", "#4ADE80",
  "#F472B6", "#60A5FA", "#FBBF24", "#34D399",
  "#E879F9", "#38BDF8",
];

function getCurrencySymbol(currency: string): string {
  const map: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return map[currency] ?? currency;
}

interface SubCat { id: number; name: string; isActive: boolean; }

interface TripStatusHistoryItem {
  id: number;
  tripId: number;
  fromStatus: string;
  toStatus: string;
  changedById: number;
  changedByName: string;
  note: string | null;
  createdAt: string;
}

function isAdvanceCash(name: string | null | undefined): boolean {
  if (!name) return false;
  return name === "ເງິນແຮ" || name.startsWith("V.");
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const classNames: Record<string, string> = {
    DRAFT:     "bg-muted/70 text-muted-foreground border-muted-foreground/30",
    ACTIVE:    "bg-blue-500/15 text-blue-600 border-blue-500/40 dark:text-blue-400",
    SUBMITTED: "bg-orange-500/15 text-orange-600 border-orange-500/40 dark:text-orange-400",
    APPROVED:  "bg-yellow-400/15 text-yellow-600 border-yellow-400/50 dark:text-yellow-400",
    CLEARED:   "bg-emerald-500/15 text-emerald-600 border-emerald-500/40 dark:text-emerald-400",
    REJECTED:  "bg-destructive/15 text-destructive border-destructive/40",
  };
  const className = classNames[status] ?? "bg-muted text-muted-foreground border-border";
  const label = t.status.badge[status] ?? status;
  return (
    <span data-testid="trip-status-badge" className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold border tracking-wide shrink-0 ${className}`}>
      {label}
    </span>
  );
}

/**
 * Shared per-currency value display for the summary cards. Applies one rule:
 * a single currency shows large; 2-3 currencies stack each on their own line;
 * more than 3 lines collapse to the first 3 + "+N ເພີ່ມເຕີມ"; a small grey LAK
 * equivalent always sits at the bottom (suppressed when the only line is LAK).
 * When `colorize` is set, positive values are green and negatives red.
 */
function CurrencyStack({
  items,
  totalLak,
  colorize = false,
  fmtFcy,
  formatMoneyCompact,
  testIdPrefix,
  planCurrency = null,
  planTotal,
}: {
  items: { currency: string; amount: number }[];
  totalLak: number;
  colorize?: boolean;
  fmtFcy: (val: number, currency: string) => string;
  formatMoneyCompact: (val: number) => string;
  testIdPrefix?: string;
  // When the trip is planned in a foreign currency, `planCurrency`/`planTotal`
  // give a single combined total in that currency, shown as the headline figure
  // so the primary number always follows the PLAN currency (not whichever
  // currencies the actual amounts happen to be in).
  planCurrency?: string | null;
  planTotal?: number;
}) {
  const { t } = useI18n();
  const effective = items.length > 0 ? items : [{ currency: "LAK", amount: 0 }];
  const shown = effective.slice(0, 3);
  const moreCount = effective.length - shown.length;
  const single = effective.length === 1;
  const onlyLak = single && effective[0].currency === "LAK";

  const lineColor = (amt: number) =>
    colorize ? (amt >= 0 ? "text-emerald-500" : "text-destructive") : "text-foreground";
  const lakColor = colorize
    ? totalLak >= 0
      ? "text-emerald-500"
      : "text-destructive"
    : "text-muted-foreground";

  const renderVal = (currency: string, amount: number) =>
    currency === "LAK"
      ? formatMoneyCompact(amount)
      : `${fmtFcy(amount, currency)} ${currency}`;

  // Plan-currency mode: one combined headline in the plan currency, then the
  // per-currency breakdown (only when it adds information), then the ≈ LAK line.
  const usePlan =
    !!planCurrency && planCurrency !== "LAK" && typeof planTotal === "number" && Number.isFinite(planTotal);
  if (usePlan) {
    const showBreakdown = effective.length > 1 || effective[0].currency !== planCurrency;
    return (
      <div className="min-w-0">
        <p
          data-testid={testIdPrefix ? `${testIdPrefix}-total` : undefined}
          className={`font-num font-extrabold tabular-nums leading-tight truncate text-[15px] ${lineColor(planTotal!)}`}
        >
          {fmtFcy(planTotal!, planCurrency!)} {planCurrency}
        </p>
        {showBreakdown && (
          <div className="space-y-0.5 mt-0.5">
            {shown.map((l) => (
              <p
                key={l.currency}
                data-testid={testIdPrefix ? `${testIdPrefix}-${l.currency}` : undefined}
                className={`font-num font-semibold tabular-nums leading-tight truncate text-[11px] ${colorize ? lineColor(l.amount) : "text-muted-foreground"}`}
              >
                {renderVal(l.currency, l.amount)}
              </p>
            ))}
            {moreCount > 0 && (
              <p className="text-[10px] text-muted-foreground font-medium">+{moreCount} {t.common.more}</p>
            )}
          </div>
        )}
        <p className={`text-[10px] tabular-nums mt-0.5 ${lakColor}`}>
          ≈ {formatMoneyCompact(totalLak)}
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="space-y-0.5">
        {shown.map((l) => (
          <p
            key={l.currency}
            data-testid={testIdPrefix ? `${testIdPrefix}-${l.currency}` : undefined}
            className={`font-num font-extrabold tabular-nums leading-tight truncate ${single ? "text-[15px]" : "text-[13px]"} ${lineColor(l.amount)}`}
          >
            {renderVal(l.currency, l.amount)}
          </p>
        ))}
        {moreCount > 0 && (
          <p className="text-[10px] text-muted-foreground font-medium">+{moreCount} {t.common.more}</p>
        )}
      </div>
      {!onlyLak && (
        <p className={`text-[10px] tabular-nums mt-0.5 ${lakColor}`}>
          ≈ {formatMoneyCompact(totalLak)}
        </p>
      )}
    </div>
  );
}

export default function TripDetail() {
  const [, params] = useRoute("/trips/:id");
  const tripId = Number(params?.id);
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t, lang } = useI18n();

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [reassignExpense, setReassignExpense] = useState<Expense | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectionNoteInput, setRejectionNoteInput] = useState("");
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearPaymentMethod, setClearPaymentMethod] = useState<
    "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION" | ""
  >("");
  const [clearBankReference, setClearBankReference] = useState("");
  const [clearPaymentNote, setClearPaymentNote] = useState("");
  const [clearError, setClearError] = useState<string | null>(null);
  const [summarySubmitOpen, setSummarySubmitOpen] = useState(false);
  const [advanceCashExpanded, setAdvanceCashExpanded] = useState(false);
  const [expandedCatKey, setExpandedCatKey] = useState<string | null>(null);
  const [expFilterMode, setExpFilterMode] = useState<"all" | "category" | "date" | "receipt">("all");
  const [expFilterCategory, setExpFilterCategory] = useState<string | null>(null);
  const [expFilterDay, setExpFilterDay] = useState<number | null>(null);
  const [expFilterReceipt, setExpFilterReceipt] = useState<"with" | "without" | null>(null);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateSaving, setTemplateSaving] = useState(false);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteRole, setInviteRole] = useState<"EDITOR" | "VIEWER">("VIEWER");
  const [inviteUserId, setInviteUserId] = useState<number | null>(null);
  const [inviteSearch, setInviteSearch] = useState("");

  const { data: currentUserForSubCats } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  // Fetch ALL sub-categories (active + inactive) so the reserve breakdown can
  // label spend recorded against a now-inactive sub-category with its real name
  // instead of folding it into "ບໍ່ລະບຸໝວດໝູ່". Uses a distinct query key from
  // the active-only list the expense pickers consume.
  const {
    data: advanceCashSubCats = [],
    isError: isSubCatsError,
    refetch: refetchSubCats,
  } = useQuery<SubCat[]>({
    queryKey: ["advance-cash-sub-categories", "names"],
    enabled: !!currentUserForSubCats,
    queryFn: () => customFetch<SubCat[]>("/api/advance-cash-sub-categories/names"),
  });

  const subCatMap = useMemo(
    () => new Map(advanceCashSubCats.map((s) => [s.id, s.name])),
    [advanceCashSubCats],
  );

  const {
    data: trip,
    isLoading: isLoadingTrip,
    isError: isErrorTrip,
    error: errorTrip,
    isFetching: isFetchingTrip,
    dataUpdatedAt: tripUpdatedAt,
    refetch: refetchTrip,
  } = useGetTrip(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripQueryKey(tripId), refetchInterval: 30_000 },
  });

  const justRefetched = useRefetchIndicator(isFetchingTrip, isLoadingTrip);
  const tripRefresh = useLastRefreshed(isFetchingTrip, tripUpdatedAt);

  const {
    data: timeline,
    isLoading: isLoadingTimeline,
    isError: isErrorTimeline,
    error: errorTimeline,
    isFetching: isFetchingTimeline,
    dataUpdatedAt: timelineUpdatedAt,
    refetch: refetchTimeline,
  } = useGetTripTimeline(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripTimelineQueryKey(tripId), refetchInterval: 30_000 },
  });

  const timelineRefresh = useLastRefreshed(isFetchingTimeline, timelineUpdatedAt);

  const subCatSpending = useMemo(() => {
    const m = new Map<number, number>();
    (timeline ?? []).forEach((day) => {
      day.expenses.forEach((exp) => {
        const cat = (trip?.categories ?? []).find((c) => c.id === exp.categoryId);
        if (isAdvanceCash(cat?.categoryName) && exp.advanceCashSubCategoryId) {
          m.set(exp.advanceCashSubCategoryId, (m.get(exp.advanceCashSubCategoryId) ?? 0) + exp.amountLak);
        }
      });
    });
    return m;
  }, [timeline, trip?.categories]);

  const { data: currentUser } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });

  const transitionMutation = useTransitionTripStatus();
  const deleteMutation = useDeleteTrip();

  const {
    data: collaborators = [],
    refetch: refetchCollaborators,
    isFetching: isFetchingCollaborators,
    dataUpdatedAt: collaboratorsUpdatedAt,
  } = useGetTripCollaborators(
    tripId,
    { query: { queryKey: getGetTripCollaboratorsQueryKey(tripId), enabled: !!tripId, refetchInterval: 30_000 } },
  );

  const collaboratorsRefresh = useLastRefreshed(isFetchingCollaborators, collaboratorsUpdatedAt);

  const addCollaboratorMutation = useAddTripCollaborator({
    mutation: {
      onSuccess: () => { refetchCollaborators(); setInviteDialogOpen(false); setInviteUserId(null); },
      onError: (err: unknown) => {
        const status = (err as { status?: number }).status;
        if (err instanceof TypeError || status == null) {
          toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
          return;
        }
        toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripDetail.addCollaboratorFailed });
      },
    },
  });

  const removeCollaboratorMutation = useRemoveTripCollaborator({
    mutation: {
      onSuccess: () => { refetchCollaborators(); },
      onError: (err: unknown) => {
        const status = (err as { status?: number }).status;
        if (err instanceof TypeError || status == null) {
          toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
          return;
        }
        toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripDetail.removeCollaboratorFailed });
      },
    },
  });

  const updateCollaboratorMutation = useUpdateTripCollaborator({
    mutation: {
      onSuccess: () => { refetchCollaborators(); },
      onError: (err: unknown) => {
        const status = (err as { status?: number }).status;
        if (err instanceof TypeError || status == null) {
          toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
          return;
        }
        toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripDetail.updateCollaboratorFailed });
      },
    },
  });

  // Employees to pick from in the invite dropdown — mirrors the traveler
  // picker (same /api/users/list source). Loaded only when the dialog opens.
  const { data: employeeList = [] } = useQuery<
    { id: number; fullName: string; employeeCode: string | null; role: string }[]
  >({
    queryKey: ["/api/users/list"],
    enabled: !!currentUser && inviteDialogOpen,
    queryFn: () =>
      customFetch<{ id: number; fullName: string; employeeCode: string | null; role: string }[]>(
        "/api/users/list",
      ),
  });

  // Exclude the owner and anyone already a collaborator so the dropdown only
  // offers users who can actually be invited.
  const invitableEmployees = useMemo(() => {
    const taken = new Set<number>(collaborators.map((c) => c.userId));
    if (trip?.ownerId != null) taken.add(trip.ownerId);
    const available = employeeList.filter((e) => !taken.has(e.id));
    const q = inviteSearch.trim().toLowerCase();
    if (!q) return available;
    return available.filter((e) => {
      const name = (e.fullName ?? "").toLowerCase();
      const code = (e.employeeCode ?? "").toLowerCase();
      return name.includes(q) || code.includes(q);
    });
  }, [employeeList, collaborators, trip?.ownerId, inviteSearch]);

  const {
    data: statusHistory = [],
    isFetching: isHistoryFetching,
    isError: isHistoryError,
    isSuccess: isHistorySuccess,
    refetch: refetchHistory,
    dataUpdatedAt: historyUpdatedAt,
  } = useQuery<TripStatusHistoryItem[]>({
    queryKey: ["trip-status-history", tripId],
    enabled: !!tripId,
    refetchInterval: 10_000,
    queryFn: () => customFetch<TripStatusHistoryItem[]>(`/api/trips/${tripId}/history`),
  });

  const historyRefresh = useLastRefreshed(isHistoryFetching, historyUpdatedAt);

  // SSE subscription: invalidate status history and trip data the moment another
  // browser approves or rejects the trip, without waiting for the poll interval.
  useEffect(() => {
    if (!tripId) return;
    const es = new EventSource(`/api/trips/${tripId}/history/stream`);
    es.addEventListener("status-change", () => {
      queryClient.invalidateQueries({ queryKey: ["trip-status-history", tripId] });
      queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(tripId) });
    });
    return () => {
      es.close();
    };
  }, [tripId, queryClient]);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat("en-LA", {
      style: "currency", currency: "LAK", maximumFractionDigits: 0,
    }).format(val).replace("LAK", "₭");

  const formatMoneyCompact = (val: number) => {
    const abs = Math.abs(val);
    const sign = val < 0 ? "-" : "";
    if (abs >= 1_000_000_000_000) return `${sign}${(abs / 1_000_000_000_000).toFixed(1)}T₭`;
    if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}B₭`;
    if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M₭`;
    if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}K₭`;
    return `${sign}${abs.toFixed(0)}₭`;
  };

  const categoryColorMap = useMemo(() => {
    const m = new Map<number, string>();
    (trip?.categories ?? []).forEach((cat, idx) => {
      m.set(cat.id, CATEGORY_DOT_COLORS[idx % CATEGORY_DOT_COLORS.length]);
    });
    return m;
  }, [trip]);

  const overBudgetCategoryIds = useMemo(() => {
    const s = new Set<number>();
    (trip?.categories ?? []).forEach((cat) => {
      if (isOverBudget(cat.allocatedAmountLak, cat.spentAmount)) {
        s.add(cat.id);
      }
    });
    return s;
  }, [trip]);

  const STATUS_LABELS = t.status.badge;

  function transition(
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
          queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(tripId) });
          queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
          queryClient.invalidateQueries({ queryKey: ["trip-status-history", tripId] });
          toast({
            title: t.tripDetail.statusUpdated,
            description: STATUS_LABELS[status] ?? status,
          });
        },
        onError: () => {
          toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripDetail.statusChangeFailed });
        },
      },
    );
  }

  function openRejectDialog() {
    setRejectionNoteInput("");
    setRejectDialogOpen(true);
  }

  function confirmReject() {
    setRejectDialogOpen(false);
    transition("REJECTED", rejectionNoteInput.trim() || undefined);
  }

  function openClearDialog() {
    setClearPaymentMethod("");
    setClearBankReference("");
    setClearPaymentNote("");
    setClearError(null);
    setClearDialogOpen(true);
  }

  function confirmClear() {
    const method = clearPaymentMethod;
    const ref = clearBankReference.trim();
    const note = clearPaymentNote.trim();
    if (!method) {
      setClearError(t.tripDetail.selectPaymentMethod);
      return;
    }
    if (method === "BANK_TRANSFER" && !ref) {
      setClearError(t.tripDetail.enterBankReference);
      return;
    }
    if (method === "SALARY_DEDUCTION" && !note) {
      setClearError(t.tripDetail.enterSalaryDeductionNote);
      return;
    }
    if (netBalance !== 0 && !ref && !note) {
      setClearError(t.tripDetail.enterBankRefOrNote);
      return;
    }
    setClearError(null);
    setClearDialogOpen(false);
    transition("CLEARED", undefined, {
      paymentMethod: method,
      bankReference: ref || undefined,
      paymentNote: note || undefined,
    });
  }

  function confirmSummarySubmit() {
    setSummarySubmitOpen(false);
    transition("SUBMITTED");
  }

  async function handleSaveAsTemplate() {
    if (!templateName.trim()) return;
    setTemplateSaving(true);
    try {
      await customFetch(`/api/trips/${tripId}/save-as-template`, {
        method: "POST",
        body: JSON.stringify({
          name: templateName.trim(),
          baseCurrency: trip?.baseCurrency,
        }),
      });
      setSaveTemplateOpen(false);
      setTemplateName("");
      toast({ title: t.tripDetail.templateSaved });
    } catch (e) {
      const apiErr =
        e instanceof ApiError ? (e.data as { error?: string } | null)?.error : undefined;
      toast({
        variant: "destructive",
        title: t.common.errorTitle,
        description: apiErr ?? (e instanceof Error ? e.message : t.tripDetail.saveFailed),
      });
    } finally {
      setTemplateSaving(false);
    }
  }

  function handleExport(type: "pdf" | "excel") {
    const a = document.createElement("a");
    a.href = `/api/trips/${tripId}/export/${type}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function handleEditPlan() {
    if (!trip) return;
    // Existing pre-trip (flight/accommodation/visa) supporting documents live on
    // the auto-generated "already paid" expenses, keyed by their budget category
    // id. Surface them so the edit form can show, replace, or remove them; the
    // form carries them back on the block's category rows.
    const attachmentsByCategory = new Map<
      number,
      { fileType: string; fileUrl: string; fileName?: string }[]
    >();
    (timeline ?? []).forEach((day) => {
      day.expenses.forEach((exp) => {
        if (
          exp.isAutoGenerated &&
          exp.categoryId != null &&
          exp.attachments &&
          exp.attachments.length > 0
        ) {
          const list = attachmentsByCategory.get(exp.categoryId) ?? [];
          for (const a of exp.attachments) {
            list.push({
              fileType: a.fileType,
              fileUrl: a.fileUrl,
              fileName: a.fileUrl.split("/").pop(),
            });
          }
          attachmentsByCategory.set(exp.categoryId, list);
        }
      });
    });
    const prefillData = {
      source: "edit",
      editTripId: trip.id,
      tripName: trip.tripName,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      baseCurrency: trip.baseCurrency,
      exchangeRates: trip.exchangeRates,
      noBillLimitLak: trip.noBillLimitLak ?? null,
      categories: trip.categories.map((c) => ({
        categoryName: c.categoryName,
        subItem: c.subItem ?? "",
        allocatedAmount: c.allocatedAmount,
        currency: c.currency,
        attachments: attachmentsByCategory.get(c.id),
      })),
      participants: (
        trip.participants as Array<{
          userId: number | null;
          userName: string;
          role: string;
          accommodationRate: number;
          levelNumber?: number | null;
          perDiemRate?: number | null;
          isExternalGuest?: boolean | null;
        }> | undefined ?? []
      ).map((p) => ({
        userId: p.userId ?? null,
        userName: p.userName,
        role: p.role,
        accommodationRate: p.accommodationRate,
        levelNumber: p.levelNumber ?? null,
        perDiemRate: p.perDiemRate ?? null,
        isExternalGuest: p.isExternalGuest ?? null,
      })),
    };
    sessionStorage.setItem(TRIP_PREFILL_KEY, JSON.stringify(prefillData));
    setLocation("/trips/new");
  }

  function handleDeleteConfirmed() {
    deleteMutation.mutate(
      { tripId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
          toast({ title: t.tripDetail.deleteSuccess, description: t.tripDetail.tripDeleted });
          setLocation("/trips");
        },
        onError: (err: unknown) => {
          const status = (err as { status?: number }).status;
          if (err instanceof TypeError || status == null) {
            toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
            return;
          }
          toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripDetail.deleteFailed });
        },
      },
    );
    setDeleteConfirm(false);
  }

  function getDayStatus(totalLak: number, dailyBudget: number) {
    if (dailyBudget <= 0) return "neutral";
    const perc = totalLak / dailyBudget;
    if (perc > 1) return "over";
    if (perc > 0.8) return "warning";
    return "good";
  }

  if (isLoadingTrip || isLoadingTimeline) {
    return (
      <div className="p-4 space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-60 w-full" />
      </div>
    );
  }

  if (isErrorTrip || isErrorTimeline) {
    const activeError = errorTrip ?? errorTimeline;
    const isNetworkError = activeError instanceof TypeError;
    const isServerError =
      !isNetworkError &&
      activeError != null &&
      typeof activeError === "object" &&
      "status" in activeError &&
      typeof (activeError as { status: unknown }).status === "number" &&
      (activeError as { status: number }).status >= 500;
    const errorHint = isNetworkError
      ? t.tripDetail.networkErrorHint
      : isServerError
        ? t.common.serverErrorHint
        : t.tripDetail.tripLoadErrorHint;
    return (
      <div
        role="alert"
        data-testid="trip-detail-error"
        className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-destructive/40 rounded-xl bg-destructive/5"
      >
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <FileX className="w-8 h-8 text-destructive" />
        </div>
        <h3 className="text-base font-bold mb-1.5 text-destructive">{t.common.loadFailed}</h3>
        <p className="text-sm text-muted-foreground max-w-xs" data-testid="trip-detail-error-hint">
          {errorHint}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => { void refetchTrip(); void refetchTimeline(); }}
          disabled={isFetchingTrip || isFetchingTimeline}
          data-testid="trip-detail-retry-button"
        >
          {isFetchingTrip || isFetchingTimeline ? (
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

  if (!trip) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center px-6">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Receipt className="w-8 h-8 text-muted-foreground" />
        </div>
        <h2 className="text-base font-bold mb-1">{t.tripDetail.tripNotFound}</h2>
        <p className="text-sm text-muted-foreground mb-6">
          {t.tripDetail.tripNotFoundHint}
        </p>
        <Button variant="outline" onClick={() => setLocation("/trips")}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          {t.tripDetail.backToTrips}
        </Button>
      </div>
    );
  }

  const status = trip.status;
  const myRole = (trip as unknown as { myRole?: "OWNER" | "EDITOR" | "VIEWER" | null }).myRole ?? null;
  const isOwner = trip.ownerId === currentUser?.id || myRole === "OWNER";
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const isAdmin = currentUser?.role === "ADMIN";
  // ADMIN and SUPER_ADMIN can manage any trip's content regardless of ownership.
  const canManageAll = isAdmin || isSuperAdmin;
  const isManager = currentUser?.role === "PRESIDENT" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const isFinance = currentUser?.role === "FINANCE" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const isLocked = status === "SUBMITTED" || status === "APPROVED" || status === "CLEARED";
  const isPending = transitionMutation.isPending;
  // Any collaborator (including read-only VIEWER) may download the reports —
  // matches the server-side canExportTrip rule.
  const canExport = isOwner || isManager || isFinance || myRole !== null;
  // SUPER_ADMIN can edit/delete expenses on ANY trip regardless of owner or lock
  // status. ADMIN can manage any trip's content but still respects the lock
  // (matches the backend: ownership bypass via canManageAllTrips, lock bypass
  // only for SUPER_ADMIN). Other roles require an unlocked trip + OWNER/EDITOR.
  const canEditExpenses =
    isSuperAdmin || (!isLocked && (canManageAll || myRole === "OWNER" || myRole === "EDITOR"));
  const canInvite = myRole === "OWNER";

  const advanceCats = (trip.categories ?? []).filter((c) => isAdvanceCash(c.categoryName));
  const totalAdvance = advanceCats.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const netBalance = totalAdvance - trip.totalSpent;

  // The trip has "ended" once its end date is in the past (compared at end of day).
  const tripEnded = (() => {
    try {
      const e = new Date(trip.endDate.includes("T") ? trip.endDate : trip.endDate + "T23:59:59");
      return Date.now() > e.getTime();
    } catch {
      return false;
    }
  })();
  // Owner can summarize & submit once the active trip has run its course.
  const summarizeReady = isOwner && status === "ACTIVE" && tripEnded;

  // Trip context computations
  const tripDays = (() => {
    try {
      const s = new Date(trip.startDate.includes("T") ? trip.startDate : trip.startDate + "T00:00:00");
      const e = new Date(trip.endDate.includes("T") ? trip.endDate : trip.endDate + "T00:00:00");
      // Inclusive of both start and end dates (07/06 → 09/06 = 3 days, not 2).
      return Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
    } catch { return 1; }
  })();

  const participantNames = (() => {
    const perDiem = (trip.categories ?? [])
      .filter((c) => c.categoryName === "ອັດຕາກິນຂອງພະນັກງານ")
      .map((c) => c.subItem)
      .filter(Boolean) as string[];
    if (perDiem.length > 0) return perDiem.map((s) => s.replace(/\s*\([^)]+\)\s*$/, "").trim());
    return (trip.categories ?? [])
      .filter((c) => c.categoryName === "ຄ່າທີ່ພັກ")
      .map((c) => c.subItem)
      .filter(Boolean) as string[];
  })();

  const advanceByCurrency: { currency: string; amount: number; amountLak: number }[] = (() => {
    const m = new Map<string, { amount: number; amountLak: number }>();
    advanceCats.forEach((c) => {
      const prev = m.get(c.currency) ?? { amount: 0, amountLak: 0 };
      m.set(c.currency, { amount: prev.amount + c.allocatedAmount, amountLak: prev.amountLak + c.allocatedAmountLak });
    });
    return Array.from(m.entries()).map(([currency, v]) => ({ currency, ...v }));
  })();

  const tripExchangeRates = (trip as unknown as { exchangeRates?: { currency: string; rate: number }[] }).exchangeRates ?? [];
  const tripRateSet = new Set<string>(tripExchangeRates.filter((r) => r.rate > 0).map((r) => r.currency));

  // ── Per-currency aggregations for the 4 summary cards ──
  type CurAgg = { currency: string; amount: number; amountLak: number };
  const aggregateByCurrency = (
    rows: { currency: string; amount: number; amountLak: number }[],
  ): CurAgg[] => {
    const m = new Map<string, { amount: number; amountLak: number }>();
    rows.forEach((r) => {
      const prev = m.get(r.currency) ?? { amount: 0, amountLak: 0 };
      m.set(r.currency, {
        amount: prev.amount + r.amount,
        amountLak: prev.amountLak + r.amountLak,
      });
    });
    return Array.from(m.entries()).map(([currency, v]) => ({ currency, ...v }));
  };

  // Card 1 — total planned budget per currency (all categories, advance included).
  const budgetByCurrency = aggregateByCurrency(
    (trip.categories ?? []).map((c) => ({
      currency: c.currency,
      amount: c.allocatedAmount,
      amountLak: c.allocatedAmountLak,
    })),
  );

  // Plan (display) currency for the whole trip: the dominant non-LAK budget
  // currency, if any. Every summary card figure is shown converted into this
  // currency so the primary number follows the PLAN, not whichever currencies
  // the actual expenses happen to be recorded in.
  const planCur = (() => {
    const nonLak = budgetByCurrency.filter((b) => b.currency !== "LAK" && b.amountLak > 0);
    if (nonLak.length === 0) return null;
    return nonLak.reduce((a, b) => (b.amountLak > a.amountLak ? b : a)).currency;
  })();
  const planRate = (() => {
    if (!planCur) return 0;
    const tr = tripExchangeRates.find((r) => r.currency === planCur)?.rate;
    if (tr && tr > 0) return tr;
    const b = budgetByCurrency.find((x) => x.currency === planCur);
    return b && b.amount > 0 ? b.amountLak / b.amount : 0;
  })();
  const planCurEff = planRate > 0 ? planCur : null;
  const lakToPlan = (lak: number) => (planRate > 0 ? lak / planRate : 0);

  // Card 3 — total spent per currency, in the expense's own original currency.
  const spentByCurrency = aggregateByCurrency(
    (timeline ?? []).flatMap((d) =>
      d.expenses.map((e) => ({
        currency: e.currency,
        amount: e.amountPaid,
        amountLak: e.amountLak,
      })),
    ),
  );

  // Card 4 (remaining balance) — reserve float is drawn down ONLY by manual
  // advance-cash spend (category "ເງິນແຮ" or "V."-prefixed, not auto-generated),
  // mirroring the reserve ledger (tripLedger.ts) and the Add/Edit Expense reserve
  // balance row. Auto per-diem (ອັດຕາກິນ) and every other category charge their
  // own budget and must NOT reduce the remaining-balance card.
  const reserveSpentByCurrency = aggregateByCurrency(
    (timeline ?? []).flatMap((d) =>
      d.expenses
        .filter((e) => isAdvanceCash(e.categoryName) && !e.isAutoGenerated)
        .map((e) => ({
          currency: e.currency,
          amount: e.amountPaid,
          amountLak: e.amountLak,
        })),
    ),
  );
  // LAK total uses the per-category spentAmount of advance-cash categories as the
  // source of truth for MANUAL reserve spend (matches the expense-modal reserve
  // balance rule). A category's spentAmount, however, includes EVERY expense
  // charged to it — including any auto-generated row. The reserve float (per the
  // reserve ledger in tripLedger.ts and the per-currency breakdown above) is drawn
  // down only by manual advance-cash spend, so auto-generated reserve spend must
  // be backed out here. Today no advance-cash expense is ever auto-generated, so
  // this subtraction is a no-op; if a future per-diem/generation change ever
  // creates one, the LAK total stays in lockstep with reserveSpentByCurrency and
  // the ledger instead of silently diverging.
  const reserveAutoGeneratedLak = (timeline ?? [])
    .flatMap((d) => d.expenses)
    .filter((e) => isAdvanceCash(e.categoryName) && e.isAutoGenerated)
    .reduce((s, e) => s + e.amountLak, 0);
  const reserveSpentLak =
    advanceCats.reduce((s, c) => s + c.spentAmount, 0) - reserveAutoGeneratedLak;

  // The ເງິນແຮ card shows the PLANNED reserve in the plan currency (e.g. the
  // $10,000 USD the user budgeted). This keeps the reserve figure in the
  // currency the user actually planned in.
  const advanceCardItems = advanceByCurrency;
  const advanceCardTotalLak = totalAdvance;

  // Card 3 — spent as a percentage of advance (disbursed, else planned).
  const spentVsAdvancePct =
    advanceCardTotalLak > 0
      ? Math.round((trip.totalSpent / advanceCardTotalLak) * 100)
      : 0;

  // Card 4 — advance minus reserve-only spend, per currency.
  const balanceByCurrency = (() => {
    const m = new Map<string, { amount: number; amountLak: number }>();
    advanceCardItems.forEach((a) => {
      m.set(a.currency, { amount: a.amount, amountLak: a.amountLak });
    });
    reserveSpentByCurrency.forEach((s) => {
      const prev = m.get(s.currency) ?? { amount: 0, amountLak: 0 };
      m.set(s.currency, {
        amount: prev.amount - s.amount,
        amountLak: prev.amountLak - s.amountLak,
      });
    });
    return Array.from(m.entries()).map(([currency, v]) => ({ currency, ...v }));
  })();
  const balanceTotalLak = advanceCardTotalLak - reserveSpentLak;

  const fmtFcy = (val: number, currency: string) => {
    const sym = getCurrencySymbol(currency);
    const decimals = ["LAK", "VND", "KRW", "JPY"].includes(currency) ? 0 : 2;
    const num = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals, maximumFractionDigits: decimals,
    }).format(val);
    return sym !== currency ? `${sym}${num}` : `${num} ${currency}`;
  };

  // A trip that includes a President (level 8) triggers the 70% per-diem rule
  // for female employees (already applied in the budget by the backend).
  const tripHasPresident = (trip.participants ?? []).some(
    (p) => (p as { levelNumber?: number | null }).levelNumber === 8,
  );

  const dayOfTrip = (() => {
    try {
      const s = parseLocalDate(trip.startDate);
      const today = new Date();
      const diff = Math.floor((today.getTime() - s.getTime()) / 86400000) + 1;
      if (diff < 1) return 0;
      if (diff > tripDays) return tripDays;
      return diff;
    } catch { return 0; }
  })();

  const fmtDate = (d: string) => {
    try {
      return parseLocalDate(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    } catch { return d; }
  };

  // Distinct expense categories (for the Section 8 filter chips).
  const expenseCategoryNames = (() => {
    const set = new Set<string>();
    (timeline ?? []).forEach((d) => d.expenses.forEach((e) => {
      if (e.categoryName) set.add(e.categoryName);
    }));
    return Array.from(set);
  })();
  const displayTimeline = (() => {
    const days = timeline ?? [];
    if (expFilterMode === "all") return days;
    if (expFilterMode === "date") {
      return expFilterDay != null ? days.filter((d) => d.dayNumber === expFilterDay) : days;
    }
    if (expFilterMode === "category" && !expFilterCategory) return days;
    if (expFilterMode === "receipt" && !expFilterReceipt) return days;
    return days
      .map((d) => {
        let expenses = d.expenses;
        if (expFilterMode === "receipt" && expFilterReceipt) {
          expenses = expenses.filter((e) => {
            const has = !!(e.attachments && e.attachments.length > 0);
            return expFilterReceipt === "with" ? has : !has;
          });
        } else if (expFilterMode === "category" && expFilterCategory) {
          expenses = expenses.filter((e) => e.categoryName === expFilterCategory);
        }
        return { ...d, expenses };
      })
      .filter((d) => d.expenses.length > 0);
  })();

  // Per-diem meal rate per participant (total trip allocation ÷ days).
  const perDiemByName = (() => {
    const m = new Map<string, { amount: number; currency: string }>();
    (trip.categories ?? []).forEach((c) => {
      if (c.categoryName === "ອັດຕາກິນຂອງພະນັກງານ" && c.subItem) {
        const key = c.subItem.replace(/\s*\(.*\)\s*$/, "").trim();
        m.set(key, { amount: c.allocatedAmount, currency: c.currency });
      }
    });
    return m;
  })();

  return (
    <div className="space-y-5 pb-24">

      {/* ── Sticky Header ── */}
      <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-sm -mx-4 px-4 pt-3 pb-3 border-b border-border/20">
        <div className="flex items-start justify-between gap-2">

          {/* Left: back + name + badges */}
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <button
              onClick={() => setLocation("/trips")}
              className="mt-0.5 w-8 h-8 rounded-full flex items-center justify-center hover:bg-muted shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-bold leading-tight" style={{ wordBreak: "break-word" }}>
                  {trip.tripName}
                </h1>
                <StatusBadge status={status} />
                <span
                  aria-label={t.tripDetail.newUpdate}
                  className={`inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 transition-opacity duration-700 ${
                    justRefetched ? "opacity-100" : "opacity-0"
                  }`}
                />
                <RefreshIndicator {...tripRefresh} />
                {trip.planEdited && (
                  <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border bg-amber-500/15 text-amber-600 border-amber-500/40 dark:text-amber-400 shrink-0">
                    <AlertTriangle className="w-2.5 h-2.5" />
                    {t.tripDetail.editPlan}
                  </span>
                )}
              </div>
              {trip.projectCode && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-[11px] font-bold tracking-wider bg-foreground text-background px-2 py-0.5 rounded-md">
                    {trip.projectCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(trip.projectCode!).then(() => {
                        toast({ title: t.tripDetail.codeCopied, description: trip.projectCode });
                      });
                    }}
                    className="text-muted-foreground hover:text-foreground transition-colors"
                    title={t.tripDetail.copyCode}
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              )}
              <p className="text-xs text-muted-foreground mt-0.5">
                {format(parseLocalDate(trip.startDate), "dd/MM/yyyy")}
                {" – "}
                {format(parseLocalDate(trip.endDate), "dd/MM/yyyy")}
                {trip.destination ? ` · ${localizeDestination(trip.destination, lang)}` : ""}
              </p>
            </div>
          </div>

          {/* Right: summary + actions */}
          <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
            {canExport && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs font-semibold gap-1">
                    <Download className="w-3 h-3" />
                    {t.tripDetail.download}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[140px]">
                  <DropdownMenuItem
                    onClick={() => handleExport("pdf")}
                    className="gap-2"
                    data-testid="btn-export-pdf"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    PDF
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => handleExport("excel")}
                    className="gap-2"
                    data-testid="btn-export-excel"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {summarizeReady ? (
              <Button
                data-testid="btn-summarize-submit"
                size="sm"
                onClick={() => setSummarySubmitOpen(true)}
                className="relative h-9 px-6 text-xs font-semibold gap-1.5 bg-[#CCFF00] text-black hover:bg-[#bdee00]"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {t.tripDetail.summarizeAndSubmit}
                <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                  <span className="relative inline-flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white">
                    !
                  </span>
                </span>
              </Button>
            ) : isOwner && status === "ACTIVE" ? (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Link href={`/trips/${tripId}/summary`}>
                      <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs font-semibold gap-1">
                        <FileText className="w-3 h-3" />
                        {t.tripDetail.summary}
                      </Button>
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{t.tripDetail.summaryAfterTripEnds}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ) : (
              <Link href={`/trips/${tripId}/summary`}>
                <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs font-semibold gap-1">
                  <FileText className="w-3 h-3" />
                  {t.tripDetail.summary}
                </Button>
              </Link>
            )}
            {(isOwner || canManageAll) && (!isLocked || isSuperAdmin) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[140px]">
                  <DropdownMenuItem onClick={handleEditPlan} className="gap-2">
                    <Pencil className="w-3.5 h-3.5" />
                    {t.tripDetail.editPlan}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="gap-2 text-destructive focus:text-destructive"
                    onClick={() => setDeleteConfirm(true)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t.tripDetail.deletePlan}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      {/* ── Status Action Bar ── */}

      {/* Employee: DRAFT → ACTIVE */}
      {isOwner && status === "DRAFT" && (
        <div className="space-y-2">
          <Button
            data-testid="btn-start-trip"
            className="w-full flex items-center gap-2"
            onClick={() => transition("ACTIVE")}
            disabled={isPending}
          >
            <Play className="w-4 h-4" />
            {t.tripDetail.startTrip}
          </Button>
          <p className="text-xs text-muted-foreground text-center">{t.tripDetail.startTripHint}</p>
        </div>
      )}

      {/* Employee: ACTIVE → submit */}
      {isOwner && status === "ACTIVE" && (
        <div className="space-y-2">
          <Button
            data-testid="btn-submit-trip"
            variant="outline"
            className="w-full flex items-center gap-2 border-warning/50 text-warning hover:bg-warning/10"
            onClick={() => setSummarySubmitOpen(true)}
            disabled={isPending}
          >
            <SendHorizonal className="w-4 h-4" />
            {t.tripDetail.submitForApproval}
          </Button>
        </div>
      )}

      {/* REJECTED — banner visible to all viewers; action button only for owners */}
      {status === "REJECTED" && (
        <div data-testid="rejection-banner" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-destructive shrink-0" />
            <p className="text-sm font-bold text-destructive">{t.tripDetail.requestRejected}</p>
          </div>
          {trip.rejectionNote ? (
            <div className="rounded-lg bg-destructive/10 border border-destructive/25 px-3 py-2">
              <p className="text-[11px] font-semibold text-destructive uppercase tracking-wide mb-1">{t.tripDetail.approverComment}</p>
              <p data-testid="rejection-note-text" className="text-sm text-foreground leading-snug">{trip.rejectionNote}</p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t.tripDetail.rejectionGenericNote}
            </p>
          )}
          {isOwner && (
            <Button
              className="w-full flex items-center gap-2"
              onClick={() => transition("ACTIVE")}
              disabled={isPending}
            >
              <RotateCcw className="w-4 h-4" />
              {t.tripDetail.acknowledgeAndFix}
            </Button>
          )}
        </div>
      )}

      {/* Manager: SUBMITTED → APPROVED or REJECTED */}
      {isManager && status === "SUBMITTED" && (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-warning uppercase tracking-wide">{t.tripDetail.awaitingYourApproval}</p>
          {trip.ownerName && (
            <p className="text-xs text-muted-foreground">
              {t.tripDetail.submitter} <span className="font-semibold text-foreground">{trip.ownerName}</span>
            </p>
          )}
          <div className="flex gap-2">
            <Button
              data-testid="btn-approve-trip"
              className="flex-1 flex items-center justify-center gap-2 bg-success text-success-foreground hover:bg-success/90"
              onClick={() => transition("APPROVED")}
              disabled={isPending}
            >
              <CheckCircle className="w-4 h-4" />
              {t.tripDetail.approve}
            </Button>
            <Button
              data-testid="btn-reject-trip"
              variant="outline"
              className="flex-1 flex items-center justify-center gap-2 border-destructive/50 text-destructive hover:bg-destructive/10"
              onClick={openRejectDialog}
              disabled={isPending}
            >
              <XCircle className="w-4 h-4" />
              {t.tripDetail.reject}
            </Button>
          </div>
        </div>
      )}

      {/* Manager: APPROVED → reject */}
      {isManager && status === "APPROVED" && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-blue-500 uppercase tracking-wide">{t.tripDetail.approvedAwaitingSettlement}</p>
          <Button
            data-testid="btn-reject-approved-trip"
            variant="outline"
            className="w-full flex items-center justify-center gap-2 border-destructive/50 text-destructive hover:bg-destructive/10"
            onClick={openRejectDialog}
            disabled={isPending}
          >
            <XCircle className="w-4 h-4" />
            {t.tripDetail.cancelApproval}
          </Button>
        </div>
      )}

      {/* Finance only (not manager): APPROVED → CLEARED */}
      {isFinance && !isManager && status === "APPROVED" && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-primary uppercase tracking-wide">{t.tripDetail.awaitingSettlementFromYou}</p>
          {trip.ownerName && (
            <p className="text-xs text-muted-foreground">
              {t.tripDetail.submitter} <span className="font-semibold text-foreground">{trip.ownerName}</span>
            </p>
          )}
          <Button
            data-testid="btn-clear-trip"
            className="w-full flex items-center justify-center gap-2"
            onClick={openClearDialog}
            disabled={isPending}
          >
            <Banknote className="w-4 h-4" />
            {t.tripDetail.settleComplete}
          </Button>
        </div>
      )}

      {/* Admin/ADMIN (both manager + finance): APPROVED → CLEARED or reject */}
      {isFinance && isManager && status === "APPROVED" && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-primary uppercase tracking-wide">{t.tripDetail.approvedCompleteSettlement}</p>
          <div className="flex gap-2">
            <Button
              data-testid="btn-clear-trip"
              className="flex-1 flex items-center justify-center gap-2"
              onClick={openClearDialog}
              disabled={isPending}
            >
              <Banknote className="w-4 h-4" />
              {t.tripDetail.settle}
            </Button>
            <Button
              data-testid="btn-reject-approved-trip"
              variant="outline"
              className="flex-1 flex items-center justify-center gap-2 border-destructive/50 text-destructive hover:bg-destructive/10"
              onClick={openRejectDialog}
              disabled={isPending}
            >
              <XCircle className="w-4 h-4" />
              {t.common.cancel}
            </Button>
          </div>
        </div>
      )}

      {/* Locked banner */}
      {isLocked && isOwner && (
        <div className="rounded-xl border border-border bg-muted/30 p-3 text-center text-xs text-muted-foreground">
          {status === "SUBMITTED" && t.tripDetail.lockedSubmitted}
          {status === "APPROVED" && t.tripDetail.lockedApproved}
          {status === "CLEARED" && t.tripDetail.lockedCleared}
        </div>
      )}

      {/* ── Over-budget warning banner ── */}
      {(() => {
        const overBudgetCats = (trip.categories ?? []).filter(
          (cat) => isOverBudget(cat.allocatedAmountLak, cat.spentAmount),
        );
        if (overBudgetCats.length === 0) return null;
        return (
          <div
            data-testid="over-budget-banner"
            className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 space-y-1.5"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-destructive shrink-0" />
              <p className="text-sm font-bold text-destructive">{t.tripDetail.categoriesOverBudget}</p>
            </div>
            <ul className="space-y-0.5 pl-6">
              {overBudgetCats.map((cat) => (
                <li key={cat.id} className="text-xs text-destructive/90 list-disc">
                  {cat.categoryName ?? t.tripDetail.deletedCategory}
                  {cat.subItem ? ` (${cat.subItem})` : ""}
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      {/* Settlement banner – shown persistently when trip is CLEARED */}
      {status === "CLEARED" && (() => {
        const direction =
          netBalance > 0 ? "RETURN" : netBalance < 0 ? "REIMBURSE" : "SETTLED";
        const colorClass =
          direction === "RETURN"
            ? "text-emerald-600 dark:text-emerald-400"
            : direction === "REIMBURSE"
            ? "text-destructive"
            : "text-muted-foreground";
        const borderBgClass =
          direction === "RETURN"
            ? "border-emerald-500/30 bg-emerald-500/5"
            : direction === "REIMBURSE"
            ? "border-destructive/30 bg-destructive/5"
            : "border-border/30 bg-muted/10";
        const badgeBgClass =
          direction === "RETURN"
            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
            : direction === "REIMBURSE"
            ? "bg-destructive/15 text-destructive"
            : "bg-muted text-muted-foreground";
        const label =
          direction === "RETURN"
            ? t.tripDetail.balanceReturn
            : direction === "REIMBURSE"
            ? t.tripDetail.balanceShortfall
            : t.tripDetail.balanceEven;
        return (
          <div
            data-testid="settlement-banner"
            className="rounded-xl border border-border bg-card p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <span className="rounded px-2 py-0.5 text-[11px] font-bold tracking-wide bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                {t.tripDetail.settlementComplete}
              </span>
              <span className="text-xs text-muted-foreground flex-1">{t.tripDetail.settlementSummary}</span>
            </div>
            <div className="rounded-lg border px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{t.tripDetail.advanceCash}</span>
                <span className="text-sm font-num font-bold tabular-nums">{formatMoney(totalAdvance)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{t.tripDetail.actualSpent}</span>
                <span className="text-sm font-num font-bold tabular-nums">{formatMoney(trip.totalSpent)}</span>
              </div>
            </div>
            <div className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 ${borderBgClass}`}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-sm font-semibold ${colorClass}`}>{label}</span>
                {direction !== "SETTLED" && (
                  <span
                    data-testid="banner-direction"
                    data-direction={direction}
                    className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${badgeBgClass}`}
                  >
                    {direction}
                  </span>
                )}
              </div>
              <span className={`text-sm font-num font-extrabold tabular-nums ${colorClass}`}>
                {formatMoney(Math.abs(netBalance))}
              </span>
            </div>
          </div>
        );
      })()}

      {/* ── 4 Summary Cards (per-currency) ── */}
      <div className="grid grid-cols-2 gap-2.5">
        {/* Card 1: ແຜນທັງໝົດ (total planned budget) */}
        <div
          data-testid="summary-card-plan"
          className="rounded-xl border border-border/60 bg-card p-3.5 flex flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Wallet className="w-3.5 h-3.5 text-primary" />
            </div>
            <p className="text-[11px] text-muted-foreground font-semibold">{t.tripDetail.totalPlan}</p>
          </div>
          <span data-testid="trip-total-lak" className="sr-only">{Math.round(trip.totalSpent)}</span>
          <CurrencyStack
            items={budgetByCurrency}
            totalLak={trip.totalBudget}
            fmtFcy={fmtFcy}
            formatMoneyCompact={formatMoneyCompact}
            testIdPrefix="card-plan"
            planCurrency={planCurEff}
            planTotal={lakToPlan(trip.totalBudget)}
          />
        </div>

        {/* Card 2: ເງິນແຮ (advance / disbursed cash) */}
        <div
          data-testid="summary-card-advance"
          className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 flex flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500/15 flex items-center justify-center shrink-0">
              <Banknote className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <p className="text-[11px] text-muted-foreground font-semibold">{t.tripDetail.reserve}</p>
          </div>
          <CurrencyStack
            items={advanceCardItems}
            totalLak={advanceCardTotalLak}
            fmtFcy={fmtFcy}
            formatMoneyCompact={formatMoneyCompact}
            testIdPrefix="card-advance"
            planCurrency={planCurEff}
            planTotal={lakToPlan(advanceCardTotalLak)}
          />
        </div>

        {/* Card 3: ໃຊ້ໄປ (total spent) */}
        <div
          data-testid="summary-card-spent"
          className="rounded-xl border border-border/60 bg-card p-3.5 flex flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Receipt className="w-3.5 h-3.5 text-primary" />
            </div>
            <p className="text-[11px] text-muted-foreground font-semibold">{t.tripDetail.spent}</p>
          </div>
          <CurrencyStack
            items={spentByCurrency}
            totalLak={trip.totalSpent}
            fmtFcy={fmtFcy}
            formatMoneyCompact={formatMoneyCompact}
            testIdPrefix="card-spent"
            planCurrency={planCurEff}
            planTotal={lakToPlan(trip.totalSpent)}
          />
          <p data-testid="spent-vs-advance" className="text-[10px] font-semibold text-muted-foreground tabular-nums">
            {t.tripDetail.percentOfReserve(spentVsAdvancePct)}
          </p>
        </div>

        {/* Card 4: ຄົງເຫຼືອ (advance − spent) */}
        <div
          data-testid="summary-card-balance"
          className={`rounded-xl border p-3.5 flex flex-col gap-2 ${balanceTotalLak >= 0 ? "border-emerald-500/25 bg-emerald-500/5" : "border-destructive/25 bg-destructive/5"}`}
        >
          <div className="flex items-center gap-2">
            <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${balanceTotalLak >= 0 ? "bg-emerald-500/15" : "bg-destructive/15"}`}>
              {balanceTotalLak >= 0
                ? <TrendingDown className="w-3.5 h-3.5 text-emerald-500" />
                : <TrendingUp className="w-3.5 h-3.5 text-destructive" />}
            </div>
            <p className="text-[11px] text-muted-foreground font-semibold">{t.tripDetail.balance}</p>
          </div>
          <CurrencyStack
            items={balanceByCurrency}
            totalLak={balanceTotalLak}
            colorize
            fmtFcy={fmtFcy}
            formatMoneyCompact={formatMoneyCompact}
            testIdPrefix="card-balance"
            planCurrency={planCurEff}
            planTotal={lakToPlan(balanceTotalLak)}
          />
        </div>
      </div>

      {/* ── Section 3: Travelers + Schedule ── */}
      {(() => {
        const fromParticipants = trip.participants && trip.participants.length > 0
          ? (trip.participants as Array<{ userId: number | null; userName: string; role: string; accommodationRate: number; levelNumber?: number | null; isExternalGuest?: boolean | null; nickName?: string | null; gender?: string | null }>)
          : null;
        const travelers = fromParticipants
          ? fromParticipants.map((p) => ({ name: p.userName, level: p.levelNumber ?? null, role: p.role, isExternal: p.isExternalGuest ?? false, nickName: p.nickName ?? null, gender: p.gender ?? null }))
          : participantNames.map((n) => ({ name: n, level: null as number | null, role: "", isExternal: false, nickName: null as string | null, gender: null as string | null }));

        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Travelers */}
            <div className="rounded-xl border border-border/50 bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">{t.tripDetail.travelers}</h3>
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-primary/15 text-primary border border-primary/30">
                  {travelers.length} {t.common.people}
                </span>
              </div>
              {travelers.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t.tripDetail.noTravelers}</p>
              ) : (
                <div className="space-y-2.5">
                  {travelers.map((trav, i) => {
                    const tName = trav.name ?? "";
                    const pd = perDiemByName.get(tName.replace(/\s*\(.*\)\s*$/, "").trim());
                    const lvColor = trav.level != null
                      ? CATEGORY_BAR_COLORS[(trav.level - 1) % CATEGORY_BAR_COLORS.length]
                      : null;
                    return (
                      <div key={i} className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center shrink-0 text-primary text-xs font-bold mt-0.5">
                          {(tName || "?").charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold truncate">{formatParticipantName({ userName: trav.name, gender: trav.gender, nickName: trav.nickName }, lang)}</span>
                            {lvColor ? (
                              <span
                                className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full border"
                                style={{ color: lvColor, borderColor: lvColor + "50", backgroundColor: lvColor + "15" }}
                              >
                                L{trav.level}
                              </span>
                            ) : trav.isExternal ? (
                              <span className="shrink-0 text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/30">
                                {t.tripDetail.externalGuest}
                              </span>
                            ) : (
                              <span className="shrink-0 text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border/40">
                                {t.status.roles.EMPLOYEE}
                              </span>
                            )}
                          </div>
                          {pd && pd.amount > 0 && (
                            <p className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">
                              {t.tripDetail.perDiemPerDay(`${fmtFcy(pd.amount / Math.max(tripDays, 1), pd.currency)}`)}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {tripHasPresident && (
                <div className="flex items-start gap-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 px-2.5 py-1.5">
                  <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-snug">
                    {t.tripDetail.presidentPerDiemNote}
                  </p>
                </div>
              )}
            </div>

            {/* Schedule */}
            <div className="rounded-xl border border-border/50 bg-card p-4 space-y-3">
              <h3 className="text-sm font-bold">{t.tripDetail.schedule}</h3>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-num font-extrabold tabular-nums leading-none">{tripDays}</span>
                <span className="text-xs text-muted-foreground font-medium">{t.tripDetail.daysUnit}</span>
                {dayOfTrip > 0 && (
                  <span className="ml-auto text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary">
                    {t.tripDetail.dayProgress(dayOfTrip, tripDays)}
                  </span>
                )}
              </div>
              {dayOfTrip > 0 && tripDays > 0 && (
                <div className="w-full h-1.5 bg-muted/40 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-500"
                    style={{ width: `${Math.min((dayOfTrip / tripDays) * 100, 100)}%` }}
                  />
                </div>
              )}
              <div className="flex items-center gap-2 text-xs">
                <CalendarDays className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <span className="font-medium tabular-nums">{fmtDate(trip.startDate)}</span>
                <span className="text-muted-foreground">→</span>
                <span className="font-medium tabular-nums">{fmtDate(trip.endDate)}</span>
              </div>
              {trip.destination && (
                <div className="flex items-center gap-2 text-xs">
                  <MapPin className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span className="font-medium truncate">{trip.destination}</span>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ── Collaborators ── */}
      {collaborators.length > 0 && (
        <div className="rounded-xl border border-border/50 bg-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users2 className="w-3.5 h-3.5 text-muted-foreground" />
              <h3 className="text-sm font-bold">{t.tripDetail.collaborators}</h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                {collaborators.length}
              </span>
              <RefreshIndicator {...collaboratorsRefresh} />
            </div>
            {canInvite && (
              <button
                type="button"
                onClick={() => setInviteDialogOpen(true)}
                className="flex items-center gap-1 text-[11px] text-primary font-semibold hover:text-primary/80 transition-colors"
              >
                <UserPlus className="w-3 h-3" />
                {t.tripDetail.invite}
              </button>
            )}
          </div>
          <div className="space-y-2">
            {collaborators.map((c: TripCollaborator) => (
              <div key={c.userId} className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {c.avatarUrl ? (
                    <img src={c.avatarUrl} alt="" className="w-6 h-6 rounded-full object-cover shrink-0" />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center shrink-0 text-primary text-[10px] font-bold">
                      {(c.userName || "?").charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span className="text-xs font-medium truncate">{c.userName}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {canInvite && c.role !== "OWNER" ? (
                    <button
                      type="button"
                      data-testid={`button-toggle-role-${c.userId}`}
                      disabled={updateCollaboratorMutation.isPending}
                      onClick={() =>
                        updateCollaboratorMutation.mutate({
                          tripId,
                          userId: c.userId,
                          body: { role: c.role === "EDITOR" ? "VIEWER" : "EDITOR" },
                        })
                      }
                      title={c.role === "EDITOR" ? t.tripDetail.changeRoleToViewer : t.tripDetail.changeRoleToEditor}
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border transition-colors disabled:opacity-50 ${
                        c.role === "EDITOR"
                          ? "bg-blue-500/10 text-blue-600 border-blue-500/30 dark:text-blue-400 hover:bg-blue-500/20"
                          : "bg-muted text-muted-foreground border-border/40 hover:bg-blue-500/10 hover:text-blue-600 hover:border-blue-500/30"
                      }`}
                    >
                      {c.role === "EDITOR" ? t.tripDetail.roleEditor : t.tripDetail.roleViewer}
                    </button>
                  ) : (
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                      c.role === "OWNER" ? "bg-primary/10 text-primary border-primary/30" :
                      c.role === "EDITOR" ? "bg-blue-500/10 text-blue-600 border-blue-500/30 dark:text-blue-400" :
                      "bg-muted text-muted-foreground border-border/40"
                    }`}>
                      {c.role === "OWNER" ? t.tripDetail.roleOwner : c.role === "EDITOR" ? t.tripDetail.roleEditor : t.tripDetail.roleViewer}
                    </span>
                  )}
                  {canInvite && c.role !== "OWNER" && (
                    <button
                      type="button"
                      onClick={() => removeCollaboratorMutation.mutate({ tripId, userId: c.userId })}
                      className="text-muted-foreground/50 hover:text-destructive transition-colors"
                      title={t.tripDetail.removeCollaborator}
                    >
                      <UserMinus className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {canInvite && collaborators.length === 0 && (
        <button
          type="button"
          onClick={() => setInviteDialogOpen(true)}
          className="w-full rounded-xl border border-dashed border-border/50 py-3 text-xs text-muted-foreground hover:border-primary/30 hover:text-primary transition-colors flex items-center justify-center gap-1.5"
        >
          <UserPlus className="w-3.5 h-3.5" />
          {t.tripDetail.inviteCollaborator}
        </button>
      )}

      {/* ── Section 4: Advance by Currency + Exchange Rates ── */}
      {(advanceByCurrency.length > 0 || tripExchangeRates.length > 0) && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-amber-500">{t.tripDetail.reserveByCurrency}</h3>
              <RefreshIndicator {...tripRefresh} />
            </div>
            <span className="text-[10px] font-semibold text-amber-500/70 uppercase tracking-wide">{t.tripDetail.cashToPrepare}</span>
          </div>
          {advanceByCurrency.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {advanceByCurrency.map(({ currency, amount, amountLak }) => {
                const rate = tripExchangeRates.find((r) => r.currency === currency)?.rate;
                return (
                  <div key={currency} className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-base font-num font-extrabold tabular-nums text-amber-400 leading-tight">
                        {fmtFcy(amount, currency)}
                      </span>
                      <span className="text-[10px] font-bold text-amber-500/70 uppercase tracking-wide">{currency}</span>
                    </div>
                    {currency !== "LAK" && (
                      <p className="text-[10px] text-amber-500/60 font-mono tabular-nums mt-0.5">
                        {amountLak > 0 ? `≈ ${formatMoneyCompact(amountLak)}` : ""}
                        {rate ? `${amountLak > 0 ? " · " : ""}1 ${currency} = ₭${rate.toLocaleString()}` : ""}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {advanceByCurrency.length > 1 && (
            <div className="pt-1 border-t border-amber-500/15">
              <div className="flex justify-between items-center text-xs">
                <span className="text-amber-500/70 font-semibold">{t.tripDetail.totalInLak}</span>
                <span className="font-num font-bold text-amber-400 tabular-nums">{formatMoneyCompact(totalAdvance)}</span>
              </div>
            </div>
          )}
          {/* Exchange rates not covered by an advance currency */}
          {(() => {
            const advCurs = new Set(advanceByCurrency.map((a) => a.currency));
            const extraRates = tripExchangeRates.filter((r) => !advCurs.has(r.currency));
            if (extraRates.length === 0) return null;
            return (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {extraRates.map((r) => (
                  <span key={r.currency} className="text-[11px] px-2.5 py-1 rounded-full bg-muted font-mono font-semibold">
                    1 {r.currency} = ₭{r.rate.toLocaleString()}
                  </span>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* ── Currency exchange summary (overseas) ── */}
      <ExchangeSummaryCard
        tripId={tripId}
        advanceByCurrency={advanceByCurrency.map((a) => ({ currency: a.currency, amount: a.amount }))}
        timeline={timeline}
        tripStartDate={trip.startDate}
      />

      {/* ── Budget / Ledger cards section header ── */}
      <div className="flex items-center gap-2 pt-1 border-t border-border/40">
        <h3 className="text-sm font-bold">{t.tripDetail.transactionSection}</h3>
        <RefreshIndicator {...tripRefresh} />
      </div>

      {/* ── Exchange Log ── */}
      {advanceCats.length > 0 && (
        <ExchangeLogCard tripId={tripId} isLocked={isLocked} canBypassLock={isSuperAdmin} />
      )}

      {/* ── Section 7: Reserve Cash Ledger ── */}
      <TripLedgerCard
        tripId={tripId}
        advanceByCurrency={advanceByCurrency.map((a) => ({ currency: a.currency, amount: a.amount }))}
        timeline={timeline}
        tripStartDate={trip.startDate}
      />

      {/* ── Spend by Category ── */}
      {trip.categories && trip.categories.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <h3 className="text-sm font-bold">{t.tripDetail.spendByCategory}</h3>
            <div className="flex items-center gap-2">
              {(currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN") && (
                <button
                  onClick={() => { setTemplateName(trip.tripName); setSaveTemplateOpen(true); }}
                  className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary font-semibold uppercase tracking-wide transition-colors"
                  title={t.tripDetail.saveAsTemplate}
                >
                  <LayoutTemplate className="w-3 h-3" />
                  {t.tripDetail.saveAsTemplate}
                </button>
              )}
              <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">{t.tripDetail.budgetSlashSpent}</span>
            </div>
          </div>
          <div className="rounded-xl border border-border/50 bg-card overflow-hidden divide-y divide-border/20">
            {(() => {
              // Group categories by name → one row each (no per-person duplicates).
              type Cat = NonNullable<typeof trip.categories>[number];
              const groups: {
                key: string; name: string; allocLak: number; spent: number;
                allocAmount: number; currency: string; mixedCurrency: boolean;
                members: Cat[]; isAC: boolean;
              }[] = [];
              const idxMap = new Map<string, number>();
              (trip.categories ?? []).forEach((cat) => {
                const key = cat.categoryName;
                let gi = idxMap.get(key);
                if (gi === undefined) {
                  gi = groups.length;
                  idxMap.set(key, gi);
                  groups.push({
                    key, name: cat.categoryName, allocLak: 0, spent: 0,
                    allocAmount: 0, currency: cat.currency, mixedCurrency: false,
                    members: [], isAC: isAdvanceCash(cat.categoryName),
                  });
                }
                const g = groups[gi];
                g.allocLak += cat.allocatedAmountLak;
                g.spent += cat.spentAmount;
                g.allocAmount += cat.allocatedAmount;
                if (g.currency !== cat.currency) g.mixedCurrency = true;
                g.members.push(cat);
              });

              // Aggregate ACTUAL spend per category by the expense's own
              // currency (daily_expenses.currency) so the summary can show the
              // real original currency as primary, not an allocation-rate guess.
              const catExpenseAgg = new Map<string, { paidByCur: Map<string, number> }>();
              (timeline ?? []).forEach((d) => d.expenses.forEach((e) => {
                const cat = trip.categories?.find((c) => c.id === e.categoryId);
                const name = cat?.categoryName;
                if (!name) return;
                let agg = catExpenseAgg.get(name);
                if (!agg) { agg = { paidByCur: new Map() }; catExpenseAgg.set(name, agg); }
                agg.paidByCur.set(e.currency, (agg.paidByCur.get(e.currency) ?? 0) + e.amountPaid);
              }));

              // Advance-cash groups are listed last but render through the same
              // generic category row as everything else, so "ຈ່າຍຈິງ" reflects
              // recorded expenses (g.spent) — never the disbursed advance amount.
              const nonAcGroups = groups.filter((g) => !g.isAC);
              const acGroups = groups.filter((g) => g.isAC);
              return [...nonAcGroups, ...acGroups].map((g, catIdx) => {
                const rawPct = g.allocLak > 0
                  ? (g.spent / g.allocLak) * 100
                  : (g.spent > 0 ? 101 : 0);
                const perc = Math.min(rawPct, 100);
                const isCatOver = rawPct > 100;
                const isCatWarn = rawPct >= 80 && !isCatOver;
                const neonColor = isCatOver ? "#EF4444" : isCatWarn ? "#F59E0B"
                  : CATEGORY_BAR_COLORS[catIdx % CATEGORY_BAR_COLORS.length];
                const remaining = g.allocLak - g.spent;
                const catN = catIdx + 1;
                const hasBreakdown = g.isAC || g.members.length > 1
                  || (g.members.length === 1 && !!g.members[0].subItem);
                const isExpanded = g.isAC ? advanceCashExpanded : expandedCatKey === g.key;
                const toggle = () => {
                  if (!hasBreakdown) return;
                  if (g.isAC) setAdvanceCashExpanded((e) => !e);
                  else setExpandedCatKey((k) => (k === g.key ? null : g.key));
                };

                return (
                  <div key={g.key}>
                    <div
                      className={`px-4 py-3.5 space-y-2.5 ${hasBreakdown ? "cursor-pointer active:bg-muted/10" : ""}`}
                      onClick={toggle}
                    >
                      {/* Name row */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: neonColor, boxShadow: `0 0 6px ${neonColor}80` }}
                          />
                          <span className="font-semibold text-[13px] truncate">{g.name}</span>
                          {g.members.length > 1 && (
                            <span className="text-[10px] text-muted-foreground shrink-0">×{g.members.length}</span>
                          )}
                          {isCatOver ? (
                            <span className="shrink-0 inline-flex items-center rounded-full bg-destructive/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-destructive border border-destructive/30">
                              {t.tripDetail.overBudgetBadge}
                            </span>
                          ) : remaining <= 0 ? (
                            <span className="shrink-0 inline-flex items-center rounded-full bg-warning/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-warning border border-warning/30">
                              {t.tripDetail.budgetExhausted}
                            </span>
                          ) : (
                            <span className="shrink-0 inline-flex items-center rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                              {t.tripDetail.budgetRemaining}
                            </span>
                          )}
                          {hasBreakdown && (
                            <span className="shrink-0 ml-auto" style={{ color: neonColor }}>
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Budget (left) vs used + remaining (right) */}
                      <div className="flex items-start justify-between gap-3">
                        {/* LEFT: total category budget */}
                        <div className="leading-tight min-w-0">
                          <span className="block text-[9px] uppercase tracking-wide text-muted-foreground/60 font-semibold">{t.tripDetail.totalBudgetLabel}</span>
                          {(!g.mixedCurrency && g.currency !== "LAK" && g.allocLak > 0) ? (
                            <>
                              <span className="font-num font-semibold tabular-nums text-[13px] block text-foreground/90" data-testid={`cat-budget-${catN}`}>
                                {fmtFcy(g.allocAmount, g.currency)} {g.currency}
                              </span>
                              <span className="text-[9px] text-muted-foreground/60 tabular-nums">≈ {formatMoneyCompact(g.allocLak)}</span>
                            </>
                          ) : (
                            <span className="font-num font-semibold tabular-nums text-[13px] text-foreground/90" data-testid={`cat-budget-${catN}`}>
                              {formatMoney(g.allocLak)}
                            </span>
                          )}
                        </div>

                        {/* RIGHT: used + remaining */}
                        <div className="text-right leading-tight shrink-0">
                          <span className="block text-[9px] uppercase tracking-wide text-muted-foreground/60 font-semibold">{t.tripDetail.spent}</span>
                          {(() => {
                            // Spent figure follows the category's PLAN currency
                            // (e.g. a USD-planned category shows USD), converting
                            // the LAK spent via the category's own plan rate so it
                            // matches the budget/remaining side.
                            if (!g.mixedCurrency && g.currency !== "LAK" && g.allocLak > 0) {
                              const spentOrig = g.spent * (g.allocAmount / g.allocLak);
                              return (
                                <>
                                  <span
                                    className="font-num font-bold tabular-nums text-sm block"
                                    style={{ color: isCatOver ? "#EF4444" : neonColor }}
                                    data-testid={`cat-spent-${catN}`}
                                  >
                                    {fmtFcy(spentOrig, g.currency)} {g.currency}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground tabular-nums">
                                    ≈ {formatMoney(g.spent)}
                                  </span>
                                </>
                              );
                            }
                            const paidByCur = catExpenseAgg.get(g.name)?.paidByCur;
                            const curs = paidByCur ? [...paidByCur.keys()] : [];
                            const onlyFcy = curs.length === 1 && curs[0] !== "LAK" ? curs[0] : null;
                            if (onlyFcy) {
                              return (
                                <>
                                  <span
                                    className="font-num font-bold tabular-nums text-sm block"
                                    style={{ color: isCatOver ? "#EF4444" : neonColor }}
                                    data-testid={`cat-spent-${catN}`}
                                  >
                                    {fmtFcy(paidByCur!.get(onlyFcy)!, onlyFcy)} {onlyFcy}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground tabular-nums">
                                    ≈ {formatMoney(g.spent)}
                                  </span>
                                </>
                              );
                            }
                            // Spent across 2+ currencies (at least one non-LAK):
                            // list each recorded currency amount so mixed-currency
                            // spend stays transparent, with the ≈ LAK total below.
                            const isMixedSpend =
                              curs.length >= 2 && curs.some((c) => c !== "LAK");
                            if (isMixedSpend) {
                              const ordered = [...paidByCur!.entries()].sort(
                                ([a], [b]) =>
                                  a === "LAK" ? 1 : b === "LAK" ? -1 : a.localeCompare(b),
                              );
                              return (
                                <>
                                  <span
                                    className="font-num font-bold tabular-nums text-[13px] block leading-snug"
                                    style={{ color: isCatOver ? "#EF4444" : neonColor }}
                                    data-testid={`cat-spent-${catN}`}
                                  >
                                    {ordered.map(([cur, amt], i) => (
                                      <span key={cur}>
                                        {i > 0 ? " + " : ""}
                                        {fmtFcy(amt, cur)}
                                      </span>
                                    ))}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground tabular-nums">
                                    ≈ {formatMoney(g.spent)}
                                  </span>
                                </>
                              );
                            }
                            return (
                              <span
                                className="font-num font-bold tabular-nums text-sm block"
                                style={{ color: isCatOver ? "#EF4444" : neonColor }}
                                data-testid={`cat-spent-${catN}`}
                              >
                                {formatMoney(g.spent)}
                              </span>
                            );
                          })()}
                          <span data-testid={`cat-remaining-${catN}`} className="block mt-0.5">
                            {(!g.mixedCurrency && g.currency !== "LAK" && g.allocLak > 0) ? (() => {
                              const rate = g.allocAmount / g.allocLak;
                              if (isCatOver) {
                                const overLak = g.spent - g.allocLak;
                                const overOrig = overLak * rate;
                                return (
                                  <span className="flex flex-col items-end leading-tight">
                                    <span className="text-destructive font-semibold text-[11px]">{t.tripDetail.overBy(`${fmtFcy(overOrig, g.currency)} ${g.currency}`)}</span>
                                    <span className="text-[9px] text-muted-foreground tabular-nums">≈ {formatMoney(overLak)}</span>
                                  </span>
                                );
                              }
                              const remainingOrig = remaining * rate;
                              return (
                                <span className="flex flex-col items-end leading-tight">
                                  <span className="text-muted-foreground text-[11px]">{t.tripDetail.remainBy(`${fmtFcy(remainingOrig, g.currency)} ${g.currency}`)}</span>
                                  <span className="text-[9px] text-muted-foreground/60 tabular-nums">≈ {formatMoney(remaining)}</span>
                                </span>
                              );
                            })() : (
                              <span className="text-[10px]">
                                {isCatOver
                                  ? <span className="text-destructive font-semibold">{t.tripDetail.overBy(formatMoney(g.spent - g.allocLak))}</span>
                                  : <span className="text-muted-foreground">{t.tripDetail.remainBy(formatMoney(remaining))}</span>}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Progress bar — always renders a visible track; fill is
                          capped at full when over budget and given a minimum
                          width when any spend exists so it never disappears. */}
                      <div className="w-full h-2.5 bg-muted/40 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${isCatOver ? "bg-destructive" : isCatWarn ? "bg-warning" : "bg-primary"}`}
                          style={{
                            width: `${isCatOver ? 100 : g.spent > 0 ? Math.max(perc, 3) : 0}%`,
                            boxShadow: g.spent > 0 ? `0 0 8px ${neonColor}60` : "none",
                          }}
                          data-testid={`cat-bar-fill-${catN}`}
                        />
                      </div>

                      {/* Explicit exhausted / remaining status + usage % */}
                      <div className="flex justify-between items-center">
                        <span
                          className="text-[10px] font-semibold"
                          data-testid={`cat-status-${catN}`}
                          style={{ color: isCatOver ? "#EF4444" : remaining <= 0 ? "#F59E0B" : undefined }}
                        >
                          {isCatOver
                            ? t.tripDetail.statusOverBudget
                            : remaining <= 0
                              ? t.tripDetail.statusExhausted
                              : t.tripDetail.statusHasRemaining}
                        </span>
                        <span className="text-[9px] text-muted-foreground/60 font-mono tabular-nums">{Math.round(rawPct)}%</span>
                      </div>
                    </div>

                    {/* Advance Cash expandable sub-category breakdown.
                        Reconciles to the row's "ຈ່າຍຈິງ" header total (g.spent):
                        the listed sub-categories' spend + ບໍ່ລະບຸໝວດໝູ່ equals the
                        sum of every advance-cash expense's amountLak, which the
                        server computes identically for g.spent. The sub-category
                        list (`/names`) includes inactive sub-categories, so spend
                        recorded against a now-inactive sub-category is shown under
                        its real name (marked ປິດໃຊ້ງານ); only spend with no
                        sub-category at all falls under ບໍ່ລະບຸໝວດໝູ່. This view is
                        identical for every access level — it never reads
                        advance-cash disbursement data. */}
                    {g.isAC && isExpanded && (() => {
                      if (isSubCatsError) {
                        return (
                          <div className="mx-4 mb-3 rounded-lg bg-destructive/5 border border-destructive/20 px-3 py-2 flex items-center justify-between gap-3">
                            <p className="text-xs text-destructive font-medium">{t.tripDetail.subCatsLoadFailed}</p>
                            <button
                              type="button"
                              onClick={() => void refetchSubCats()}
                              className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors shrink-0"
                            >
                              <RefreshCw className="w-3 h-3" />
                              {t.common.retry}
                            </button>
                          </div>
                        );
                      }
                      const knownIds = new Set(advanceCashSubCats.map((sc) => sc.id));
                      const rows = advanceCashSubCats.filter(
                        (sc) => sc.isActive || (subCatSpending.get(sc.id) ?? 0) > 0,
                      );
                      let uncategorized = (timeline ?? [])
                        .flatMap((d) => d.expenses)
                        .filter((e) => {
                          const c2 = trip.categories?.find((c) => c.id === e.categoryId);
                          return isAdvanceCash(c2?.categoryName) && !e.advanceCashSubCategoryId;
                        })
                        .reduce((s, e) => s + e.amountLak, 0);
                      subCatSpending.forEach((amt, id) => {
                        if (!knownIds.has(id)) uncategorized += amt;
                      });
                      return (
                        <div className="mx-4 mb-3 rounded-lg bg-muted/20 border border-amber-500/15 px-3 py-1.5 space-y-0.5">
                          {rows.map((sc) => {
                            const spent = subCatSpending.get(sc.id) ?? 0;
                            return (
                              <div key={sc.id} className="flex justify-between items-center py-1">
                                <span className="text-xs text-muted-foreground flex items-center gap-1.5 min-w-0">
                                  <span className="truncate">{sc.name}</span>
                                  {!sc.isActive && (
                                    <span className="shrink-0 inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground/70 border border-border">
                                      {t.tripDetail.inactive}
                                    </span>
                                  )}
                                </span>
                                <span className="text-xs font-num font-semibold tabular-nums">
                                  {spent > 0 ? formatMoney(spent) : <span className="text-muted-foreground/40">—</span>}
                                </span>
                              </div>
                            );
                          })}
                          {uncategorized > 0 && (
                            <div className="flex justify-between items-center py-1">
                              <span className="text-xs text-muted-foreground italic">{t.tripDetail.uncategorized}</span>
                              <span className="text-xs font-num font-semibold tabular-nums">{formatMoney(uncategorized)}</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Per-person / sub-item breakdown for non-advance groups */}
                    {!g.isAC && isExpanded && (
                      <div className="mx-4 mb-3 rounded-lg bg-muted/20 border border-border/30 px-3 py-1.5 space-y-0.5">
                        {g.members.map((m) => {
                          const mRemain = m.allocatedAmountLak - m.spentAmount;
                          const mRemainPos = mRemain < 0 ? 0 : mRemain;
                          // Show each person's spent / remaining in the category's
                          // PLAN currency (converted via that member's own plan rate)
                          // so foreign-planned categories stay in their currency.
                          const memberFcy =
                            !g.mixedCurrency &&
                            g.currency !== "LAK" &&
                            m.allocatedAmountLak > 0 &&
                            m.allocatedAmount > 0
                              ? m.allocatedAmount / m.allocatedAmountLak
                              : null;
                          return (
                            <div key={m.id} className="flex justify-between items-center gap-2 py-1">
                              <span className="text-xs text-muted-foreground truncate">
                                {m.subItem || m.categoryName}
                              </span>
                              {memberFcy ? (
                                <span className="text-xs font-num font-semibold tabular-nums shrink-0 text-right leading-tight">
                                  <span className="block">
                                    {fmtFcy(m.spentAmount * memberFcy, g.currency)}
                                    <span className="text-muted-foreground/50 font-normal"> / {fmtFcy(mRemainPos * memberFcy, g.currency)} {g.currency}</span>
                                  </span>
                                  <span className="text-[9px] text-muted-foreground/60 font-normal">
                                    ≈ {formatMoney(m.spentAmount)} / {formatMoney(mRemainPos)}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-xs font-num font-semibold tabular-nums shrink-0">
                                  {formatMoney(m.spentAmount)}
                                  <span className="text-muted-foreground/50 font-normal"> / {formatMoney(mRemainPos)}</span>
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* ── Timeline ── */}
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3 pt-1 border-t border-border/40">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold">{t.tripDetail.expenseList}</h3>
            <RefreshIndicator {...timelineRefresh} />
          </div>
          {canEditExpenses && (
            <button
              type="button"
              data-testid="add-expense-fab"
              onClick={() => setExpenseModalOpen(true)}
              className="flex items-center gap-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary px-2.5 py-1.5 text-xs font-semibold transition-colors"
            >
              + {t.common.add}
            </button>
          )}
        </div>

        {/* Filter bar */}
        {(timeline?.length ?? 0) > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {([
                { mode: "all", label: t.common.all },
                { mode: "category", label: t.tripDetail.filterCategory },
                { mode: "date", label: t.tripDetail.filterDate },
                { mode: "receipt", label: t.tripDetail.filterReceipt },
              ] as { mode: "all" | "category" | "date" | "receipt"; label: string }[]).map((f) => {
                const active = expFilterMode === f.mode;
                return (
                  <button
                    key={f.mode}
                    onClick={() => {
                      setExpFilterMode(f.mode);
                      if (f.mode !== "category") setExpFilterCategory(null);
                      if (f.mode !== "date") setExpFilterDay(null);
                      if (f.mode !== "receipt") setExpFilterReceipt(null);
                    }}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/50 text-muted-foreground hover:bg-muted"
                    }`}
                    data-testid={`exp-filter-${f.mode}`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Secondary chips — category options */}
            {expFilterMode === "category" && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {expenseCategoryNames.map((name) => (
                  <button
                    key={name}
                    onClick={() => setExpFilterCategory((c) => (c === name ? null : name))}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-medium border transition-colors ${
                      expFilterCategory === name
                        ? "border-primary text-primary bg-primary/10"
                        : "border-border/50 text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}

            {/* Secondary chips — day options */}
            {expFilterMode === "date" && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(timeline ?? []).map((d) => (
                  <button
                    key={d.dayNumber}
                    onClick={() => setExpFilterDay((n) => (n === d.dayNumber ? null : d.dayNumber))}
                    data-testid={`exp-filter-day-${d.dayNumber}`}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-medium border transition-colors ${
                      expFilterDay === d.dayNumber
                        ? "border-primary text-primary bg-primary/10"
                        : "border-border/50 text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    {d.dayNumber === 0 ? t.tripDetail.beforeTrip : t.tripDetail.dayChip(d.dayNumber)}
                  </button>
                ))}
              </div>
            )}

            {/* Secondary chips — receipt options */}
            {expFilterMode === "receipt" && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {([
                  { value: "with", label: t.tripDetail.withReceipt },
                  { value: "without", label: t.tripDetail.withoutReceipt },
                ] as { value: "with" | "without"; label: string }[]).map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setExpFilterReceipt((c) => (c === opt.value ? null : opt.value))}
                    data-testid={`exp-filter-receipt-${opt.value}`}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-medium border transition-colors ${
                      expFilterReceipt === opt.value
                        ? "border-primary text-primary bg-primary/10"
                        : "border-border/50 text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {timeline?.length === 0 ? (
          <div className="rounded-xl border border-border/40 bg-card py-12 text-muted-foreground text-sm text-center">
            {canEditExpenses
              ? t.tripDetail.noExpensesYet
              : t.tripDetail.noExpenses}
          </div>
        ) : displayTimeline.length === 0 ? (
          <div className="rounded-xl border border-border/40 bg-card py-12 text-muted-foreground text-sm text-center">
            {t.tripDetail.noMatchingFilter}
          </div>
        ) : (
          <div className="space-y-6">
            {displayTimeline.map((day) => {
              const dayStatus = getDayStatus(day.totalLak, day.dailyBudget);
              const remaining = day.dailyBudget - day.totalLak;
              // Show the day's foreign-currency total as primary when every
              // expense that day shares one non-LAK currency; else LAK only.
              const dayCurrencies = new Set(day.expenses.map((e) => e.currency));
              const dayOnlyFcy = dayCurrencies.size === 1 && !dayCurrencies.has("LAK")
                ? [...dayCurrencies][0]
                : null;
              const dayPaidFcy = dayOnlyFcy
                ? day.expenses.reduce((s, e) => s + e.amountPaid, 0)
                : 0;
              const statusConfig = {
                good:    { dot: "bg-emerald-500", text: "text-emerald-500", icon: <TrendingDown className="w-3 h-3" /> },
                warning: { dot: "bg-amber-500",   text: "text-amber-500",   icon: <Minus className="w-3 h-3" /> },
                over:    { dot: "bg-destructive",  text: "text-destructive", icon: <TrendingUp className="w-3 h-3" /> },
                neutral: { dot: "bg-muted-foreground", text: "text-muted-foreground", icon: <Minus className="w-3 h-3" /> },
              }[dayStatus];

              return (
                <div key={day.dayNumber} data-testid={`timeline-day-${day.dayNumber}`} className="space-y-2.5">
                  {/* Day header — sticky */}
                  <div className="flex justify-between items-center sticky top-[68px] bg-background/95 py-2 z-10 backdrop-blur-sm border-b border-border/20">
                    <div className="flex items-center gap-2">
                      {day.dayNumber === 0 ? (
                        <Badge variant="outline" className="font-bold text-xs text-muted-foreground border-muted-foreground/40">
                          {t.tripDetail.prepaidBeforeTrip}
                        </Badge>
                      ) : (
                        <>
                          {day.dailyBudget > 0 ? (
                            <span
                              className={`inline-block w-2 h-2 rounded-full shrink-0 ${statusConfig.dot}`}
                              data-testid={`day-status-dot-${day.dayNumber}`}
                            />
                          ) : (
                            <span className="inline-block w-2 h-2 rounded-full shrink-0 bg-muted-foreground/40" />
                          )}
                          <Badge variant="secondary" className="font-bold text-xs">{t.tripDetail.dayBadge(day.dayNumber)}</Badge>
                          <span className="text-[10px] text-muted-foreground">
                            {format(parseLocalDate(day.date), "dd/MM/yyyy")}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      {dayOnlyFcy ? (
                        <span className="flex flex-col items-end leading-tight">
                          <span className="font-num font-semibold tabular-nums text-foreground">
                            {fmtFcy(dayPaidFcy, dayOnlyFcy)} {dayOnlyFcy}
                          </span>
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            ≈ {formatMoney(day.totalLak)}
                          </span>
                        </span>
                      ) : (
                        <span className="font-num font-semibold tabular-nums text-foreground">
                          {formatMoney(day.totalLak)}
                        </span>
                      )}
                      {day.dayNumber !== 0 && day.dailyBudget > 0 && (
                        <span
                          className={`flex items-center gap-0.5 font-semibold tabular-nums ${statusConfig.text}`}
                          data-testid={`day-remaining-${day.dayNumber}`}
                        >
                          {statusConfig.icon}
                          {formatMoneyCompact(Math.abs(remaining))}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Day budget bar — not shown for pre-trip group */}
                  {day.dayNumber !== 0 && day.dailyBudget > 0 && (
                    <div
                      className="h-1 w-full bg-muted rounded-full overflow-hidden"
                      data-testid={`day-budget-bar-${day.dayNumber}`}
                    >
                      <div
                        data-testid={`day-budget-bar-fill-${day.dayNumber}`}
                        className={`h-full rounded-full transition-all ${
                          dayStatus === "over" ? "bg-destructive"
                          : dayStatus === "warning" ? "bg-amber-500"
                          : "bg-emerald-500"
                        }`}
                        style={{ width: `${Math.min((day.totalLak / day.dailyBudget) * 100, 100)}%` }}
                      />
                    </div>
                  )}

                  {/* Expense rows */}
                  <div className="space-y-2">
                    {day.expenses.map((exp) => {
                      const isDeletedCategory = exp.categoryId != null && !exp.categoryName;
                      const isStranded = exp.currency !== "LAK" && !tripRateSet.has(exp.currency);
                      const catDotColor = exp.categoryId != null
                        ? categoryColorMap.get(exp.categoryId)
                        : undefined;
                      const hasReceipt = exp.attachments && exp.attachments.length > 0;
                      const firstAttachment = hasReceipt ? exp.attachments[0] : null;
                      const isImageReceipt = firstAttachment?.fileType?.startsWith("image/");
                      const amountColor =
                        dayStatus === "over"
                          ? "text-destructive"
                          : dayStatus === "good"
                            ? "text-emerald-500"
                            : "";
                      return (
                        <button
                          key={exp.id}
                          type="button"
                          onClick={() => setReassignExpense(exp)}
                          className="w-full text-left p-3.5 bg-card rounded-xl border border-border/40 transition-colors hover:border-border hover:bg-muted/30 cursor-pointer active:scale-[0.99]"
                          data-testid={`expense-row-${exp.id}`}
                        >
                          <div className="flex items-start gap-3">
                            {/* Thumbnail or icon */}
                            {isImageReceipt ? (
                              <div className="shrink-0 w-9 h-9 rounded-lg overflow-hidden mt-0.5 bg-primary/10 relative">
                                <div className="absolute inset-0 flex items-center justify-center text-primary">
                                  <Receipt className="w-4 h-4" />
                                </div>
                                <img
                                  data-testid={`receipt-indicator-${exp.id}`}
                                  src={storageUrl(firstAttachment!.fileUrl)}
                                  alt={t.tripDetail.receiptAlt}
                                  className="relative w-full h-full object-cover"
                                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.opacity = "0"; }}
                                />
                              </div>
                            ) : (
                              <div className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center mt-0.5 ${
                                hasReceipt
                                  ? "bg-primary/10 text-primary"
                                  : exp.isNoBill
                                    ? "bg-warning/10 text-warning"
                                    : "bg-muted text-muted-foreground"
                              }`}>
                                {hasReceipt
                                  ? <Receipt className="w-4 h-4" data-testid={`receipt-indicator-${exp.id}`} />
                                  : exp.isNoBill
                                    ? <FileText className="w-4 h-4" />
                                    : <Banknote className="w-4 h-4" />}
                              </div>
                            )}

                            {/* Content + amounts */}
                            <div className="flex-1 min-w-0">
                              <div className="flex justify-between items-start gap-2">
                                <p className="font-medium text-sm leading-snug pr-1">{exp.description}</p>
                                <div className="text-right shrink-0">
                                  {exp.currency !== "LAK" ? (
                                    planCurEff && planCurEff !== exp.currency ? (
                                      // Third-currency expense on a foreign-base
                                      // trip (paid currency ≠ base ≠ LAK): lead
                                      // with what was ACTUALLY paid (currency +
                                      // amount) so the row reflects reality, with
                                      // the base-currency and kip equivalents as
                                      // small secondary lines for reconciliation.
                                      <>
                                        <p data-testid={`expense-amount-paid-${exp.id}`} className={`font-num font-bold text-sm tabular-nums leading-tight ${amountColor}`}>
                                          {fmtFcy(exp.amountPaid, exp.currency)} {exp.currency}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                                          ≈ {fmtFcy(lakToPlan(exp.amountLak), planCurEff)} {planCurEff}
                                        </p>
                                        <p data-testid={`expense-amount-lak-${exp.id}`} className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                                          ≈ {formatMoney(exp.amountLak)}
                                        </p>
                                      </>
                                    ) : (
                                      <>
                                        <p className={`font-num font-bold text-sm tabular-nums leading-tight ${amountColor}`}>
                                          {fmtFcy(exp.amountPaid, exp.currency)} {exp.currency}
                                        </p>
                                        <p data-testid={`expense-amount-lak-${exp.id}`} className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                                          ≈ {formatMoney(exp.amountLak)}
                                        </p>
                                      </>
                                    )
                                  ) : planCurEff ? (
                                    // Trip is planned in a foreign currency: show the LAK
                                    // amount converted to that base currency (headline)
                                    // with the kip equivalent below, so the row matches
                                    // the totals instead of showing kip only.
                                    <>
                                      <p className={`font-num font-bold text-sm tabular-nums leading-tight ${amountColor}`}>
                                        {fmtFcy(lakToPlan(exp.amountLak), planCurEff)} {planCurEff}
                                      </p>
                                      <p data-testid={`expense-amount-lak-${exp.id}`} className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                                        ≈ {formatMoney(exp.amountLak)}
                                      </p>
                                    </>
                                  ) : (
                                    <p data-testid={`expense-amount-lak-${exp.id}`} className={`font-num font-bold text-sm tabular-nums leading-tight ${amountColor}`}>
                                      {formatMoney(exp.amountLak)}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                {catDotColor && (
                                  <span
                                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${catDotColor}`}
                                    data-testid={`expense-cat-dot-${exp.id}`}
                                  />
                                )}
                                <Badge
                                  variant={isDeletedCategory ? "destructive" : "outline"}
                                  className="text-[10px] px-1.5 py-0"
                                >
                                  {categoryLabel(exp.categoryId, exp.categoryName, lang)}
                                </Badge>
                                {exp.categoryId != null && overBudgetCategoryIds.has(exp.categoryId) && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 border-destructive/40 text-destructive bg-destructive/10"
                                    data-testid={`expense-over-budget-badge-${exp.id}`}
                                  >
                                    {t.tripDetail.overBudgetBadge}
                                  </Badge>
                                )}
                                {isStranded && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-500 bg-amber-500/10 flex items-center gap-1"
                                    data-testid={`expense-stranded-rate-badge-${exp.id}`}
                                  >
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    {t.tripDetail.strandedRateBadge}
                                  </Badge>
                                )}
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] px-1.5 py-0 ${
                                    hasReceipt
                                      ? "border-emerald-500/40 text-emerald-500 bg-emerald-500/10"
                                      : "border-warning/20 text-warning bg-warning/10"
                                  }`}
                                  data-testid={`expense-receipt-badge-${exp.id}`}
                                >
                                  {hasReceipt ? t.tripDetail.withReceipt : t.tripDetail.withoutReceipt}
                                </Badge>
                                {exp.isAutoGenerated && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-500 flex items-center gap-1"
                                    data-testid={`expense-auto-badge-${exp.id}`}
                                  >
                                    <Lock className="w-2.5 h-2.5" /> {t.tripDetail.autoGenerated}
                                  </Badge>
                                )}
                                {exp.advanceCashSubCategoryId != null && subCatMap.get(exp.advanceCashSubCategoryId) && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 border-amber-500/30 text-amber-500"
                                  >
                                    {subCatMap.get(exp.advanceCashSubCategoryId)}
                                  </Badge>
                                )}
                                {exp.roomType === "shared" && exp.roomOccupants && exp.roomOccupants.length > 0 && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 border-blue-500/30 text-blue-400"
                                  >
                                    {t.tripDetail.sharedRoom(exp.roomOccupants.length)}
                                  </Badge>
                                )}
                                {exp.roomType === "single" && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] px-1.5 py-0 border-purple-500/30 text-purple-400"
                                  >
                                    {t.tripDetail.singleRoom}
                                  </Badge>
                                )}
                                {(exp as { recordedByUser?: { userId: number; name: string | null; avatarUrl?: string | null } | null }).recordedByUser ? (
                                  <span className="flex items-center gap-1 text-[10px] text-muted-foreground/70">
                                    {(exp as { recordedByUser?: { userId: number; name: string | null; avatarUrl?: string | null } | null }).recordedByUser!.avatarUrl ? (
                                      <img src={(exp as { recordedByUser?: { userId: number; name: string | null; avatarUrl?: string | null } | null }).recordedByUser!.avatarUrl!} alt="" className="w-3.5 h-3.5 rounded-full object-cover" />
                                    ) : (
                                      <Shield className="w-2.5 h-2.5" />
                                    )}
                                    {(exp as { recordedByUser?: { userId: number; name: string | null; avatarUrl?: string | null } | null }).recordedByUser!.name ?? exp.recordedBy}
                                  </span>
                                ) : exp.recordedBy ? (
                                  <span className="text-[10px] text-muted-foreground/70">
                                    {t.tripDetail.recordedBy(exp.recordedBy)}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Status History ── */}
      {(isOwner || isManager || isFinance) && (isHistoryError || statusHistory.length > 0 || isHistorySuccess) && (
        <div data-testid="trip-status-history" className="rounded-xl border border-border/50 bg-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
            <h3 className="text-sm font-bold">{t.tripDetail.statusHistory}</h3>
            <div className="ml-auto flex items-center gap-1.5">
              <RefreshIndicator {...historyRefresh} />
            </div>
          </div>
          {isHistoryError && (
            <div role="alert" data-testid="history-error" className="flex items-center justify-between gap-3 rounded-lg bg-destructive/5 border border-destructive/20 px-3 py-2">
              <p className="text-xs text-destructive font-medium">{t.tripDetail.statusHistoryLoadFailed}</p>
              <button
                type="button"
                data-testid="history-retry-button"
                onClick={() => void refetchHistory()}
                disabled={isHistoryFetching}
                className="flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60 shrink-0"
              >
                {isHistoryFetching ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                {t.common.retry}
              </button>
            </div>
          )}
          <div className="space-y-0 divide-y divide-border/20">
            {(statusHistory.length === 0 && isHistorySuccess && trip
              ? // Legacy trips created before initial-status rows were recorded
                // have no history rows; synthesize the creation event from the
                // trip row (mirrors the PDF report behavior).
                [{
                  id: -1,
                  tripId: trip.id,
                  fromStatus: trip.status,
                  toStatus: trip.status,
                  changedById: trip.ownerId,
                  changedByName: trip.ownerName ?? "",
                  note: null,
                  createdAt: trip.createdAt,
                } satisfies TripStatusHistoryItem]
              : statusHistory
                  .slice()
                  .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
            ).map((item, idx, arr) => {
              const statusLabels = t.status.badge;
              const statusColors: Record<string, string> = {
                DRAFT:     "text-muted-foreground",
                ACTIVE:    "text-blue-500",
                SUBMITTED: "text-orange-500",
                APPROVED:  "text-yellow-500",
                CLEARED:   "text-emerald-500",
                REJECTED:  "text-destructive",
              };
              const fromLabel = statusLabels[item.fromStatus] ?? item.fromStatus;
              const toLabel   = statusLabels[item.toStatus]   ?? item.toStatus;
              const fromColor = statusColors[item.fromStatus] ?? "text-muted-foreground";
              const toColor   = statusColors[item.toStatus]   ?? "text-muted-foreground";
              const formattedDate = (() => {
                try { return format(new Date(item.createdAt), "dd/MM/yyyy HH:mm"); }
                catch { return item.createdAt; }
              })();
              return (
                <div key={item.id} data-testid={`history-item-${item.id}`} className={`py-3 first:pt-0 last:pb-0 space-y-1.5 rounded-sm${idx === arr.length - 1 ? " animate-status-entry-in" : ""}`}>
                  {item.fromStatus === item.toStatus ? (
                    // fromStatus === toStatus is the creation-row convention
                    // (initial status recorded when the trip was created).
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-xs font-bold ${toColor}`}>{t.tripDetail.planCreated(toLabel)}</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-xs font-semibold ${fromColor}`}>{fromLabel}</span>
                      <ArrowRight className="w-3 h-3 text-muted-foreground/50 shrink-0" />
                      <span className={`text-xs font-bold ${toColor}`}>{toLabel}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
                    <span className="font-medium text-foreground/70">{item.changedByName}</span>
                    <span>·</span>
                    <span>{formattedDate}</span>
                  </div>
                  {item.note && (
                    <div className="rounded-lg bg-destructive/8 border border-destructive/20 px-3 py-2 mt-1">
                      <p className="text-[11px] text-muted-foreground leading-snug">{item.note}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Invite Collaborator Dialog ── */}
      <Dialog open={inviteDialogOpen} onOpenChange={(o) => { setInviteDialogOpen(o); if (!o) { setInviteUserId(null); setInviteSearch(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="w-4 h-4" />
              {t.tripDetail.inviteCollaborator}
            </DialogTitle>
            <DialogDescription>
              {t.tripDetail.inviteDialogDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
              <Input
                value={inviteSearch}
                onChange={(e) => setInviteSearch(e.target.value)}
                placeholder={t.tripDetail.searchEmployee}
                className="pl-8"
                data-testid="input-invite-search"
              />
            </div>
            <Select
              value={inviteUserId != null ? String(inviteUserId) : undefined}
              onValueChange={(v) => setInviteUserId(Number(v))}
            >
              <SelectTrigger>
                <SelectValue placeholder={t.tripDetail.selectEmployee} />
              </SelectTrigger>
              <SelectContent>
                {invitableEmployees.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground text-center">
                    {inviteSearch.trim() ? t.tripDetail.noEmployeesMatch : t.tripDetail.noEmployeesToInvite}
                  </div>
                ) : (
                  invitableEmployees.map((e) => (
                    <SelectItem key={e.id} value={String(e.id)}>
                      {e.fullName}
                      {e.employeeCode ? ` (${e.employeeCode})` : ""}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            {inviteUserId && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setInviteRole("EDITOR")}
                  className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${inviteRole === "EDITOR" ? "bg-blue-500/10 text-blue-600 border-blue-500/40 dark:text-blue-400" : "border-border/40 text-muted-foreground hover:bg-muted/30"}`}
                >
                  <Shield className="w-3 h-3 inline mr-1" />
                  {t.tripDetail.roleEditor}
                </button>
                <button
                  type="button"
                  onClick={() => setInviteRole("VIEWER")}
                  className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${inviteRole === "VIEWER" ? "bg-muted text-foreground border-border" : "border-border/40 text-muted-foreground hover:bg-muted/30"}`}
                >
                  {t.tripDetail.roleViewer}
                </button>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setInviteDialogOpen(false)} disabled={addCollaboratorMutation.isPending}>
              {t.common.cancel}
            </Button>
            <Button
              disabled={!inviteUserId || addCollaboratorMutation.isPending}
              onClick={() => {
                if (!inviteUserId) return;
                addCollaboratorMutation.mutate({ tripId, body: { userId: inviteUserId, role: inviteRole } });
              }}
            >
              {addCollaboratorMutation.isPending ? (
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-1" />
              ) : (
                <UserPlus className="w-4 h-4 mr-1.5" />
              )}
              {t.tripDetail.invite}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Modals ── */}
      {canEditExpenses && (
        <ExpenseEntryModal
          trip={trip}
          open={expenseModalOpen}
          onOpenChange={setExpenseModalOpen}
        />
      )}
      <EditExpenseModal
        trip={trip}
        expense={reassignExpense}
        canDeleteAuto={canManageAll || isFinance}
        readOnly={!canEditExpenses}
        open={reassignExpense !== null}
        onOpenChange={(o) => {
          if (!o) setReassignExpense(null);
        }}
      />

      {/* ── Settlement / Clearing Dialog ── */}
      <Dialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
        <DialogContent className="sm:max-w-md" data-testid="clear-trip-dialog">
          <DialogHeader>
            <DialogTitle>{t.tripDetail.clearTripTitle}</DialogTitle>
            <DialogDescription>
              {t.tripDetail.clearDialogDescPrefix}<span className="font-semibold text-foreground">{t.tripDetail.paymentMethod}</span>{t.tripDetail.clearDialogDescSuffix}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground">
                {t.tripDetail.paymentMethod}
              </label>
              <Select
                value={clearPaymentMethod}
                onValueChange={(v) => {
                  setClearPaymentMethod(
                    v as "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION",
                  );
                  setClearError(null);
                }}
              >
                <SelectTrigger data-testid="select-payment-method" className="w-full">
                  <SelectValue placeholder={t.tripDetail.selectPaymentMethodPlaceholder} />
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
                <label className="text-xs font-semibold text-muted-foreground">
                  {t.tripDetail.bankReferenceLabel}
                </label>
                <Input
                  data-testid="clear-bank-reference-input"
                  placeholder={t.tripDetail.bankReferencePlaceholder}
                  value={clearBankReference}
                  onChange={(e) => {
                    setClearBankReference(e.target.value);
                    setClearError(null);
                  }}
                />
              </div>
            )}

            {clearPaymentMethod === "SALARY_DEDUCTION" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">
                  {t.tripDetail.salaryDeductionNoteLabel}
                </label>
                <Textarea
                  data-testid="clear-payment-note-input"
                  placeholder={t.tripDetail.salaryDeductionPlaceholder}
                  className="min-h-[80px]"
                  value={clearPaymentNote}
                  onChange={(e) => {
                    setClearPaymentNote(e.target.value);
                    setClearError(null);
                  }}
                />
              </div>
            )}

            {netBalance === 0 ? (
              <p
                data-testid="clear-zero-note"
                className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
              >
                {t.tripDetail.cashExactNote}
              </p>
            ) : (
              clearPaymentMethod !== "BANK_TRANSFER" &&
              clearPaymentMethod !== "SALARY_DEDUCTION" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    {t.tripDetail.referenceOrNoteLabel}
                  </label>
                  <Input
                    data-testid="clear-reference-input"
                    placeholder={t.tripDetail.referenceOrNotePlaceholder}
                    value={clearBankReference}
                    onChange={(e) => {
                      setClearBankReference(e.target.value);
                      setClearError(null);
                    }}
                  />
                </div>
              )
            )}

            {clearError && (
              <p
                data-testid="clear-error"
                className="text-xs font-semibold text-destructive"
              >
                {clearError}
              </p>
            )}
          </div>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setClearDialogOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              data-testid="btn-confirm-clear"
              className="flex-1"
              onClick={confirmClear}
              disabled={isPending}
            >
              <Banknote className="w-4 h-4 mr-1.5" />
              {t.tripDetail.confirmClear}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Rejection Note Dialog ── */}
      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.tripDetail.rejectDialogTitle}</DialogTitle>
            <DialogDescription>
              {t.tripDetail.rejectDialogDescPrefix}<span className="font-semibold text-foreground">{t.tripDetail.rejectionReason}</span>{t.tripDetail.rejectDialogDescSuffix}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            data-testid="rejection-note-input"
            placeholder={t.tripDetail.rejectionNotePlaceholder}
            className="min-h-[100px]"
            value={rejectionNoteInput}
            onChange={(e) => setRejectionNoteInput(e.target.value)}
            autoFocus
          />
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setRejectDialogOpen(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              data-testid="btn-confirm-reject"
              variant="destructive"
              className="flex-1"
              onClick={confirmReject}
              disabled={isPending || rejectionNoteInput.trim() === ""}
            >
              <XCircle className="w-4 h-4 mr-1.5" />
              {t.tripDetail.confirmReject}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Summary & Submit Dialog ── */}
      <Dialog open={summarySubmitOpen} onOpenChange={setSummarySubmitOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="w-4 h-4" />
              {t.tripDetail.tripSummaryTitle}
            </DialogTitle>
            <DialogDescription>
              {t.tripDetail.summaryDialogDesc}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 py-1">
            {/* Total spend */}
            <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3.5 py-2.5">
              <span className="text-sm text-muted-foreground">{t.tripDetail.totalSpentLabel}</span>
              <span className="text-sm font-num font-extrabold tabular-nums">
                {formatMoney(trip.totalSpent)}
              </span>
            </div>

            {/* Advance vs actual */}
            <div className="rounded-lg border px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{t.tripDetail.advanceCash}</span>
                <span className="text-sm font-num font-bold tabular-nums">
                  {formatMoney(totalAdvance)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{t.tripDetail.actualSpent}</span>
                <span className="text-sm font-num font-bold tabular-nums">
                  {formatMoney(trip.totalSpent)}
                </span>
              </div>
            </div>

            {/* Balance / shortfall */}
            <BalanceDirectionBanner netBalance={netBalance} />
          </div>

          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setSummarySubmitOpen(false)}
              disabled={isPending}
            >
              {t.common.cancel}
            </Button>
            <Button
              data-testid="btn-confirm-summary-submit"
              className="flex-1 bg-[#CCFF00] text-black hover:bg-[#bdee00]"
              onClick={confirmSummarySubmit}
              disabled={isPending}
            >
              <SendHorizonal className="w-4 h-4 mr-1.5" />
              {t.tripDetail.confirmSummarySubmit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirm Dialog ── */}
      <AlertDialog open={deleteConfirm} onOpenChange={setDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.tripDetail.deleteTripTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.tripDetail.deleteTripDescPrefix}<span className="font-semibold text-foreground">{trip.tripName}</span>{t.tripDetail.deleteTripDescSuffix}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDeleteConfirmed}
              disabled={deleteMutation.isPending}
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              {t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Save as Template Dialog ── */}
      <Dialog open={saveTemplateOpen} onOpenChange={setSaveTemplateOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.tripDetail.saveAsTemplate}</DialogTitle>
            <DialogDescription>
              {t.tripDetail.saveTemplateDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              placeholder={t.tripDetail.templateNamePlaceholder}
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && templateName.trim()) handleSaveAsTemplate(); }}
              maxLength={100}
              autoFocus
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setSaveTemplateOpen(false)} disabled={templateSaving}>
              {t.common.cancel}
            </Button>
            <Button onClick={handleSaveAsTemplate} disabled={!templateName.trim() || templateSaving}>
              {templateSaving ? (
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-1" />
              ) : (
                <LayoutTemplate className="w-4 h-4 mr-1" />
              )}
              {t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
