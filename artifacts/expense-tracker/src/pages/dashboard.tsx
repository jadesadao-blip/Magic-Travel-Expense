import React, { useState } from "react";
import { useUser } from "@clerk/react";
import { useQuery } from "@tanstack/react-query";
import { useGetDashboard, getGetDashboardQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey, useListTrips, getListTripsQueryKey, customFetch, type Trip } from "@workspace/api-client-react";
import { format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import { Link } from "wouter";
import { Plus, Plane, MapPin, Calendar, TrendingUp, Clock, Wallet, AlertTriangle, CheckCircle, Banknote, BarChart3, ChevronRight, Crown, Users, RefreshCw, Search } from "lucide-react";
import TripPeopleRow from "@/components/TripPeopleRow";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import CreateTripModal from "@/components/CreateTripModal";
import {
  BarChart, Bar, XAxis, Tooltip as ReTooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from "recharts";
import { useI18n } from "@/i18n";
import { localizeDestination } from "@/constants/destinations";
import { buildCurrencyRates } from "@/lib/exchangeRates";
import { fmtLedgerCurrency } from "@/lib/tripLedger";

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(val)
    .replace("LAK", "₭");

const HONORIFICS = new Set(["mr", "mrs", "ms", "miss", "dr", "prof", "asst", "assoc"]);

function skipHonorific(parts: string[]): string[] {
  if (parts.length > 1 && HONORIFICS.has(parts[0].replace(/\.$/, "").toLowerCase())) {
    return parts.slice(1);
  }
  return parts;
}

function getInitials(name: string) {
  const parts = skipHonorific(name.trim().split(/\s+/));
  return parts
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const CHART_COLORS = [
  "#E5FF00", "#3B82F6", "#8B5CF6", "#10B981",
  "#F59E0B", "#EF4444", "#06B6D4", "#F97316",
];

type PersonalAnalytics = {
  ytdTotal: number;
  monthly: { month: number; total: number }[];
  categories: { categoryName: string; total: number; pct: number }[];
};

type CompanyAnalytics = {
  companyTotal: number;
  topTravelers: { userId: number; fullName: string; total: number }[];
  categories: { categoryName: string; total: number; pct: number }[];
};

function ChartTooltip({ active, payload, label }: {
  active?: boolean;
  payload?: Array<{ value: number; color?: string }>;
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-2 text-xs shadow-xl">
      {label !== undefined && <p className="text-muted-foreground mb-1">{label}</p>}
      {payload.map((p, i) => (
        <p key={i} className="font-num font-bold" style={{ color: p.color ?? "#E5FF00" }}>
          {new Intl.NumberFormat("en-LA", { style: "currency", currency: "LAK", maximumFractionDigits: 0 }).format(p.value).replace("LAK", "₭")}
        </p>
      ))}
    </div>
  );
}

type TripFilterStatus = "all" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "CLEARED";

const FILTER_TABS: { key: "all" | "active" | "submitted" | "approved" | "cleared"; value: TripFilterStatus }[] = [
  { key: "all", value: "all" },
  { key: "active", value: "ACTIVE" },
  { key: "submitted", value: "SUBMITTED" },
  { key: "approved", value: "APPROVED" },
  { key: "cleared", value: "CLEARED" },
];

const STATUS_BADGE_CLS: Record<string, string> = {
  DRAFT:     "bg-muted/70 text-muted-foreground border-muted-foreground/30",
  ACTIVE:    "bg-blue-500/10 text-blue-600 border-blue-500/40",
  SUBMITTED: "bg-orange-500/10 text-orange-600 border-orange-500/40",
  APPROVED:  "bg-yellow-400/10 text-yellow-600 border-yellow-400/50",
  CLEARED:   "bg-emerald-500/10 text-emerald-600 border-emerald-500/40",
  REJECTED:  "bg-destructive/10 text-destructive border-destructive/40",
};

function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const cls = STATUS_BADGE_CLS[status];
  const label = t.status.badge[status];
  if (cls && label) {
    return <Badge className={`text-[10px] px-2 py-0.5 font-medium shrink-0 border ${cls}`}>{label}</Badge>;
  }
  return <Badge variant="secondary" className="text-[10px] shrink-0">{status}</Badge>;
}

export default function Dashboard() {
  const { data: summary, isLoading: summaryLoading, isError: summaryError, isFetching: summaryFetching, refetch: refetchSummary } = useGetDashboard({
    query: { queryKey: getGetDashboardQueryKey() },
  });
  const { data: user } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  const { data: tripsPage, isLoading: tripsLoading } = useListTrips(undefined, {
    query: { queryKey: getListTripsQueryKey() },
  });
  const { user: clerkUser } = useUser();
  const { t, lang } = useI18n();

  const isExec = user?.role === "PRESIDENT" || user?.role === "ADMIN";

  const {
    data: personalAnalytics,
    isError: isPersonalAnalyticsError,
    isFetching: isPersonalAnalyticsFetching,
    refetch: refetchPersonalAnalytics,
  } = useQuery<PersonalAnalytics>({
    queryKey: ["/api/analytics/personal"],
    queryFn: () => customFetch<PersonalAnalytics>("/api/analytics/personal"),
    staleTime: 3 * 60 * 1000,
    retry: false,
  });

  const {
    data: companyAnalytics,
    isError: isCompanyAnalyticsError,
    isFetching: isCompanyAnalyticsFetching,
    refetch: refetchCompanyAnalytics,
  } = useQuery<CompanyAnalytics>({
    queryKey: ["/api/analytics/company"],
    queryFn: () => customFetch<CompanyAnalytics>("/api/analytics/company"),
    enabled: isExec,
    staleTime: 3 * 60 * 1000,
    retry: false,
  });

  const [tab, setTab] = useState<TripFilterStatus>("all");
  const [searchQ, setSearchQ] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const isLoading = summaryLoading || tripsLoading;

  if (isLoading) {
    return (
      <div className="space-y-5 pb-24">
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-3">
            <Skeleton className="w-12 h-12 rounded-full" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
          <Skeleton className="w-10 h-10 rounded-full" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (summaryError || !summary) {
    return (
      <div role="alert" data-testid="dashboard-error" className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-4">
        <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
          <AlertTriangle className="w-6 h-6 text-destructive" />
        </div>
        <div className="space-y-1">
          <p className="font-semibold">{t.dashboard.loadError}</p>
          <p className="text-sm text-muted-foreground">{t.dashboard.loadErrorHint}</p>
        </div>
        <button
          data-testid="dashboard-retry-button"
          onClick={() => refetchSummary()}
          disabled={summaryFetching}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {summaryFetching ? t.common.loading : t.common.retry}
        </button>
      </div>
    );
  }

  const avatarUrl = user?.avatarUrl ? `/api/me/avatar` : (clerkUser?.imageUrl ?? null);
  const initials = getInitials(user?.fullName || "U");
  const greeting = user?.fullName
    ? skipHonorific(user.fullName.trim().split(/\s+/))[0] ?? t.dashboard.fallbackName
    : t.dashboard.fallbackName;
  const roleLabel = user?.role === "PRESIDENT" ? t.dashboard.roleLabels.PRESIDENT : user?.role === "FINANCE" ? t.dashboard.roleLabels.FINANCE : user?.role === "ADMIN" ? t.dashboard.roleLabels.ADMIN : t.dashboard.roleLabels.EMPLOYEE;
  const subtitle = [roleLabel, user?.department].filter(Boolean).join(" · ");

  const isManager = user?.role === "PRESIDENT" || user?.role === "ADMIN";
  const isFinance = user?.role === "FINANCE" || user?.role === "ADMIN";
  const canApprove = isManager || isFinance;

  const allTrips: Trip[] = tripsPage?.data ?? [];

  // Amounts awaiting settlement, split per currency. Each APPROVED trip's
  // total (stored in LAK) is converted back to its own base currency using the
  // trip's configured exchange rates. Trips whose base-currency rate can't be
  // resolved stay in LAK so we never mislabel an amount.
  const pendingByCurrency = (() => {
    const map = new Map<string, number>();
    for (const t of allTrips) {
      if (t.status !== "APPROVED") continue;
      const lak = t.totalBudget ?? 0;
      const cur = t.baseCurrency || "LAK";
      const rate =
        cur === "LAK"
          ? 1
          : buildCurrencyRates(t.exchangeRates ?? [], []).get(cur);
      if (rate && rate > 0) {
        map.set(cur, (map.get(cur) ?? 0) + lak / rate);
      } else {
        map.set("LAK", (map.get("LAK") ?? 0) + lak);
      }
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => (a.currency === "LAK" ? 1 : b.currency === "LAK" ? -1 : a.currency.localeCompare(b.currency)));
  })();

  const pendingApprovalTrips = allTrips.filter((t) => t.status === "SUBMITTED");
  const pendingClearTrips = allTrips.filter((t) => t.status === "APPROVED");

  const pendingCount =
    summary.statusBreakdown?.find((s) => s.status === "SUBMITTED")?.count ?? 0;

  const tripQ = searchQ.trim().toLowerCase();
  const filteredTrips = allTrips.filter((t) => {
    if (tab !== "all" && t.status !== tab) return false;
    if (!tripQ) return true;
    const leader = t.participants?.find((p) => p.role === "LEADER");
    return [t.tripName, t.destination, t.projectCode, t.ownerName, leader?.userName]
      .some((v) => (v ?? "").toLowerCase().includes(tripQ));
  });

  // ── Action Center ─────────────────────────────────────────────────────────
  const rejectedTrips = allTrips.filter((t) => t.status === "REJECTED");
  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-5 pb-24 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* ── Header ── */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-3">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={user?.fullName}
              className="w-12 h-12 rounded-full object-cover border border-border shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
              <span className="text-sm font-bold text-primary">{initials}</span>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground leading-none mb-1">{t.dashboard.greeting}</p>
            <h2 className="text-base font-bold leading-none truncate">{greeting}</h2>
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
        </div>

      </div>


      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="w-full rounded-xl bg-primary p-3 md:p-5 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-1.5">
            <Wallet className="w-3 h-3 md:w-4 md:h-4 text-black/70 shrink-0" />
            <span className="text-[10px] md:text-xs font-semibold text-black/70 uppercase tracking-wide truncate">
              {t.dashboard.cardPendingClear}
            </span>
          </div>
          <div className="text-sm md:text-xl font-num font-bold tabular-nums text-black leading-none">
            {pendingByCurrency.length === 0 ? (
              <span className="block truncate">{fmtLedgerCurrency(0, "LAK")}</span>
            ) : (
              <div className="flex flex-col gap-0.5">
                {pendingByCurrency.map((p) => (
                  <span key={p.currency} className="block truncate">
                    {fmtLedgerCurrency(p.amount, p.currency)}
                  </span>
                ))}
              </div>
            )}
          </div>
          <p className="text-[10px] md:text-sm text-black/60 leading-tight truncate">{t.dashboard.cardPendingClearSub}</p>
        </div>

        <div className="w-full rounded-xl bg-card border border-border p-3 md:p-5 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-1.5">
            <Plane className="w-3 h-3 md:w-4 md:h-4 text-success shrink-0" />
            <span className="text-[10px] md:text-xs font-semibold text-muted-foreground uppercase tracking-wide truncate">
              {t.dashboard.cardActive}
            </span>
          </div>
          <div className="text-base md:text-xl font-num font-bold tabular-nums text-foreground leading-none">
            {summary.activeTrips}
          </div>
          <p className="text-[10px] md:text-sm text-muted-foreground leading-tight">{t.dashboard.cardActiveSub}</p>
        </div>

        <div className="w-full rounded-xl bg-card border border-border p-3 md:p-5 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 md:w-4 md:h-4 text-warning shrink-0" />
            <span className="text-[10px] md:text-xs font-semibold text-muted-foreground uppercase tracking-wide truncate">
              {t.dashboard.cardPendingApproval}
            </span>
          </div>
          <div className="text-base md:text-xl font-num font-bold tabular-nums text-foreground leading-none">
            {pendingCount}
          </div>
          <p className="text-[10px] md:text-sm text-muted-foreground leading-tight">{t.dashboard.cardPendingApprovalSub}</p>
        </div>
      </div>

      {(summary.tripsWithOverBudget ?? 0) > 0 && (
        <Link href="/trips?overBudget=1">
          <div className="rounded-xl bg-destructive/10 border border-destructive/30 p-3 md:p-5 flex flex-col gap-2 md:gap-3 hover:border-destructive/60 transition-colors cursor-pointer">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="w-3 h-3 md:w-4 md:h-4 text-destructive shrink-0" />
                <span className="text-[10px] md:text-xs font-semibold text-destructive uppercase tracking-wide truncate">
                  {t.dashboard.overBudget}
                </span>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-destructive/60 shrink-0" />
            </div>
            <div className="text-base md:text-xl font-num font-bold tabular-nums text-destructive leading-none">
              {summary.tripsWithOverBudget}
            </div>
            <p className="text-[10px] md:text-sm text-destructive/70 leading-tight">{t.dashboard.overBudgetSub}</p>
          </div>
        </Link>
      )}

      {/* ── Action Center: Rejected Trips ── */}
      {rejectedTrips.length > 0 && (
        <div className="rounded-xl border border-red-500/50 bg-red-500/8 p-4 flex items-start gap-3">
          <div className="w-8 h-8 rounded-full bg-red-500/15 flex items-center justify-center shrink-0 mt-0.5">
            <AlertTriangle className="w-4 h-4 text-red-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-red-400 leading-tight">
              {t.dashboard.rejectedHeading(rejectedTrips.length)}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 mb-3">
              {t.dashboard.rejectedSub}
            </p>
            <div className="space-y-2">
              {rejectedTrips.map((trip) => (
                <Link key={trip.id} href={`/trips/${trip.id}`}>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-red-500/8 border border-red-500/25 px-3 py-2 hover:border-red-500/50 transition-all cursor-pointer">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate">{trip.tripName}</p>
                      {trip.destination && (
                        <p className="text-[10px] text-muted-foreground truncate">{localizeDestination(trip.destination, lang)}</p>
                      )}
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Approval Queue (Manager / Finance only) ── */}
      {canApprove && pendingApprovalTrips.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-warning shrink-0" />
            <h3 className="text-sm font-bold tracking-tight">{t.dashboard.approvalQueue}</h3>
            <span className="text-[10px] font-semibold bg-warning/15 text-warning px-2 py-0.5 rounded-full">{pendingApprovalTrips.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingApprovalTrips.map((trip) => (
              <Link key={trip.id} href={`/trips/${trip.id}`}>
                <div className="rounded-xl bg-warning/5 border border-warning/30 p-4 hover:border-warning/60 transition-all cursor-pointer">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{trip.tripName}</p>
                      <p className="text-xs text-muted-foreground truncate">{trip.ownerName}</p>
                    </div>
                    <StatusBadge status={trip.status} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{format(parseLocalDate(trip.startDate), "dd MMM")} → {format(parseLocalDate(trip.endDate), "dd MMM yyyy")}</span>
                    <span className="font-num font-bold text-foreground">{formatMoney(trip.totalBudget ?? 0)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ── Clearance Queue (Finance only) ── */}
      {isFinance && pendingClearTrips.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4 text-blue-500 shrink-0" />
            <h3 className="text-sm font-bold tracking-tight">{t.dashboard.clearanceQueue}</h3>
            <span className="text-[10px] font-semibold bg-blue-500/15 text-blue-500 px-2 py-0.5 rounded-full">{pendingClearTrips.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingClearTrips.map((trip) => (
              <Link key={trip.id} href={`/trips/${trip.id}`}>
                <div className="rounded-xl bg-blue-500/5 border border-blue-500/30 p-4 hover:border-blue-500/60 transition-all cursor-pointer">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{trip.tripName}</p>
                      <p className="text-xs text-muted-foreground truncate">{trip.ownerName}</p>
                    </div>
                    <StatusBadge status={trip.status} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{format(parseLocalDate(trip.startDate), "dd MMM")} → {format(parseLocalDate(trip.endDate), "dd MMM yyyy")}</span>
                    <span className="font-num font-bold text-foreground">{formatMoney(trip.totalBudget ?? 0)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ── CTA Button ── */}
      <button
        data-testid="btn-new-trip"
        onClick={() => setCreateOpen(true)}
        className="w-full h-12 rounded-xl bg-primary text-black font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all"
      >
        <Plus className="w-5 h-5 shrink-0" strokeWidth={2.5} />
        {t.dashboard.createPlan}
      </button>
      <CreateTripModal open={createOpen} onOpenChange={setCreateOpen} />

      {/* ══════════════════════════════════════════════════════════════
           COMPANY-WIDE ANALYTICS  (MANAGER / ADMIN only)
      ══════════════════════════════════════════════════════════════ */}
      {isExec && (
        <div className="space-y-3">
          {/* Section header */}
          <div className="flex items-center gap-2">
            <Crown className="w-4 h-4 text-primary shrink-0" />
            <h3 className="text-sm font-bold tracking-tight">{t.dashboard.companyStats}</h3>
            <span className="text-[10px] font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded-full">YTD {currentYear}</span>
            {companyAnalytics && (
              <span className="ml-auto text-xs font-num font-bold text-foreground tabular-nums">
                {formatMoney(companyAnalytics.companyTotal)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* ── Top 5 Travelers ── */}
            <div className="rounded-xl bg-card border border-border p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                <p className="text-xs font-bold tracking-tight">{t.dashboard.topTravelers}</p>
              </div>
              {isCompanyAnalyticsError ? (
                <div role="alert" className="flex flex-col items-center gap-2 py-3 text-center">
                  <p className="text-xs text-destructive font-medium">{t.dashboard.loadFailed}</p>
                  <button
                    type="button"
                    onClick={() => void refetchCompanyAnalytics()}
                    disabled={isCompanyAnalyticsFetching}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {t.common.retry}
                  </button>
                </div>
              ) : !companyAnalytics ? (
                <div className="space-y-3">
                  {[1,2,3,4,5].map(i => <Skeleton key={i} className="h-8 w-full rounded-lg" />)}
                </div>
              ) : companyAnalytics.topTravelers.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{t.dashboard.noData}</p>
              ) : (
                <div className="space-y-3">
                  {companyAnalytics.topTravelers.map((trav, i) => {
                    const maxTotal = companyAnalytics.topTravelers[0]?.total ?? 1;
                    const pct = maxTotal > 0 ? (trav.total / maxTotal) * 100 : 0;
                    return (
                      <div key={trav.userId} className="flex items-center gap-2.5">
                        <span className="w-4 text-[10px] font-bold text-muted-foreground shrink-0 text-right">
                          {i + 1}
                        </span>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold truncate">{trav.fullName}</span>
                            <span className="text-[10px] font-num font-bold text-primary tabular-nums shrink-0">
                              {formatMoney(trav.total)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, backgroundColor: CHART_COLORS[i] }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ── Global Spend by Category ── */}
            <div className="rounded-xl bg-card border border-border p-4 space-y-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-3.5 h-3.5 text-primary shrink-0" />
                <p className="text-xs font-bold tracking-tight">{t.dashboard.spendByCategory}</p>
              </div>
              {isCompanyAnalyticsError ? (
                <div role="alert" className="flex flex-col items-center gap-2 py-3 text-center">
                  <p className="text-xs text-destructive font-medium">{t.dashboard.loadFailed}</p>
                  <button
                    type="button"
                    onClick={() => void refetchCompanyAnalytics()}
                    disabled={isCompanyAnalyticsFetching}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {t.common.retry}
                  </button>
                </div>
              ) : !companyAnalytics ? (
                <Skeleton className="h-44 w-full rounded-lg" />
              ) : companyAnalytics.categories.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{t.dashboard.noData}</p>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="w-[120px] h-[120px] shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={companyAnalytics.categories}
                          cx="50%" cy="50%"
                          innerRadius={34} outerRadius={55}
                          paddingAngle={2}
                          dataKey="total"
                          isAnimationActive={false}
                        >
                          {companyAnalytics.categories.map((_, i) => (
                            <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="transparent" />
                          ))}
                        </Pie>
                        <ReTooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    {companyAnalytics.categories.slice(0, 6).map((cat, i) => (
                      <div key={cat.categoryName} className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                        <span className="text-[10px] text-muted-foreground truncate flex-1">{cat.categoryName}</span>
                        <span className="text-[10px] font-num font-bold tabular-nums shrink-0">{cat.pct}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
           PERSONAL ANALYTICS  (all users)
      ══════════════════════════════════════════════════════════════ */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-primary shrink-0" />
          <h3 className="text-sm font-bold tracking-tight">{t.dashboard.personalStats}</h3>
          <span className="text-[10px] font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded-full">YTD {currentYear}</span>
          {personalAnalytics && (
            <span className="ml-auto text-xs font-num font-bold text-foreground tabular-nums">
              {formatMoney(personalAnalytics.ytdTotal)}
            </span>
          )}
        </div>

        {/* Monthly Trend Bar Chart */}
        <div className="rounded-xl bg-card border border-border p-4 space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">{t.dashboard.monthlySpend}</p>
          {isPersonalAnalyticsError ? (
            <div role="alert" data-testid="personal-analytics-error" className="flex flex-col items-center gap-2 py-4 text-center">
              <p className="text-xs text-destructive font-medium">{t.dashboard.statsLoadFailed}</p>
              <button
                type="button"
                data-testid="personal-analytics-retry"
                onClick={() => void refetchPersonalAnalytics()}
                disabled={isPersonalAnalyticsFetching}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60"
              >
                <RefreshCw className="w-3 h-3" />
                {t.common.retry}
              </button>
            </div>
          ) : !personalAnalytics ? (
            <Skeleton className="h-28 w-full rounded-lg" />
          ) : personalAnalytics.monthly.every((m) => m.total === 0) ? (
            <p className="text-xs text-muted-foreground text-center py-6">{t.dashboard.noSpendThisYear}</p>
          ) : (
            <ResponsiveContainer width="100%" height={110}>
              <BarChart
                data={personalAnalytics.monthly.map((m) => ({
                  ...m,
                  label: t.dashboard.monthsShort[m.month - 1],
                }))}
                margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
                barSize={14}
              >
                <XAxis
                  dataKey="label"
                  tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 9 }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReTooltip
                  cursor={{ fill: "hsl(var(--muted)/0.4)" }}
                  content={<ChartTooltip />}
                />
                <Bar dataKey="total" fill="#E5FF00" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {personalAnalytics.monthly.map((m, i) => (
                    <Cell
                      key={i}
                      fill={m.total === Math.max(...personalAnalytics.monthly.map(x => x.total)) && m.total > 0
                        ? "#E5FF00"
                        : "hsl(var(--primary)/0.35)"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Category Donut + Legend */}
        {personalAnalytics && personalAnalytics.categories.length > 0 && (
          <div className="rounded-xl bg-card border border-border p-4 space-y-3">
            <p className="text-xs font-semibold text-muted-foreground">{t.dashboard.personalByCategory}</p>
            <div className="flex items-center gap-4">
              <div className="w-[110px] h-[110px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={personalAnalytics.categories}
                      cx="50%" cy="50%"
                      innerRadius={30} outerRadius={50}
                      paddingAngle={2}
                      dataKey="total"
                      isAnimationActive={false}
                    >
                      {personalAnalytics.categories.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} stroke="transparent" />
                      ))}
                    </Pie>
                    <ReTooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                {personalAnalytics.categories.map((cat, i) => (
                  <div key={cat.categoryName} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
                      <span className="text-xs text-muted-foreground truncate">{cat.categoryName}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-num text-muted-foreground">{cat.pct}%</span>
                      <span className="text-xs font-num font-bold tabular-nums text-foreground">{formatMoney(cat.total)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Trip List with Filter Tabs ── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold tracking-tight flex items-center gap-1.5 min-w-0">
            <TrendingUp className="w-4 h-4 text-primary shrink-0" />
            <span className="truncate">{t.dashboard.tripListTitle}</span>
          </h3>
          <Link href="/trips">
            <span className="text-xs text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0">{t.dashboard.manage}</span>
          </Link>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            data-testid="input-dashboard-trip-search"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder={t.tripsList.searchPlaceholder}
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-card border border-border text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
          {FILTER_TABS.map((ft) => (
            <button
              key={ft.value}
              onClick={() => setTab(ft.value)}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                tab === ft.value
                  ? "bg-primary text-black"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.dashboard.filterTabs[ft.key]}
            </button>
          ))}
        </div>

        {filteredTrips.length === 0 ? (
          <div className="py-14 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mb-3">
              <Plane className="w-7 h-7 text-primary" />
            </div>
            <p className="font-semibold text-sm mb-1">{t.dashboard.emptyList}</p>
            <p className="text-xs text-muted-foreground">
              {t.dashboard.emptyListHint}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTrips.map((trip) => {
              const spent = trip.totalSpent ?? 0;
              const budget = trip.totalBudget ?? 0;
              const pct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
              const over = spent > budget;

              return (
                <Link key={trip.id} href={`/trips/${trip.id}`}>
                  <div className="group rounded-xl bg-card border border-border overflow-hidden hover:border-primary/40 transition-all cursor-pointer active:scale-[0.99] h-full">
                    <div
                      className={`h-1 w-full ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : trip.status === "APPROVED" ? "bg-blue-500" : "bg-primary"}`}
                      style={{ opacity: 0.7 }}
                    />

                    <div className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="font-bold text-sm text-foreground truncate leading-tight line-clamp-1">{trip.tripName}</h3>
                          {trip.destination && (
                            <div className="flex items-center gap-1.5 mt-1 text-muted-foreground">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="text-xs truncate">{localizeDestination(trip.destination, lang)}</span>
                            </div>
                          )}
                        </div>
                        <StatusBadge status={trip.status} />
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
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">{t.dashboard.cardSpent}</span>
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">{t.dashboard.cardBudget}</span>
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

                        {trip.topCategory && (
                          <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg w-fit max-w-full ${
                            trip.topCategory.over
                              ? "bg-destructive/10 text-destructive"
                              : trip.topCategory.pct >= 80
                              ? "bg-warning/10 text-warning"
                              : "bg-primary/10 text-primary"
                          }`}>
                            {trip.topCategory.over && <AlertTriangle className="w-3 h-3 shrink-0" />}
                            <span className="text-[10px] font-semibold truncate">{trip.topCategory.categoryName}</span>
                            <span className="text-[10px] font-num font-bold tabular-nums shrink-0">{trip.topCategory.pct}%</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
