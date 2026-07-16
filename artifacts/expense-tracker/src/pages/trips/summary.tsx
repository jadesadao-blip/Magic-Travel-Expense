import React, { useState } from "react";
import { useRoute, useLocation } from "wouter";
import ErrorBoundary from "@/components/ErrorBoundary";
import { differenceInCalendarDays, format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import {
  useGetTripSummary,
  getGetTripSummaryQueryKey,
  useGetTrip,
  getGetTripQueryKey,
  useGetCurrentUser,
  getGetCurrentUserQueryKey,
  useTransitionTripStatus,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ArrowLeft,
  Download,
  Receipt,
  Send,
  Loader2,
  MapPin,
  Calendar,
  Users,
  TrendingUp,
  AlertTriangle,
  FileText,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  Banknote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import PrintableReport from "@/components/PrintableReport";
import PerDiemSection from "@/components/PerDiemSection";
import { storageUrl } from "@/lib/storage";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";
import { useI18n } from "@/i18n";
import { localizeDestination } from "@/constants/destinations";

type ParticipantWithLevel = {
  userId: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
  levelNumber?: number | null;
  isExternalGuest?: boolean | null;
};

const SUMMARY_ROMAN = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX"];
function toSummaryRoman(n: number): string {
  return SUMMARY_ROMAN[n - 1] ?? String(n);
}

function getCurrencySymbol(c: string): string {
  const m: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return m[c] ?? c;
}

function currencyTagClass(c: string): string {
  const m: Record<string, string> = {
    LAK: "bg-primary/10 text-primary",
    USD: "bg-chart-2/15 text-chart-2",
    THB: "bg-chart-3/15 text-chart-3",
    EUR: "bg-chart-4/15 text-chart-4",
    CNY: "bg-chart-5/15 text-chart-5",
    VND: "bg-chart-1/15 text-chart-1",
  };
  return m[c] ?? "bg-accent text-accent-foreground";
}


export default function TripSummary() {
  const [, params] = useRoute("/trips/:id/summary");
  const tripId = Number(params?.id);
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const { t, lang } = useI18n();

  const { data: summary, isLoading, isFetching, isError: isSummaryError, error: summaryError, refetch: refetchSummary, dataUpdatedAt } = useGetTripSummary(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripSummaryQueryKey(tripId) }
  });
  const refreshIndicator = useLastRefreshed(isFetching, dataUpdatedAt ?? 0);

  const { data: trip, isError: isTripError, error: tripError, refetch: refetchTrip } = useGetTrip(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripQueryKey(tripId) }
  });

  const { data: currentUser } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });

  const submitMutation = useTransitionTripStatus();

  function handleExport(type: "pdf" | "excel") {
    const a = document.createElement("a");
    a.href = `/api/trips/${tripId}/export/${type}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";
  };

  const fmtOrig = (val: number, currency: string) => {
    const sym = getCurrencySymbol(currency);
    const decimals = ["LAK", "VND", "KRW", "JPY"].includes(currency) ? 0 : 2;
    return sym + new Intl.NumberFormat("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 }).format(val);
  };

  const [ratesOpen, setRatesOpen] = useState(true);

  const handleSubmitForApproval = async () => {
    if (!tripId) return;
    try {
      await submitMutation.mutateAsync({ tripId, data: { status: "SUBMITTED" } });
      toast({ title: t.tripSummary.submitSuccessTitle, description: t.tripSummary.submitSuccessDesc });
      setLocation(`/trips/${tripId}`);
    } catch {
      toast({ variant: "destructive", title: t.common.errorTitle, description: t.tripSummary.submitFailDesc });
    }
  };

  if (isLoading) return <div className="p-4"><Skeleton className="h-64 w-full" /></div>;

  if (isSummaryError || isTripError) {
    const activeError = summaryError ?? tripError;
    const isNetworkError = activeError instanceof TypeError;
    const isServerError =
      !isNetworkError &&
      activeError != null &&
      typeof activeError === "object" &&
      "status" in activeError &&
      typeof (activeError as { status: unknown }).status === "number" &&
      (activeError as { status: number }).status >= 500;
    const errorHint = isNetworkError
      ? t.tripSummary.errorHintNetwork
      : isServerError
        ? t.common.serverErrorHint
        : t.tripSummary.errorHintGeneric;
    return (
      <div
        role="alert"
        data-testid="trip-summary-error"
        className="flex flex-col items-center justify-center py-24 text-center px-6"
      >
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <AlertTriangle className="w-8 h-8 text-destructive" />
        </div>
        <h2 className="text-base font-bold mb-1">{t.common.loadFailed}</h2>
        <p className="text-sm text-muted-foreground mb-6" data-testid="trip-summary-error-hint">
          {errorHint}
        </p>
        <div className="flex gap-3">
          <Button
            data-testid="trip-summary-retry-button"
            variant="outline"
            onClick={() => { void refetchSummary(); void refetchTrip(); }}
          >
            {t.common.retry}
          </Button>
          <Button variant="ghost" onClick={() => setLocation("/trips")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            {t.tripSummary.backToList}
          </Button>
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center px-6">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Download className="w-8 h-8 text-muted-foreground" />
        </div>
        <h2 className="text-base font-bold mb-1">{t.tripSummary.notFoundTitle}</h2>
        <p className="text-sm text-muted-foreground mb-6">
          {t.tripSummary.notFoundDesc}
        </p>
        <Button variant="outline" onClick={() => setLocation("/trips")}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          {t.tripSummary.backToTripList}
        </Button>
      </div>
    );
  }

  const startDate = trip?.startDate ? parseLocalDate(trip.startDate) : null;
  const endDate = trip?.endDate ? parseLocalDate(trip.endDate) : null;
  const totalDays = startDate && endDate
    ? differenceInCalendarDays(endDate, startDate) + 1
    : null;
  const participants = (trip?.participants ?? []) as ParticipantWithLevel[];
  const participantNameById = new Map<number, string>();
  for (const p of participants) {
    if (p.userId != null) participantNameById.set(p.userId, p.userName);
  }
  const exchangeRates = trip?.exchangeRates ?? [];

  const currencySubtotals = (() => {
    const map = new Map<string, {
      currency: string;
      budgetOrig: number; spentOrig: number; remainingOrig: number;
      budgetLak: number; spentLak: number; remainingLak: number;
    }>();
    for (const cat of summary.categories) {
      const rate = cat.allocatedAmount > 0 ? cat.allocatedAmountLak / cat.allocatedAmount : 0;
      let e = map.get(cat.currency);
      if (!e) {
        e = { currency: cat.currency, budgetOrig: 0, spentOrig: 0, remainingOrig: 0, budgetLak: 0, spentLak: 0, remainingLak: 0 };
        map.set(cat.currency, e);
      }
      e.budgetOrig += cat.allocatedAmount;
      e.spentOrig += rate > 0 ? cat.spentAmount / rate : cat.spentAmount;
      e.remainingOrig += rate > 0 ? cat.remaining / rate : cat.remaining;
      e.budgetLak += cat.allocatedAmountLak;
      e.spentLak += cat.spentAmount;
      e.remainingLak += cat.remaining;
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.currency === "LAK") return 1;
      if (b.currency === "LAK") return -1;
      return a.currency.localeCompare(b.currency);
    });
  })();
  const catCurrencies = currencySubtotals.map((s) => s.currency);

  const preTripExpenses = summary.days
    .flatMap((d) => d.expenses)
    .filter((e) => e.isAutoGenerated);
  const preTripByCurrency = (() => {
    const map = new Map<string, { currency: string; totalOrig: number; totalLak: number }>();
    for (const e of preTripExpenses) {
      let x = map.get(e.currency);
      if (!x) { x = { currency: e.currency, totalOrig: 0, totalLak: 0 }; map.set(e.currency, x); }
      x.totalOrig += e.amountPaid;
      x.totalLak += e.amountLak;
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.currency === "LAK") return 1;
      if (b.currency === "LAK") return -1;
      return a.currency.localeCompare(b.currency);
    });
  })();
  const detailDays = summary.days
    .map((d) => ({ ...d, expenses: d.expenses.filter((e) => !e.isAutoGenerated) }))
    .filter((d) => d.expenses.length > 0);

  const isOwner = trip?.ownerId === currentUser?.id;
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const isManager = currentUser?.role === "PRESIDENT" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const isFinance = currentUser?.role === "FINANCE" || currentUser?.role === "ADMIN" || isSuperAdmin;
  // Any collaborator (including read-only VIEWER) may download the reports —
  // matches the server-side canExportTrip rule.
  const myRole = (trip as unknown as { myRole?: "OWNER" | "EDITOR" | "VIEWER" | null })?.myRole ?? null;
  const canExport = isOwner || isManager || isFinance || myRole !== null;

  return (
    <ErrorBoundary resetKey={location}>
      <div className="space-y-6 pb-20 print:hidden" data-testid="trip-summary-content">
        {/* Header */}
        <div className="flex items-center gap-3">
          <button onClick={() => setLocation(`/trips/${tripId}`)} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold">{t.tripSummary.title}</h1>
            <p className="text-sm text-muted-foreground">{summary.tripName}</p>
          </div>
          <RefreshIndicator {...refreshIndicator} />
        </div>

        {/* Withdrawal Summary Card (ເບີກ / ເງິນແຮ / ຈ່າຍ) — per currency */}
        <Card data-testid="withdrawal-summary-card" className="bg-primary/5 border-primary/20">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold">{t.tripSummary.withdrawSummaryTitle}</p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {/* ເບີກ (withdrawn / budget) */}
              <div className="rounded-xl bg-card border border-border/50 p-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{t.tripSummary.withdrawn}</div>
                <div className="space-y-1" data-testid="withdrawal-borrowed">
                  {currencySubtotals.map((s) => (
                    <div key={s.currency} className="font-num font-bold tabular-nums text-sm whitespace-nowrap">
                      {s.currency !== "LAK" ? fmtOrig(s.budgetOrig, s.currency) : formatMoney(s.budgetLak)}
                    </div>
                  ))}
                </div>
              </div>
              {/* ເງິນແຮ (reserve) */}
              <div className="rounded-xl bg-card border border-border/50 p-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{t.tripSummary.advanceReserve}</div>
                <div className="space-y-1" data-testid="withdrawal-reserve">
                  {summary.reserveRemaining ? (
                    <div className="font-num font-bold tabular-nums text-sm whitespace-nowrap">
                      {summary.reserveRemaining.currency !== "LAK"
                        ? fmtOrig(summary.reserveRemaining.budgetOrig, summary.reserveRemaining.currency)
                        : formatMoney(summary.reserveRemaining.budgetLak)}
                    </div>
                  ) : (
                    <div className="font-num font-bold tabular-nums text-sm text-muted-foreground">{formatMoney(0)}</div>
                  )}
                </div>
              </div>
              {/* ຈ່າຍ (spent) */}
              <div className="rounded-xl bg-card border border-border/50 p-3">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{t.tripSummary.spent}</div>
                <div className="space-y-1" data-testid="withdrawal-spent">
                  {currencySubtotals.map((s) => (
                    <div key={s.currency} className="font-num font-bold tabular-nums text-sm whitespace-nowrap">
                      {s.currency !== "LAK" ? fmtOrig(s.spentOrig, s.currency) : formatMoney(s.spentLak)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Reserve Remaining (ເງິນແຮ) */}
        {summary.reserveRemaining && (() => {
          const rr = summary.reserveRemaining;
          const positive = rr.remainingLak >= 0;
          const fcy = rr.currency !== "LAK";
          return (
            <Card data-testid="reserve-remaining-card" className={positive ? "bg-success/10 border-success/20" : "bg-warning/10 border-warning/20"}>
              <CardContent className="p-5">
                <div className="flex items-center gap-2 mb-1">
                  <Banknote className="w-4 h-4 text-muted-foreground" />
                  <p className="text-sm font-medium">{positive ? t.tripSummary.reserveReturn : t.tripSummary.reserveShortfall}</p>
                </div>
                <div className={`text-3xl font-num font-black tabular-nums ${positive ? "text-success" : "text-warning"}`} data-testid="reserve-remaining-value">
                  {fcy ? fmtOrig(Math.abs(rr.remainingOrig), rr.currency) : formatMoney(Math.abs(rr.remainingLak))}
                </div>
                {fcy && <div className="text-xs text-muted-foreground/70 mt-0.5">≈ {formatMoney(Math.abs(rr.remainingLak))}</div>}
                <div className="grid grid-cols-2 gap-4 text-sm mt-4 pt-3 border-t border-border/50">
                  <div>
                    <div className="text-muted-foreground mb-1">{t.tripSummary.reserveBudget}</div>
                    <div className="font-num font-bold tabular-nums">{fcy ? fmtOrig(rr.budgetOrig, rr.currency) : formatMoney(rr.budgetLak)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground mb-1">{t.tripSummary.reserveSpent}</div>
                    <div className="font-num font-bold tabular-nums">{formatMoney(rr.spentLak)}</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })()}

        {/* ── Trip Context ── */}
        <div className="space-y-3">
          <h3 className="font-bold text-sm uppercase tracking-wide text-muted-foreground">{t.tripSummary.tripInfo}</h3>

          {/* Destination & Dates */}
          <div className="bg-card rounded-xl border border-border/50 p-4 space-y-3">
            {trip?.destination && (
              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs text-muted-foreground mb-0.5">{t.tripSummary.destination}</div>
                  <div className="font-semibold text-sm">{localizeDestination(trip.destination, lang)}</div>
                </div>
              </div>
            )}
            {startDate && endDate && (
              <div className="flex items-start gap-3">
                <Calendar className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs text-muted-foreground mb-0.5">{t.tripSummary.dates}</div>
                  <div className="font-semibold text-sm">
                    {format(startDate, "dd/MM/yyyy")} – {format(endDate, "dd/MM/yyyy")}
                    {totalDays != null && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">{t.tripSummary.daysCount(totalDays)}</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Travelers */}
          {participants.length > 0 && (
            <div className="bg-card rounded-xl border border-border/50 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Users className="w-4 h-4 text-primary" />
                <span className="text-xs text-muted-foreground">{t.tripSummary.travelersCount(participants.length)}</span>
              </div>
              <div className="space-y-2">
                {participants.map((p, i) => {
                  const isGuest = p.isExternalGuest === true || p.userId === null;
                  return (
                    <div key={i} className="flex items-center justify-between">
                      <span className="text-sm font-medium">{p.userName}</span>
                      {isGuest ? (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          {t.tripSummary.externalGuest}
                        </span>
                      ) : (
                        p.levelNumber != null && (
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                            P{p.levelNumber}
                          </span>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Exchange Rates */}
          {exchangeRates.length > 0 && (
            <div className="space-y-3">
              <button
                className="w-full flex items-center justify-between"
                onClick={() => setRatesOpen((o) => !o)}
                aria-expanded={ratesOpen}
                aria-label="Toggle exchange rates"
              >
                <h3 className="font-bold flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-muted-foreground" />
                  {t.tripSummary.exchangeRates}
                </h3>
                {ratesOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
              </button>

              {ratesOpen && (
                <div className="grid grid-cols-2 gap-2">
                  {exchangeRates.map((r) => (
                    <div key={r.currency} className="flex items-center justify-between bg-muted/50 rounded-lg px-3 py-2">
                      <span className="text-xs font-bold text-muted-foreground">{r.currency}</span>
                      <span className="text-sm font-num font-bold tabular-nums">
                        {getCurrencySymbol(r.currency)}1 = ₭{new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(r.rate)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Category Table with Totals */}
        <div className="space-y-3">
          <h3 className="font-bold">{t.tripSummary.categorySummary}</h3>
          <div data-testid="category-table-container" className="bg-card rounded-xl border border-border/50 overflow-x-auto">
            <table className="w-full text-sm min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-border/30 bg-muted/30 text-muted-foreground">
                  <th rowSpan={2} className="text-center px-3 py-2 font-semibold text-xs w-10 align-bottom">{t.tripSummary.colNo}</th>
                  <th rowSpan={2} className="text-left px-3 py-2 font-semibold text-xs align-bottom min-w-[140px]">{t.tripSummary.colContent}</th>
                  {catCurrencies.map((c) => (
                    <th key={c} colSpan={3} className="text-center px-3 py-2 font-semibold text-xs border-l border-border/40 whitespace-nowrap">{c}</th>
                  ))}
                </tr>
                <tr className="border-b border-border/50 bg-muted/20 text-muted-foreground/80">
                  {catCurrencies.map((c) => (
                    <React.Fragment key={c}>
                      <th className="text-right px-2 py-1.5 font-medium text-[10px] uppercase tracking-wide border-l border-border/40 whitespace-nowrap">{t.tripSummary.colBudget}</th>
                      <th className="text-right px-2 py-1.5 font-medium text-[10px] uppercase tracking-wide whitespace-nowrap">{t.tripSummary.colSpent}</th>
                      <th className="text-right px-2 py-1.5 font-medium text-[10px] uppercase tracking-wide whitespace-nowrap">{t.tripSummary.colRemaining}</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.categories.map((cat, i) => {
                  const rate = cat.allocatedAmount > 0 ? cat.allocatedAmountLak / cat.allocatedAmount : 0;
                  const bOrig = cat.allocatedAmount;
                  const sOrig = rate > 0 ? cat.spentAmount / rate : cat.spentAmount;
                  const rOrig = rate > 0 ? cat.remaining / rate : cat.remaining;
                  return (
                    <tr key={cat.id} data-testid={`category-row-${cat.id}`} className={`border-b border-border/20 ${i % 2 === 0 ? "" : "bg-muted/10"}`}>
                      <td className="px-3 py-2.5 text-center font-bold text-muted-foreground align-top tabular-nums">{toSummaryRoman(i + 1)}</td>
                      <td className="px-3 py-2.5 font-medium align-top">
                        <div>{cat.categoryName}</div>
                        {cat.subItem && (
                          <div className="text-xs text-muted-foreground font-normal mt-0.5">{cat.subItem}</div>
                        )}
                      </td>
                      {catCurrencies.map((c) => {
                        const active = c === cat.currency;
                        return (
                          <React.Fragment key={c}>
                            <td className="px-2 py-2.5 text-right font-num tabular-nums text-muted-foreground align-top whitespace-nowrap border-l border-border/20">
                              {active ? fmtOrig(bOrig, c) : ""}
                            </td>
                            <td className="px-2 py-2.5 text-right font-num tabular-nums align-top whitespace-nowrap">
                              {active ? fmtOrig(sOrig, c) : ""}
                            </td>
                            <td className={`px-2 py-2.5 text-right font-num font-bold tabular-nums align-top whitespace-nowrap ${active ? (cat.remaining < 0 ? "text-destructive" : "text-success") : ""}`}>
                              {active ? fmtOrig(rOrig, c) : ""}
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-muted/40 border-t-2 border-border">
                  <td colSpan={2} className="px-3 py-2.5 font-bold text-xs uppercase tracking-wide">{t.tripSummary.grandTotal}</td>
                  {currencySubtotals.map((sub) => (
                    <React.Fragment key={sub.currency}>
                      <td className="px-2 py-2.5 text-right font-num font-bold tabular-nums whitespace-nowrap border-l border-border/30">{fmtOrig(sub.budgetOrig, sub.currency)}</td>
                      <td className="px-2 py-2.5 text-right font-num font-bold tabular-nums whitespace-nowrap">{fmtOrig(sub.spentOrig, sub.currency)}</td>
                      <td className={`px-2 py-2.5 text-right font-num font-bold tabular-nums whitespace-nowrap ${sub.remainingLak < 0 ? "text-destructive" : "text-success"}`}>{fmtOrig(sub.remainingOrig, sub.currency)}</td>
                    </React.Fragment>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Per Diem Section */}
        <ErrorBoundary
          resetKey={String(tripId)}
          fallback={
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-destructive mb-0.5">{t.tripSummary.perDiemErrorTitle}</p>
                <p className="text-xs text-muted-foreground">{t.tripSummary.perDiemErrorDesc}</p>
              </div>
            </div>
          }
        >
          <PerDiemSection tripId={tripId} />
        </ErrorBoundary>

        {/* Pre-trip Expenses */}
        <ErrorBoundary
          resetKey={String(tripId)}
          fallback={
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-destructive mb-0.5">{t.tripSummary.preTripErrorTitle}</p>
                <p className="text-xs text-muted-foreground">{t.tripSummary.preTripErrorDesc}</p>
              </div>
            </div>
          }
        >
          {preTripExpenses.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-bold flex items-center gap-2">
                <Banknote className="w-4 h-4 text-muted-foreground" />
                {t.tripSummary.preTripTitle}
              </h3>
              <div data-testid="pre-trip-table-container" className="bg-card rounded-xl border border-border/50 overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border/50 bg-muted/30 text-muted-foreground">
                      <th className="text-left px-3 py-2 font-semibold text-xs">{t.tripSummary.colContent}</th>
                      <th className="text-right px-3 py-2 font-semibold text-xs border-l border-border/30 whitespace-nowrap">{t.tripSummary.colAmount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preTripExpenses.map((exp, i) => (
                      <tr key={exp.id} data-testid={`pre-trip-row-${exp.id}`} className={`border-b border-border/20 ${i % 2 === 0 ? "" : "bg-muted/10"}`}>
                        {(() => {
                          const pName = exp.participantUserId != null ? participantNameById.get(exp.participantUserId) : undefined;
                          const showName = pName && !(exp.description ?? "").includes(pName);
                          return (
                        <td className="px-3 py-2.5 align-top">
                          <div className="font-medium break-words">
                            {exp.description || exp.categoryName || "—"}
                            {showName && <span className="text-muted-foreground"> — {pName}</span>}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {exp.categoryName && exp.description && exp.categoryName !== exp.description && (
                              <span>{exp.categoryName} · </span>
                            )}
                            {format(parseLocalDate(exp.expenseDate), "dd/MM/yyyy")}
                            {exp.recordedBy && <span> · {exp.recordedBy}</span>}
                          </div>
                        </td>
                          );
                        })()}
                        <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums align-top whitespace-nowrap border-l border-border/20">
                          {exp.currency !== "LAK" ? (
                            <>
                              <div>{fmtOrig(exp.amountPaid, exp.currency)}</div>
                              <div className="text-xs font-normal text-muted-foreground/70">≈ {formatMoney(exp.amountLak)}</div>
                            </>
                          ) : formatMoney(exp.amountLak)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {preTripByCurrency.map((sub) => (
                      <tr key={sub.currency} className="bg-muted/40 border-t-2 border-border">
                        <td className="px-3 py-2.5 font-bold text-xs uppercase tracking-wide">{t.tripSummary.subtotal(sub.currency)}</td>
                        <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums whitespace-nowrap border-l border-border/30">
                          {sub.currency !== "LAK" ? fmtOrig(sub.totalOrig, sub.currency) : formatMoney(sub.totalLak)}
                        </td>
                      </tr>
                    ))}
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </ErrorBoundary>

        {/* Expense Detail by Day */}
        <ErrorBoundary
          resetKey={String(tripId)}
          fallback={
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-destructive mb-0.5">{t.tripSummary.expenseDetailErrorTitle}</p>
                <p className="text-xs text-muted-foreground">{t.tripSummary.expenseDetailErrorDesc}</p>
              </div>
            </div>
          }
        >
          {detailDays.length > 0 && (
            <div className="space-y-4">
              <h3 className="font-bold">{t.tripSummary.expenseDetail}</h3>
              {detailDays.map(day => {
                const dayByCurrency = (() => {
                  const map = new Map<string, { currency: string; totalOrig: number; totalLak: number }>();
                  for (const e of day.expenses) {
                    let x = map.get(e.currency);
                    if (!x) { x = { currency: e.currency, totalOrig: 0, totalLak: 0 }; map.set(e.currency, x); }
                    x.totalOrig += e.amountPaid;
                    x.totalLak += e.amountLak;
                  }
                  return Array.from(map.values()).sort((a, b) => {
                    if (a.currency === "LAK") return 1;
                    if (b.currency === "LAK") return -1;
                    return a.currency.localeCompare(b.currency);
                  });
                })();
                return (
                <div key={day.dayNumber} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      {t.tripSummary.dayLabel(day.dayNumber)}
                      {day.date && <span className="ml-1.5 normal-case font-normal text-muted-foreground/70">{format(parseLocalDate(day.date), "dd/MM/yyyy")}</span>}
                    </span>
                    <span className="text-xs font-num font-semibold tabular-nums text-muted-foreground flex flex-wrap justify-end gap-x-2">
                      {dayByCurrency.map((c) => (
                        <span key={c.currency}>{c.currency !== "LAK" ? fmtOrig(c.totalOrig, c.currency) : formatMoney(c.totalLak)}</span>
                      ))}
                    </span>
                  </div>
                  {day.expenses.map(exp => {
                    const firstAttachment = exp.attachments && exp.attachments.length > 0 ? exp.attachments[0] : null;
                    const isImageReceipt = firstAttachment?.fileType?.startsWith("image/");
                    const hasBill = !!firstAttachment;
                    return (
                      <div
                        key={exp.id}
                        className="flex items-start gap-3 p-3 bg-card rounded-xl border border-border/50"
                        data-testid={`summary-expense-row-${exp.id}`}
                      >
                        {isImageReceipt ? (
                          <div className="shrink-0 w-8 h-8 rounded-lg overflow-hidden mt-0.5 bg-primary/10 relative">
                            <div className="absolute inset-0 flex items-center justify-center text-primary">
                              <Receipt className="w-4 h-4" />
                            </div>
                            <img
                              data-testid={`summary-receipt-thumbnail-${exp.id}`}
                              src={storageUrl(firstAttachment!.fileUrl)}
                              alt={t.tripSummary.receiptAlt}
                              className="relative w-full h-full object-cover"
                              onError={(e) => { (e.currentTarget as HTMLImageElement).style.opacity = "0"; }}
                            />
                          </div>
                        ) : (
                          <div
                            className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center mt-0.5 ${
                              firstAttachment
                                ? "bg-primary/10 text-primary"
                                : "bg-muted text-muted-foreground"
                            }`}
                            data-testid={firstAttachment ? `summary-receipt-thumbnail-${exp.id}` : `summary-receipt-fallback-${exp.id}`}
                          >
                            <Receipt className="w-4 h-4" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{exp.description || "—"}</div>
                          <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span>{exp.categoryName ?? "—"}</span>
                            <span
                              data-testid={`summary-currency-tag-${exp.id}`}
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${currencyTagClass(exp.currency)}`}
                            >
                              {exp.currency}
                            </span>
                            <span
                              data-testid={`summary-bill-tag-${exp.id}`}
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${hasBill ? "bg-success/10 text-success" : "bg-warning/15 text-warning"}`}
                            >
                              {hasBill ? t.tripSummary.hasBill : t.tripSummary.noBill}
                            </span>
                          </div>
                        </div>
                        <div className="font-num font-bold text-sm tabular-nums whitespace-nowrap shrink-0 text-right">
                          {exp.currency !== "LAK" ? (
                            <>
                              <div>{fmtOrig(exp.amountPaid, exp.currency)}</div>
                              <div className="text-xs font-normal text-muted-foreground">= {formatMoney(exp.amountLak)}</div>
                            </>
                          ) : formatMoney(exp.amountLak)}
                        </div>
                      </div>
                    );
                  })}
                </div>
                );
              })}
            </div>
          )}
        </ErrorBoundary>

        {/* Action Buttons */}
        <div className="flex flex-col gap-3 mt-6">
          {trip?.status === "ACTIVE" && (
            <Button
              className="w-full h-12 flex items-center gap-2 text-base"
              onClick={handleSubmitForApproval}
              disabled={submitMutation.isPending}
              data-testid="button-submit-approval"
            >
              {submitMutation.isPending
                ? <Loader2 className="w-5 h-5 animate-spin" />
                : <Send className="w-5 h-5" />}
              {t.tripSummary.submitForApproval}
            </Button>
          )}
          {canExport && (
            <>
              <Button
                variant="outline"
                className="w-full h-12 flex items-center gap-2 text-base"
                onClick={() => handleExport("pdf")}
                data-testid="button-export-pdf"
              >
                <FileText className="w-5 h-5" />
                {t.tripSummary.downloadPdf}
              </Button>
              <Button
                variant="outline"
                className="w-full h-12 flex items-center gap-2 text-base"
                onClick={() => handleExport("excel")}
                data-testid="button-export-excel"
              >
                <FileSpreadsheet className="w-5 h-5" />
                {t.tripSummary.downloadExcel}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Printable Report — always mounted (hidden on screen, shown via CSS at
          print time) so receipt images stay pre-loaded for the print snapshot.
          NOTE for e2e specs: its text duplicates visible labels/amounts, and
          Playwright getByText matches hidden nodes too — scope summary-page
          text assertions to data-testid="trip-summary-content" (or a more
          specific testid) instead of using unscoped getByText(...).first(). */}
      <PrintableReport summary={summary} trip={trip ?? null} />
    </ErrorBoundary>
  );
}
