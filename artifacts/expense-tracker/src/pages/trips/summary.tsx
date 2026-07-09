import React, { useState } from "react";
import { useRoute, useLocation } from "wouter";
import ErrorBoundary from "@/components/ErrorBoundary";
import { differenceInCalendarDays, format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import { displayNote } from "@/lib/utils";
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
import { BudgetBar } from "@/components/BudgetBar";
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
  FileX,
  AlertTriangle,
  FileText,
  FileSpreadsheet,
  ChevronDown,
  ChevronUp,
  Banknote,
  Lock,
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

  const getBalanceTypeLao = (type: string) =>
    t.status.balanceType[type] ?? t.status.balanceType.EVEN;

  const [advanceOpen, setAdvanceOpen] = useState(true);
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
  const exchangeRates = trip?.exchangeRates ?? [];

  const grandBudget = summary.categories.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const grandSpent = summary.categories.reduce((s, c) => s + c.spentAmount, 0);
  const grandRemaining = summary.categories.reduce((s, c) => s + c.remaining, 0);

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
      e.spentOrig += rate > 0 ? cat.spentAmount / rate : 0;
      e.remainingOrig += rate > 0 ? cat.remaining / rate : 0;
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
  const multiCurrency = currencySubtotals.length > 1;

  const displayCurrency = trip?.baseCurrency ?? "LAK";
  const displayRate = (trip?.exchangeRates ?? []).find((r) => r.currency === displayCurrency)?.rate ?? 0;
  const toDisplay = (lak: number) => (displayRate > 0 ? lak / displayRate : 0);
  const useDisplay = displayCurrency !== "LAK" && displayRate > 0;
  const fmtDisplay = (lak: number) =>
    useDisplay ? fmtOrig(toDisplay(lak), displayCurrency) : formatMoney(lak);

  const isOwner = trip?.ownerId === currentUser?.id;
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const isManager = currentUser?.role === "PRESIDENT" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const isFinance = currentUser?.role === "FINANCE" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const canExport = isOwner || isManager || isFinance;

  return (
    <ErrorBoundary resetKey={location}>
      <div className="space-y-6 pb-20 print:hidden">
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

        {/* Balance Card */}
        <Card className={`${summary.balanceType === "REFUND" ? "bg-success/10 border-success/20" : summary.balanceType === "REIMBURSE" ? "bg-warning/10 border-warning/20" : "bg-muted"}`}>
          <CardContent className="p-6">
            <p className="text-sm font-medium mb-2">{getBalanceTypeLao(summary.balanceType)}</p>
            <div className="mb-4">
              <div className={`text-4xl font-num font-black tabular-nums ${summary.balanceType === "REFUND" ? "text-success" : summary.balanceType === "REIMBURSE" ? "text-warning" : "text-foreground"}`}>
                {useDisplay ? fmtOrig(toDisplay(Math.abs(summary.balance)), displayCurrency) : formatMoney(Math.abs(summary.balance))}
              </div>
              {useDisplay && (
                <div className="text-sm text-muted-foreground/70 mt-1">≈ {formatMoney(Math.abs(summary.balance))}</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4 text-sm mt-6 pt-4 border-t border-border/50">
              <div className="col-span-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">{t.tripSummary.totalSection}</div>
              <div>
                <div className="text-muted-foreground mb-1">{t.tripSummary.totalBudget}</div>
                <div className="font-num font-bold tabular-nums">{fmtDisplay(summary.totalBudget)}</div>
                {useDisplay && <div className="text-xs text-muted-foreground/70">≈ {formatMoney(summary.totalBudget)}</div>}
              </div>
              <div>
                <div className="text-muted-foreground mb-1">{t.tripSummary.advanceReserve}</div>
                <div className="font-num font-bold tabular-nums">{fmtDisplay(summary.totalAdvanceLak ?? 0)}</div>
                {useDisplay && <div className="text-xs text-muted-foreground/70">≈ {formatMoney(summary.totalAdvanceLak ?? 0)}</div>}
              </div>
              <div>
                <div className="text-muted-foreground mb-1">{t.tripSummary.spent}</div>
                <div className="font-num font-bold tabular-nums">{fmtDisplay(summary.totalSpent)}</div>
                {useDisplay && <div className="text-xs text-muted-foreground/70">≈ {formatMoney(summary.totalSpent)}</div>}
              </div>
              <div>
                <div className="text-muted-foreground mb-1">{t.tripSummary.remaining}</div>
                <div className={`font-num font-bold tabular-nums ${(summary.remainingAdvanceLak ?? 0) < 0 ? "text-warning" : "text-success"}`}>
                  {fmtDisplay(summary.remainingAdvanceLak ?? 0)}
                </div>
                {useDisplay && <div className="text-xs text-muted-foreground/70">≈ {formatMoney(summary.remainingAdvanceLak ?? 0)}</div>}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Advance Cash Disbursements */}
        <ErrorBoundary
          resetKey={String(tripId)}
          fallback={
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-destructive mb-0.5">{t.tripSummary.advanceErrorTitle}</p>
                <p className="text-xs text-muted-foreground">{t.tripSummary.advanceErrorDesc}</p>
              </div>
            </div>
          }
        >
          {(summary.advanceCashRecords ?? []).length > 0 && (
            <div className="space-y-3">
              <button
                className="w-full flex items-center justify-between"
                onClick={() => setAdvanceOpen((o) => !o)}
              >
                <h3 className="font-bold flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-muted-foreground" />
                  {t.tripSummary.advanceCash}
                </h3>
                {advanceOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
              </button>

              {advanceOpen && (
                <div className="bg-card rounded-xl border border-border/50 overflow-hidden">
                  {(summary.advanceCashRecords ?? []).map((rec, i) => (
                    <div
                      key={rec.id}
                      className={`flex items-start justify-between gap-3 px-4 py-3 ${i > 0 ? "border-t border-border/30" : ""}`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium">{rec.givenByName ?? "—"}</div>
                        <div className="text-xs text-muted-foreground">
                          {format(parseLocalDate(rec.givenAt), "dd/MM/yyyy")}
                          {rec.note && <span> · {rec.note}</span>}
                        </div>
                      </div>
                      <div className="font-num font-bold text-sm tabular-nums text-right shrink-0">
                        {rec.currency !== "LAK" ? (
                          <>
                            <div>{fmtOrig(rec.amount, rec.currency)}</div>
                            <div className="text-xs font-normal text-muted-foreground">= {formatMoney(rec.amountLak)}</div>
                          </>
                        ) : formatMoney(rec.amountLak)}
                      </div>
                    </div>
                  ))}
                  {(summary.advanceCashRecords ?? []).length >= 2 && (
                    <div
                      data-testid="advance-cash-total-row"
                      className="flex items-center justify-between px-4 py-3 border-t border-border/50 bg-muted/30"
                    >
                      <span className="text-sm font-bold">{t.tripSummary.grandTotal}</span>
                      <div
                        data-testid="advance-cash-total-value"
                        className="font-num font-bold text-sm tabular-nums text-right"
                      >
                        {useDisplay ? (
                          <>
                            <div>{fmtOrig(toDisplay(summary.totalAdvanceLak ?? 0), displayCurrency)}</div>
                            <div className="text-xs font-normal text-muted-foreground">≈ {formatMoney(summary.totalAdvanceLak ?? 0)}</div>
                          </>
                        ) : formatMoney(summary.totalAdvanceLak ?? 0)}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </ErrorBoundary>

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
                <tr className="border-b border-border/50 bg-muted/30 text-muted-foreground">
                  <th className="text-center px-3 py-2 font-semibold text-xs w-10">{t.tripSummary.colNo}</th>
                  <th className="text-left px-3 py-2 font-semibold text-xs">{t.tripSummary.colContent}</th>
                  <th className="text-right px-3 py-2 font-semibold text-xs border-l border-border/30 whitespace-nowrap">{t.tripSummary.colBudgetValue}</th>
                  <th className="text-right px-3 py-2 font-semibold text-xs border-l border-border/30 whitespace-nowrap">{t.tripSummary.colActualValue}</th>
                  <th className="text-right px-3 py-2 font-semibold text-xs border-l border-border/30 whitespace-nowrap">{t.tripSummary.colRemainingValue}</th>
                  <th className="text-left px-3 py-2 font-semibold text-xs border-l border-border/30">{t.tripSummary.colNote}</th>
                </tr>
              </thead>
              <tbody>
                {summary.categories.map((cat, i) => {
                  const rate = cat.allocatedAmount > 0 ? cat.allocatedAmountLak / cat.allocatedAmount : 0;
                  const showOrig = cat.currency !== "LAK" && rate > 0;
                  const spentOrig = rate > 0 ? cat.spentAmount / rate : 0;
                  const remainingOrig = rate > 0 ? cat.remaining / rate : 0;
                  const hasBar = cat.allocatedAmountLak > 0;
                  return (
                  <React.Fragment key={cat.id}>
                  <tr className={`${hasBar ? "" : "border-b border-border/30"} ${i % 2 === 0 ? "" : "bg-muted/10"}`}>
                    <td className="px-3 py-2.5 text-center font-bold text-muted-foreground align-top tabular-nums">{toSummaryRoman(i + 1)}</td>
                    <td className="px-3 py-2.5 font-medium align-top">
                      <div>{cat.categoryName}</div>
                      {cat.subItem && (
                        <div className="text-xs text-muted-foreground font-normal mt-0.5">{cat.subItem}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-num tabular-nums text-muted-foreground align-top whitespace-nowrap border-l border-border/30">
                      {cat.currency !== "LAK" ? (
                        <div>
                          <div className="font-bold text-foreground">{fmtOrig(cat.allocatedAmount, cat.currency)}</div>
                          <div className="text-xs text-muted-foreground/70">≈ {formatMoney(cat.allocatedAmountLak)}</div>
                        </div>
                      ) : formatMoney(cat.allocatedAmountLak)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-num tabular-nums align-top whitespace-nowrap border-l border-border/30">
                      {showOrig ? (
                        <div>
                          <div className="font-bold text-foreground">{fmtOrig(spentOrig, cat.currency)}</div>
                          <div className="text-xs text-muted-foreground/70">≈ {formatMoney(cat.spentAmount)}</div>
                        </div>
                      ) : formatMoney(cat.spentAmount)}
                    </td>
                    <td className={`px-3 py-2.5 text-right font-num font-bold tabular-nums align-top whitespace-nowrap border-l border-border/30 ${cat.remaining < 0 ? "text-destructive" : "text-success"}`}>
                      {showOrig ? (
                        <div>
                          <div>{fmtOrig(remainingOrig, cat.currency)}</div>
                          <div className="text-xs text-muted-foreground/70 font-normal">≈ {formatMoney(cat.remaining)}</div>
                        </div>
                      ) : formatMoney(cat.remaining)}
                    </td>
                    <td className="px-3 py-2.5 text-left text-xs text-muted-foreground align-top whitespace-nowrap border-l border-border/30">{cat.currency}</td>
                  </tr>
                  {hasBar && (
                    <tr data-testid="category-usage-bar-row" className={`border-b border-border/30 ${i % 2 === 0 ? "" : "bg-muted/10"}`}>
                      <td colSpan={6} className="px-3 pb-2.5 pt-0.5">
                        <BudgetBar
                          actual={cat.spentAmount}
                          planned={cat.allocatedAmountLak}
                          size="sm"
                          testId={`cat-${cat.id}`}
                          leftLabel={`${t.tripSummary.colBudgetValue}: ${formatMoney(cat.allocatedAmountLak)}`}
                          rightLabel={`${t.tripSummary.colActualValue} ${formatMoney(cat.spentAmount)} · ${t.tripSummary.colRemainingValue} ${formatMoney(cat.remaining)}`}
                        />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                {multiCurrency && currencySubtotals.map((sub) => {
                  const isLak = sub.currency === "LAK";
                  return (
                    <tr key={sub.currency} className="bg-muted/20 border-t border-border/50">
                      <td colSpan={2} className="px-3 py-2.5 font-bold text-xs uppercase tracking-wide">{t.tripSummary.subtotal(sub.currency)}</td>
                      <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30">
                        {isLak ? formatMoney(sub.budgetLak) : (
                          <div>
                            <div>{fmtOrig(sub.budgetOrig, sub.currency)}</div>
                            <div className="text-xs font-normal text-muted-foreground/70">≈ {formatMoney(sub.budgetLak)}</div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30">
                        {isLak ? formatMoney(sub.spentLak) : (
                          <div>
                            <div>{fmtOrig(sub.spentOrig, sub.currency)}</div>
                            <div className="text-xs font-normal text-muted-foreground/70">≈ {formatMoney(sub.spentLak)}</div>
                          </div>
                        )}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30 ${sub.remainingLak < 0 ? "text-destructive" : "text-success"}`}>
                        {isLak ? formatMoney(sub.remainingLak) : (
                          <div>
                            <div>{fmtOrig(sub.remainingOrig, sub.currency)}</div>
                            <div className="text-xs font-normal text-muted-foreground/70">≈ {formatMoney(sub.remainingLak)}</div>
                          </div>
                        )}
                      </td>
                      <td className="border-l border-border/30" />
                    </tr>
                  );
                })}
                <tr className="bg-muted/40 border-t-2 border-border">
                  <td colSpan={2} className="px-3 py-2.5 font-bold text-xs uppercase tracking-wide">{t.tripSummary.grandTotal}</td>
                  {multiCurrency ? (
                    <>
                      <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30">
                        {formatMoney(grandBudget)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30">
                        {formatMoney(grandSpent)}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30 ${grandRemaining < 0 ? "text-destructive" : "text-success"}`}>
                        {formatMoney(grandRemaining)}
                      </td>
                      <td className="border-l border-border/30" />
                    </>
                  ) : (
                    <>
                      <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30">
                        {useDisplay ? (
                          <div>
                            <div>{fmtOrig(toDisplay(grandBudget), displayCurrency)}</div>
                            <div className="text-xs font-normal text-muted-foreground/70">≈ {formatMoney(grandBudget)}</div>
                          </div>
                        ) : formatMoney(grandBudget)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30">
                        {useDisplay ? (
                          <div>
                            <div>{fmtOrig(toDisplay(grandSpent), displayCurrency)}</div>
                            <div className="text-xs font-normal text-muted-foreground/70">≈ {formatMoney(grandSpent)}</div>
                          </div>
                        ) : formatMoney(grandSpent)}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-num font-bold tabular-nums text-sm whitespace-nowrap border-l border-border/30 ${grandRemaining < 0 ? "text-destructive" : "text-success"}`}>
                        {useDisplay ? (
                          <div>
                            <div>{fmtOrig(toDisplay(grandRemaining), displayCurrency)}</div>
                            <div className="text-xs font-normal text-muted-foreground/70 font-normal">≈ {formatMoney(grandRemaining)}</div>
                          </div>
                        ) : formatMoney(grandRemaining)}
                      </td>
                      <td className="border-l border-border/30" />
                    </>
                  )}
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

        {/* No-bill Summary */}
        <ErrorBoundary
          resetKey={String(tripId)}
          fallback={
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-destructive mb-0.5">{t.tripSummary.noBillErrorTitle}</p>
                <p className="text-xs text-muted-foreground">{t.tripSummary.noBillErrorDesc}</p>
              </div>
            </div>
          }
        >
          {summary.noBillSummary && summary.noBillSummary.count > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold flex items-center gap-2">
                  <FileX className="w-4 h-4 text-muted-foreground" />
                  {t.tripSummary.noBillTitle}
                </h3>
                {summary.noBillSummary.isOverLimit && (
                  <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-destructive/10 text-destructive">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-xs font-bold">{t.tripSummary.overLimit}</span>
                  </div>
                )}
              </div>

              <div className={`rounded-xl border p-4 space-y-3 ${summary.noBillSummary.isOverLimit ? "border-destructive/40 bg-destructive/5" : "border-border/50 bg-card"}`}>
                {/* Stats row */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-xs text-muted-foreground mb-0.5">{t.tripSummary.itemCount}</div>
                    <div className="font-num font-bold tabular-nums text-sm">{t.tripSummary.itemsCount(summary.noBillSummary.count)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground mb-0.5">{t.tripSummary.grandTotal}</div>
                    <div className={`font-num font-bold tabular-nums text-sm ${summary.noBillSummary.isOverLimit ? "text-destructive" : ""}`}>
                      {fmtDisplay(summary.noBillSummary.totalAmountLak)}
                    </div>
                    {useDisplay && <div className="text-xs text-muted-foreground/70">≈ {formatMoney(summary.noBillSummary.totalAmountLak)}</div>}
                  </div>
                </div>

                {/* Cap indicator */}
                {summary.noBillSummary.limitLak != null && (
                  <div className="flex items-center justify-between py-2 border-t border-border/50">
                    <span className="text-xs text-muted-foreground">{t.tripSummary.maxLimit}</span>
                    <span className={`text-sm font-num font-bold tabular-nums ${summary.noBillSummary.isOverLimit ? "text-destructive" : "text-foreground"}`}>
                      {formatMoney(summary.noBillSummary.limitLak)}
                    </span>
                  </div>
                )}

                {/* Individual expense rows */}
                {summary.noBillSummary.expenses.length > 0 && (
                  <div className="space-y-2 pt-1 border-t border-border/50">
                    {summary.noBillSummary.expenses.map((exp) => (
                      <div key={exp.id} className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{exp.description || "—"}</div>
                          <div className="text-xs text-muted-foreground">
                            {format(parseLocalDate(exp.expenseDate), "dd/MM/yyyy")}
                            {exp.recordedBy && <span> · {exp.recordedBy}</span>}
                            {displayNote(exp.remark) && <span> · {displayNote(exp.remark)}</span>}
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
                    ))}
                  </div>
                )}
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
          {summary.days.length > 0 && (
            <div className="space-y-4">
              <h3 className="font-bold">{t.tripSummary.expenseDetail}</h3>
              {summary.days.map(day => (
                <div key={day.dayNumber} className="space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-1">
                    {t.tripSummary.dayLabel(day.dayNumber)}{" "}
                    {useDisplay ? (
                      <>
                        {fmtOrig(toDisplay(day.totalLak), displayCurrency)}{" "}
                        <span className="font-normal opacity-60">≈ {formatMoney(day.totalLak)}</span>
                      </>
                    ) : formatMoney(day.totalLak)}
                  </div>
                  {day.expenses.map(exp => {
                    const firstAttachment = exp.attachments && exp.attachments.length > 0 ? exp.attachments[0] : null;
                    const isImageReceipt = firstAttachment?.fileType?.startsWith("image/");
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
                          <div className="text-sm font-medium truncate flex items-center gap-1.5">
                            {exp.isAutoGenerated && (
                              <Lock className="w-3 h-3 text-amber-500 shrink-0" data-testid={`summary-auto-lock-${exp.id}`} />
                            )}
                            <span className="truncate">{exp.description || "—"}</span>
                          </div>
                          <div className="text-xs text-muted-foreground">{exp.categoryName ?? "—"}</div>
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
              ))}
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

      {/* Printable Report */}
      <PrintableReport summary={summary} trip={trip ?? null} />
    </ErrorBoundary>
  );
}
