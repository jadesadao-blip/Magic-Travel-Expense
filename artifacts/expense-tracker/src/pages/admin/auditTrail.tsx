import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useGetCurrentUser, customFetch, ApiError } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft,
  ShieldAlert,
  ClipboardList,
  Search,
  User,
  FileSpreadsheet,
  Download,
} from "lucide-react";
import { parseLocalDate } from "@/lib/date";
import { useI18n } from "@/i18n";

interface ExportLog {
  id: number;
  userId: number;
  exportedAt: string;
  filters: {
    from: string | null;
    to: string | null;
    statuses: string[];
  };
  tripCount: number;
  expenseCount: number;
  displayName: string | null;
}

async function fetchExportHistory(): Promise<ExportLog[]> {
  try {
    return await customFetch<ExportLog[]>("/api/export/history");
  } catch (err) {
    if (err instanceof ApiError) {
      throw new Error((err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`, { cause: err });
    }
    throw err;
  }
}

function formatDate(d: string | null): string {
  if (!d) return "—";
  try {
    return parseLocalDate(d).toLocaleDateString("lo-LA", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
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

export default function AdminAuditTrail() {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const [userFilter, setUserFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const isAdmin =
    currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const { data: logs = [], isLoading: logsLoading, isError: logsError, refetch: logsRefetch } = useQuery<ExportLog[]>({
    queryKey: ["/api/export/history"],
    queryFn: fetchExportHistory,
    enabled: isAdmin,
  });

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">{t.adminMisc.noAccessTitle}</p>
        <p className="text-sm text-muted-foreground">{t.adminMisc.adminOnly}</p>
        <button
          onClick={() => setLocation("/dashboard")}
          className="text-sm px-4 py-2 rounded-lg border border-border hover:bg-muted"
        >
          {t.common.back}
        </button>
      </div>
    );
  }

  const filtered = logs.filter((log) => {
    if (userFilter.trim()) {
      const q = userFilter.trim().toLowerCase();
      if (!(log.displayName ?? "").toLowerCase().includes(q)) return false;
    }
    if (dateFrom || dateTo) {
      const d = new Date(log.exportedAt);
      const localDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (dateFrom && localDate < dateFrom) return false;
      if (dateTo && localDate > dateTo) return false;
    }
    return true;
  });

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/dashboard")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-primary" />
          <div>
            <h1 className="text-xl font-bold">Audit Trail</h1>
            <p className="text-xs text-muted-foreground">
              {t.adminMisc.auditSubtitle}
            </p>
          </div>
        </div>
      </div>

      <Card className="border-border/60">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Search className="w-4 h-4 text-primary" />
            {t.adminMisc.searchFilter}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <Input
              data-testid="audit-user-filter"
              type="text"
              placeholder={t.adminMisc.searchPlaceholder}
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="pl-8 h-9 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{t.adminMisc.dateFrom}</Label>
              <Input
                data-testid="audit-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">{t.adminMisc.dateTo}</Label>
              <Input
                data-testid="audit-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-9 text-sm"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/60">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Download className="w-4 h-4 text-primary" />
              {t.adminMisc.excelDownloads}
            </CardTitle>
            {!logsLoading && (
              <span className="text-xs text-muted-foreground font-num">
                {t.adminMisc.itemsCount(filtered.length)}
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {logsLoading ? (
            <div className="flex items-center justify-center py-8">
              <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          ) : logsError ? (
            <div data-testid="audit-trail-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
              <button
                data-testid="audit-trail-retry-button"
                onClick={() => logsRefetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                {t.common.retry}
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
              <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                <FileSpreadsheet className="h-5 w-5 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">
                {logs.length === 0
                  ? t.adminMisc.noHistory
                  : t.adminMisc.noMatch}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filtered.map((log) => {
                const statuses = log.filters.statuses ?? [];
                return (
                  <div
                    key={log.id}
                    data-testid="audit-export-entry"
                    className="py-3.5 first:pt-0 last:pb-0 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-semibold text-muted-foreground">
                          {formatDateTime(log.exportedAt)}
                        </p>
                        {log.displayName && (
                          <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                            <User className="w-3.5 h-3.5 shrink-0 text-primary" />
                            {log.displayName}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 flex items-center gap-3 text-right">
                        <div className="text-center">
                          <p className="text-base font-extrabold font-num tabular-nums text-primary leading-tight">
                            {log.tripCount.toLocaleString()}
                          </p>
                          <p className="text-[10px] text-muted-foreground leading-tight">{t.adminMisc.trips}</p>
                        </div>
                        <div className="text-center">
                          <p className="text-base font-extrabold font-num tabular-nums text-primary leading-tight">
                            {log.expenseCount.toLocaleString()}
                          </p>
                          <p className="text-[10px] text-muted-foreground leading-tight">{t.adminMisc.expenses}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      {(log.filters.from || log.filters.to) && (
                        <span className="font-num">
                          {formatDate(log.filters.from)} — {formatDate(log.filters.to)}
                        </span>
                      )}
                      {!log.filters.from && !log.filters.to && (
                        <span>{t.adminMisc.allPeriods}</span>
                      )}
                      {statuses.length === 0 ? (
                        <span>{t.adminMisc.allStatuses}</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {statuses.map((s) => (
                            <span
                              key={s}
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground"
                            >
                              {t.adminMisc.statusLabels[s] ?? s}
                            </span>
                          ))}
                        </div>
                      )}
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
