import React, { useState, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { ArrowLeft, ShieldAlert, FileSpreadsheet, Search, Download, Calendar, Tag, History, RotateCcw, User, X } from "lucide-react";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseLocalDate } from "@/lib/date";
import { useI18n } from "@/i18n";


const ALL_STATUSES = ["DRAFT", "ACTIVE", "SUBMITTED", "APPROVED", "REJECTED", "CLEARED"];

interface PreviewResult {
  tripCount: number;
  expenseCount: number;
  dateRange: { from: string | null; to: string | null };
  statuses: string[];
}

interface ExportLog {
  id: number;
  userId: number;
  exportedAt: string;
  filters: {
    from: string | null;
    to: string | null;
    statuses: string[];
  };
  format?: "EXCEL" | "PDF";
  tripCount: number;
  expenseCount: number;
  displayName: string | null;
}

function formatDate(d: string | null): string {
  if (!d) return "—";
  try {
    return parseLocalDate(d).toLocaleDateString("lo-LA", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return d;
  }
}

function formatDateTime(d: string): string {
  try {
    return new Date(d).toLocaleString("lo-LA", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return d;
  }
}

function buildQueryString(params: {
  from: string;
  to: string;
  statuses: string[];
}): string {
  const q = new URLSearchParams();
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  for (const s of params.statuses) q.append("status", s);
  return q.toString();
}

export default function FinanceExportPage() {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const [history, setHistory] = useState<ExportLog[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyUpdatedAt, setHistoryUpdatedAt] = useState(0);
  const [historyUserId, setHistoryUserId] = useState<string>("");
  const [historyDateFrom, setHistoryDateFrom] = useState("");
  const [historyDateTo, setHistoryDateTo] = useState("");
  const [historyFormat, setHistoryFormat] = useState<"ALL" | "EXCEL" | "PDF">("ALL");

  const canAccess =
    currentUser?.role === "FINANCE" ||
    currentUser?.role === "ADMIN" ||
    currentUser?.role === "SUPER_ADMIN";

  const isAdmin =
    currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const historyRefreshIndicator = useLastRefreshed(historyLoading, historyUpdatedAt);

  const fetchHistory = useCallback(async (opts?: { userId?: string; since?: string }) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const q = new URLSearchParams();
      const sinceDate = opts?.since || (() => {
        const d = new Date();
        d.setDate(d.getDate() - 90);
        return d.toISOString().split("T")[0];
      })();
      q.set("since", sinceDate);
      if (opts?.userId) q.set("userId", opts.userId);
      const res = await fetch(`/api/export/history?${q.toString()}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error((d as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const data = await res.json() as ExportLog[];
      setHistory(data);
      setHistoryUpdatedAt(Date.now());
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : t.pageFinanceExport.loadHistoryFailed);
    } finally {
      setHistoryLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!canAccess) return;
    fetchHistory({ since: historyDateFrom || undefined });
    const interval = setInterval(() => {
      fetchHistory({ since: historyDateFrom || undefined });
    }, 60_000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccess, historyDateFrom, fetchHistory]);


  function toggleStatus(s: string) {
    setSelectedStatuses((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s],
    );
    setPreview(null);
  }

  function applyHistoryFilters(log: ExportLog) {
    setFrom(log.filters.from ?? "");
    setTo(log.filters.to ?? "");
    setSelectedStatuses(log.filters.statuses ?? []);
    setPreview(null);
    setPreviewError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handlePreview() {
    setPreviewing(true);
    setPreviewError(null);
    setPreview(null);
    try {
      const qs = buildQueryString({ from, to, statuses: selectedStatuses });
      const res = await fetch(`/api/export/excel/preview${qs ? `?${qs}` : ""}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error((d as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const data = await res.json() as PreviewResult;
      setPreview(data);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Failed to load preview");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleDownload() {
    setDownloading(true);
    try {
      const qs = buildQueryString({ from, to, statuses: selectedStatuses });
      const url = `/api/export/excel${qs ? `?${qs}` : ""}`;
      const res = await fetch(url);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error((d as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const anchor = document.createElement("a");
      const now = new Date().toISOString().split("T")[0];
      anchor.href = URL.createObjectURL(blob);
      anchor.download = `trips_batch_${now}.xlsx`;
      anchor.click();
      URL.revokeObjectURL(anchor.href);
      await fetchHistory({ userId: historyUserId || undefined, since: historyDateFrom || undefined });
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setDownloading(false);
    }
  }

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
        <p className="text-base font-semibold">{t.pageFinanceExport.noAccess}</p>
        <p className="text-sm text-muted-foreground">{t.pageFinanceExport.noAccessHint}</p>
        <button
          onClick={() => setLocation("/dashboard")}
          className="text-sm px-4 py-2 rounded-lg border border-border hover:bg-muted"
        >
          {t.common.back}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400 max-w-xl">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/dashboard")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-bold">{t.pageFinanceExport.title}</h1>
          <p className="text-xs text-muted-foreground">{t.pageFinanceExport.subtitle}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Tag className="w-4 h-4 text-primary" />
            {t.pageFinanceExport.tripStatus}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="flex flex-wrap gap-2">
            {ALL_STATUSES.map((s) => {
              const active = selectedStatuses.includes(s);
              return (
                <button
                  key={s}
                  onClick={() => toggleStatus(s)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-muted-foreground border-border hover:border-primary hover:text-primary"
                  }`}
                >
                  {t.status.badge[s] ?? s}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground mt-2">
            {selectedStatuses.length === 0
              ? t.pageFinanceExport.noStatusSelected
              : t.pageFinanceExport.statusSelectedCount(selectedStatuses.length)}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Calendar className="w-4 h-4 text-primary" />
            {t.pageFinanceExport.dateRange}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0 grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="from-date" className="text-xs">{t.pageFinanceExport.from}</Label>
            <Input
              id="from-date"
              type="date"
              value={from}
              onChange={(e) => { setFrom(e.target.value); setPreview(null); }}
              className="text-sm h-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="to-date" className="text-xs">{t.pageFinanceExport.to}</Label>
            <Input
              id="to-date"
              type="date"
              value={to}
              onChange={(e) => { setTo(e.target.value); setPreview(null); }}
              className="text-sm h-9"
            />
          </div>
        </CardContent>
      </Card>

      <Button
        onClick={handlePreview}
        disabled={previewing}
        className="w-full gap-2"
        variant="secondary"
      >
        {previewing ? (
          <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          <Search className="w-4 h-4" />
        )}
        {previewing ? t.pageFinanceExport.checking : t.pageFinanceExport.previewBeforeDownload}
      </Button>

      {previewError && (
        <p className="text-sm text-destructive text-center">{previewError}</p>
      )}

      {preview && (
        <Card
          data-testid="export-preview-card"
          className="border-primary/30 bg-primary/5 animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-primary">
              <FileSpreadsheet className="w-4 h-4" />
              {t.pageFinanceExport.exportSummary}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border/60 bg-background p-3 text-center">
                <p className="text-2xl font-extrabold font-num tabular-nums text-primary leading-tight">
                  {preview.tripCount.toLocaleString()}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">{t.pageFinanceExport.tripsLabel}</p>
              </div>
              <div className="rounded-lg border border-border/60 bg-background p-3 text-center">
                <p className="text-2xl font-extrabold font-num tabular-nums text-primary leading-tight">
                  {preview.expenseCount.toLocaleString()}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">{t.pageFinanceExport.expensesLabel}</p>
              </div>
            </div>

            <div className="rounded-lg border border-border/60 bg-background px-3 py-2.5 space-y-1">
              <p className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wide">{t.pageFinanceExport.dateRange}</p>
              <p className="text-sm font-semibold font-num">
                {preview.dateRange.from
                  ? `${formatDate(preview.dateRange.from)} — ${formatDate(preview.dateRange.to)}`
                  : "—"}
              </p>
            </div>

            {preview.statuses.length > 0 && (
              <div className="rounded-lg border border-border/60 bg-background px-3 py-2.5 space-y-1.5">
                <p className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wide">{t.pageFinanceExport.includedStatuses}</p>
                <div className="flex flex-wrap gap-1.5">
                  {preview.statuses.map((s) => (
                    <span
                      key={s}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary"
                    >
                      {t.status.badge[s] ?? s}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {preview.tripCount === 0 && (
              <p className="text-sm text-muted-foreground text-center py-2">
                {t.pageFinanceExport.noTripsMatch}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Button
        onClick={handleDownload}
        disabled={!preview || preview.tripCount === 0 || downloading}
        className="w-full gap-2"
        data-testid="download-excel-btn"
      >
        {downloading ? (
          <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        {downloading ? t.pageFinanceExport.downloading : t.pageFinanceExport.downloadExcel}
      </Button>

      <Card data-testid="export-history-card">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <History className="w-4 h-4 text-primary" />
            {t.pageFinanceExport.exportHistory}
            <RefreshIndicator {...historyRefreshIndicator} />
          </CardTitle>
          <div className="space-y-2 mt-2">
            {isAdmin && (
              <div className="relative">
                <User className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  data-testid="history-user-filter"
                  value={historyUserId}
                  onChange={(e) => setHistoryUserId(e.target.value)}
                  placeholder={t.pageFinanceExport.searchByName}
                  className="w-full pl-8 pr-3 h-8 text-xs rounded-md border border-input bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">{t.pageFinanceExport.dateFrom}</Label>
                <Input
                  data-testid="history-date-from"
                  type="date"
                  value={historyDateFrom}
                  onChange={(e) => setHistoryDateFrom(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">{t.pageFinanceExport.dateTo}</Label>
                <Input
                  data-testid="history-date-to"
                  type="date"
                  value={historyDateTo}
                  onChange={(e) => setHistoryDateTo(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>
            {(historyDateFrom || historyDateTo) && (
              <Button
                variant="ghost"
                size="sm"
                data-testid="history-date-clear"
                onClick={() => {
                  setHistoryDateFrom("");
                  setHistoryDateTo("");
                }}
                className="h-7 px-2 gap-1 text-xs text-muted-foreground"
              >
                <X className="w-3 h-3" />
                {t.pageFinanceExport.clearDates}
              </Button>
            )}
            <div className="flex items-center gap-1.5" data-testid="history-format-filter">
              {(["ALL", "EXCEL", "PDF"] as const).map((fmt) => {
                const active = historyFormat === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    data-testid={`history-format-${fmt.toLowerCase()}`}
                    aria-pressed={active}
                    onClick={() => setHistoryFormat(fmt)}
                    className={`text-[11px] font-semibold px-3 py-1 rounded-full border transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:border-primary hover:text-primary"
                    }`}
                  >
                    {fmt === "ALL" ? t.common.all : fmt}
                  </button>
                );
              })}
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {historyLoading ? (
            <div className="flex items-center justify-center py-6">
              <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          ) : historyError ? (
            <div data-testid="history-error" className="flex flex-col items-center gap-3 py-4 text-center">
              <p className="text-sm text-destructive">{historyError}</p>
              <button
                data-testid="history-retry-button"
                onClick={() => fetchHistory({ since: historyDateFrom || undefined })}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                {t.common.retry}
              </button>
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              {t.pageFinanceExport.noDownloadHistory}
            </p>
          ) : (() => {
              const filtered = history.filter((log) => {
                if (isAdmin && historyUserId) {
                  const name = (log.displayName ?? "").toLowerCase();
                  if (!name.includes(historyUserId.toLowerCase())) return false;
                }
                if (historyDateFrom || historyDateTo) {
                  const d = new Date(log.exportedAt);
                  const localDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                  if (historyDateFrom && localDate < historyDateFrom) return false;
                  if (historyDateTo && localDate > historyDateTo) return false;
                }
                if (historyFormat !== "ALL") {
                  if ((log.format ?? "EXCEL") !== historyFormat) return false;
                }
                return true;
              });
              if (filtered.length === 0) {
                return (
                  <p className="text-sm text-muted-foreground text-center py-4">
                    {t.pageFinanceExport.noMatchingRecords}
                  </p>
                );
              }
              return (
            <div className="divide-y divide-border">
              {filtered.map((log) => {
                const statuses = log.filters.statuses ?? [];
                return (
                  <div
                    key={log.id}
                    data-testid="export-history-item"
                    data-filters-from={log.filters.from ?? ""}
                    className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-semibold text-muted-foreground">
                          {formatDateTime(log.exportedAt)}
                        </p>
                        <span
                          data-testid="export-history-format"
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            log.format === "PDF"
                              ? "bg-red-100 text-red-700"
                              : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {log.format ?? "EXCEL"}
                        </span>
                      </div>
                      {log.displayName && (
                        <p className="flex items-center gap-1 text-[11px] font-semibold text-foreground">
                          <User className="w-3 h-3 shrink-0 text-primary" />
                          {log.displayName}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span className="font-num">
                          {log.tripCount.toLocaleString()} {t.pageFinanceExport.tripsLabel}
                        </span>
                        <span className="font-num">
                          {log.expenseCount.toLocaleString()} {t.pageFinanceExport.expensesLabel}
                        </span>
                      </div>
                      {(log.filters.from || log.filters.to) && (
                        <p className="text-[11px] text-muted-foreground font-num">
                          {formatDate(log.filters.from)} — {formatDate(log.filters.to)}
                        </p>
                      )}
                      {statuses.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {statuses.map((s) => (
                            <span
                              key={s}
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground"
                            >
                              {t.status.badge[s] ?? s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      data-testid="rerun-export-btn"
                      onClick={() => applyHistoryFilters(log)}
                      className="shrink-0 flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline mt-0.5"
                      title={t.pageFinanceExport.rerunTitle}
                    >
                      <RotateCcw className="w-3 h-3" />
                      {t.pageFinanceExport.rerun}
                    </button>
                  </div>
                );
              })}
            </div>
          );
          })()}
        </CardContent>
      </Card>
    </div>
  );
}
