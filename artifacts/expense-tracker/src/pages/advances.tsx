import React from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { ArrowLeft, ShieldAlert, Wallet, TrendingUp, Clock, CheckCircle, FileX, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { parseLocalDate } from "@/lib/date";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";
import { useI18n } from "@/i18n";

interface CurrencyLine {
  currency: string;
  amount: number;
  amountLak: number;
}

interface AdvanceEntry {
  tripId: number;
  tripName: string;
  destination: string | null;
  startDate: string;
  endDate: string;
  status: string;
  issuedAt: string;
  employee: {
    id: number;
    fullName: string;
    employeeCode: string | null;
    department: string | null;
    avatarUrl: string | null;
  };
  advances: CurrencyLine[];
  totalAdvanceLak: number;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  LAK: "₭", THB: "฿", USD: "$", CNY: "¥", EUR: "€",
  GBP: "£", JPY: "¥", KRW: "₩", VND: "₫",
};

function sym(currency: string): string {
  return CURRENCY_SYMBOLS[currency] ?? currency + "\u00A0";
}

function formatAmt(amount: number, currency: string): string {
  const s = sym(currency);
  if (currency === "LAK") {
    if (amount >= 1_000_000_000) return `${s}${(amount / 1_000_000_000).toFixed(1)}B`;
    if (amount >= 1_000_000) return `${s}${(amount / 1_000_000).toFixed(1)}M`;
    if (amount >= 1_000) return `${s}${(amount / 1_000).toFixed(0)}K`;
    return `${s}${Math.round(amount).toLocaleString()}`;
  }
  return `${s}${new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(amount)}`;
}

function formatLak(amount: number): string {
  if (amount >= 1_000_000_000) return `₭${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000) return `₭${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `₭${(amount / 1_000).toFixed(0)}K`;
  return `₭${Math.round(amount).toLocaleString()}`;
}

function formatLakFull(amount: number): string {
  return `₭${Math.round(amount).toLocaleString()}`;
}

function formatDate(dateStr: string): string {
  try {
    return parseLocalDate(dateStr).toLocaleDateString("lo-LA", {
      day: "2-digit", month: "short", year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function getInitials(name: string): string {
  return name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
}

const AVATAR_COLORS = [
  "bg-blue-500", "bg-purple-500", "bg-rose-500", "bg-amber-500",
  "bg-emerald-500", "bg-cyan-500", "bg-indigo-500", "bg-pink-500",
];
function avatarColor(name: string): string {
  return AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
}

const STATUS_CFG: Record<string, { className: string }> = {
  ACTIVE:    { className: "bg-blue-500/15 text-blue-500" },
  SUBMITTED: { className: "bg-amber-500/15 text-amber-600" },
  APPROVED:  { className: "bg-emerald-500/15 text-emerald-600" },
};

async function fetchAdvances(): Promise<AdvanceEntry[]> {
  const res = await fetch("/api/advances");
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error((d as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

export default function AdvancesPage() {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const canAccess =
    currentUser?.role === "PRESIDENT" ||
    currentUser?.role === "FINANCE" ||
    currentUser?.role === "ADMIN";

  const { data: entries = [], isLoading, isError, error, isFetching, dataUpdatedAt, refetch } = useQuery<AdvanceEntry[]>({
    queryKey: ["/api/advances"],
    queryFn: fetchAdvances,
    enabled: canAccess,
    refetchInterval: 30_000,
  });
  const refreshIndicator = useLastRefreshed(isFetching, dataUpdatedAt ?? 0);

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">{t.pages.noAccess}</p>
        <p className="text-sm text-muted-foreground">{t.pages.advances.managerFinanceOnly}</p>
        <button
          onClick={() => setLocation("/dashboard")}
          className="text-sm px-4 py-2 rounded-lg border border-border hover:bg-muted"
        >
          {t.common.back}
        </button>
      </div>
    );
  }

  const totalLak = entries.reduce((s, e) => s + e.totalAdvanceLak, 0);
  const totalCount = entries.length;
  const pendingCount = entries.filter((e) => e.status === "ACTIVE" || e.status === "SUBMITTED").length;

  return (
    <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/dashboard")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <h1 className="text-xl font-bold">{t.pages.advances.title}</h1>
          <p className="text-xs text-muted-foreground">{t.pages.advances.subtitle}</p>
        </div>
        <RefreshIndicator {...refreshIndicator} />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-3 gap-2">
        <Card className="border-border/60">
          <CardContent className="p-3 space-y-0.5">
            <div className="flex items-center gap-1.5 mb-1">
              <TrendingUp className="w-3.5 h-3.5 text-primary" />
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">{t.pages.advances.totalCapital}</p>
            </div>
            <p className="text-lg font-extrabold font-num tabular-nums leading-tight text-primary">
              {formatLak(totalLak)}
            </p>
            <p className="text-[10px] text-muted-foreground">{t.pages.advances.totalInLak}</p>
          </CardContent>
        </Card>

        <Card className="border-border/60">
          <CardContent className="p-3 space-y-0.5">
            <div className="flex items-center gap-1.5 mb-1">
              <Wallet className="w-3.5 h-3.5 text-blue-500" />
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">Advance</p>
            </div>
            <p className="text-lg font-extrabold font-num tabular-nums leading-tight">
              {totalCount}
            </p>
            <p className="text-[10px] text-muted-foreground">{t.pages.advances.totalRecords}</p>
          </CardContent>
        </Card>

        <Card className="border-amber-500/25 bg-amber-500/5">
          <CardContent className="p-3 space-y-0.5">
            <div className="flex items-center gap-1.5 mb-1">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              <p className="text-[10px] text-amber-600 dark:text-amber-400 uppercase tracking-wide font-semibold">{t.pages.advances.pending}</p>
            </div>
            <p className="text-lg font-extrabold font-num tabular-nums leading-tight text-amber-600 dark:text-amber-400">
              {pendingCount}
            </p>
            <p className="text-[10px] text-muted-foreground">{t.pages.advances.awaitingSettlement}</p>
          </CardContent>
        </Card>
      </div>

      {/* List */}
      <Card>
        <CardContent className="p-0">
          {isLoading && (
            <div className="flex items-center justify-center py-16 gap-2 text-muted-foreground text-sm">
              <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              {t.common.loading}...
            </div>
          )}

          {!isLoading && isError && (
            <div
              role="alert"
              data-testid="advances-error"
              className="py-16 flex flex-col items-center justify-center text-center px-4"
            >
              <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
                <FileX className="w-8 h-8 text-destructive" />
              </div>
              <h3 className="text-base font-bold mb-1.5 text-destructive">{t.common.loadFailed}</h3>
              <p className="text-sm text-muted-foreground max-w-xs">
                {error instanceof Error ? error.message : t.pages.advances.fetchError}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => refetch()}
                disabled={isFetching}
                data-testid="advances-retry-button"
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
          )}

          {!isLoading && !isError && entries.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-16 text-center px-4">
              <CheckCircle className="w-10 h-10 text-emerald-500/60" />
              <p className="text-sm font-semibold text-foreground">{t.pages.advances.emptyTitle}</p>
              <p className="text-xs text-muted-foreground">{t.pages.advances.emptySubtitle}</p>
            </div>
          )}

          {!isLoading && !isError && entries.length > 0 && (
            <div className="divide-y divide-border/50">
              {entries.map((entry) => {
                const initials = getInitials(entry.employee.fullName);
                const bgColor = avatarColor(entry.employee.fullName);
                const statusCfg = STATUS_CFG[entry.status] ?? { className: "bg-muted text-muted-foreground" };

                return (
                  <div
                    key={entry.tripId}
                    onClick={() => setLocation(`/trips/${entry.tripId}`)}
                    className="flex items-start gap-3 p-4 hover:bg-muted/40 cursor-pointer transition-colors"
                  >
                    {/* Avatar */}
                    <div className={`w-10 h-10 rounded-full ${bgColor} flex items-center justify-center shrink-0 text-white text-sm font-bold`}>
                      {initials}
                    </div>

                    {/* Main content */}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold leading-tight truncate">
                            {entry.employee.fullName}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {entry.employee.department ?? entry.employee.employeeCode ?? `#${entry.employee.id}`}
                          </p>
                        </div>

                        {/* Advance amount (right side) */}
                        <div className="text-right shrink-0">
                          {entry.advances.map((adv) => (
                            <p key={adv.currency} className="text-sm font-extrabold font-num tabular-nums text-amber-600 dark:text-amber-400 leading-tight">
                              {formatAmt(adv.amount, adv.currency)}
                            </p>
                          ))}
                          {entry.advances.some((a) => a.currency !== "LAK") && (
                            <p className="text-[10px] text-muted-foreground font-num">
                              ≈ {formatLak(entry.totalAdvanceLak)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Trip info + badges */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600">
                          <Clock className="w-2.5 h-2.5" />
                          {t.pages.advances.awaitingSettlement}
                        </span>
                        <span className={`inline-flex text-[10px] font-semibold px-2 py-0.5 rounded-full ${statusCfg.className}`}>
                          {t.status.badge[entry.status] ?? entry.status}
                        </span>
                        <span className="text-[10px] text-muted-foreground truncate">
                          {entry.tripName}
                          {entry.destination ? ` · ${entry.destination}` : ""}
                        </span>
                      </div>

                      {/* Issue date + full LAK total */}
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] text-muted-foreground">
                          {t.pages.advances.issuedOn(formatDate(entry.issuedAt))}
                        </p>
                        <p className="text-[10px] text-muted-foreground font-num">
                          {formatLakFull(entry.totalAdvanceLak)} LAK
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
