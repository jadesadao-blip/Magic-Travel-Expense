import React, { useState } from "react";
import { format, parseISO } from "date-fns";
import {
  useGetTripPerDiem,
  getGetTripPerDiemQueryKey,
  useGeneratePerDiem,
  usePatchPerDiemRecord,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";

interface PerDiemSectionProps {
  tripId: number;
}

function formatMoney(val: number) {
  return new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";
}

export default function PerDiemSection({ tripId }: PerDiemSectionProps) {
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [expandedUsers, setExpandedUsers] = useState<Set<string>>(new Set());
  const [editingRecord, setEditingRecord] = useState<number | null>(null);
  const [editRate, setEditRate] = useState<string>("");

  const { data, isLoading, isError, refetch } = useGetTripPerDiem(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripPerDiemQueryKey(tripId) },
  });

  const generateMutation = useGeneratePerDiem();
  const patchMutation = usePatchPerDiemRecord();

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getGetTripPerDiemQueryKey(tripId) });

  const handleGenerate = async () => {
    try {
      const result = await generateMutation.mutateAsync({ tripId });
      toast({
        title: t.cardPerDiem.generateSuccessTitle,
        description: t.cardPerDiem.generateSuccessDesc(result.generated),
      });
      await invalidate();
    } catch {
      toast({
        variant: "destructive",
        title: t.common.errorTitle,
        description: t.cardPerDiem.generateFailDesc,
      });
    }
  };

  const handleToggleHalfDay = async (recordId: number, current: boolean) => {
    try {
      await patchMutation.mutateAsync({
        recordId,
        data: { isHalfDay: !current },
      });
      await invalidate();
    } catch {
      toast({
        variant: "destructive",
        title: t.common.errorTitle,
        description: t.cardPerDiem.updateFailDesc,
      });
    }
  };

  const handleSaveRate = async (recordId: number) => {
    const rate = parseFloat(editRate);
    if (isNaN(rate) || rate < 0) {
      toast({ variant: "destructive", title: t.common.errorTitle, description: t.cardPerDiem.rateInvalidDesc });
      return;
    }
    try {
      await patchMutation.mutateAsync({ recordId, data: { rateUsed: rate } });
      setEditingRecord(null);
      await invalidate();
    } catch {
      toast({ variant: "destructive", title: t.common.errorTitle, description: t.cardPerDiem.updateFailDesc });
    }
  };

  const toggleUser = (key: string) => {
    setExpandedUsers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        <h3 className="font-bold">Per Diem</h3>
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-3" data-testid="per-diem-error">
        <h3 className="font-bold">Per Diem</h3>
        <div className="bg-destructive/10 border border-destructive/30 rounded-xl p-4 text-center">
          <p className="text-sm text-destructive font-medium">{t.cardPerDiem.loadFailTitle}</p>
          <p className="text-xs text-muted-foreground mt-1">{t.cardPerDiem.loadFailHint}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => refetch()}
            className="mt-3 h-7 text-xs"
            data-testid="per-diem-retry-button"
          >
            {t.common.retry}
          </Button>
        </div>
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const hasRecords = data.byUser.length > 0;

  return (
    <div className="space-y-3" data-testid="per-diem-section">
      <div className="flex items-center justify-between">
        <h3 className="font-bold">Per Diem</h3>
        {data.enabled && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleGenerate}
            disabled={generateMutation.isPending}
            data-testid="button-generate-per-diem"
            className="h-8 text-xs gap-1.5"
          >
            {generateMutation.isPending ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
            {hasRecords ? t.cardPerDiem.regenerate : t.cardPerDiem.generate}
          </Button>
        )}
      </div>

      {!data.enabled && (
        <div className="bg-muted/50 rounded-xl border border-border/50 p-4 text-center">
          <p className="text-sm text-muted-foreground">{t.cardPerDiem.disabled}</p>
        </div>
      )}

      {data.enabled && !hasRecords && (
        <div className="bg-muted/50 rounded-xl border border-border/50 p-4 text-center">
          <p className="text-sm text-muted-foreground mb-2">{t.cardPerDiem.empty}</p>
          <p className="text-xs text-muted-foreground">{t.cardPerDiem.emptyHint}</p>
        </div>
      )}

      {data.enabled && hasRecords && (
        <>
          {/* Total summary card */}
          <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-primary" />
              <span className="text-sm font-medium">{t.cardPerDiem.totalLabel}</span>
            </div>
            <span className="font-num font-bold tabular-nums text-primary" data-testid="per-diem-total">
              {formatMoney(data.totalLak)}
            </span>
          </div>

          {/* Per-user breakdown */}
          <div className="space-y-2">
            {data.byUser.map((user) => {
              const userKey = String(user.userId ?? `anon_${user.userName}`);
              const isExpanded = expandedUsers.has(userKey);

              return (
                <div
                  key={userKey}
                  className="bg-card rounded-xl border border-border/50 overflow-hidden"
                  data-testid={`per-diem-user-${userKey}`}
                >
                  {/* User row — click to expand */}
                  <button
                    className="w-full flex items-center justify-between p-4 text-left hover:bg-muted/20 transition-colors"
                    onClick={() => toggleUser(userKey)}
                    data-testid={`per-diem-user-toggle-${userKey}`}
                  >
                    <div className="flex items-center gap-2">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      )}
                      <span className="text-sm font-medium">{user.userName}</span>
                      <span className="text-xs text-muted-foreground">
                        {t.cardPerDiem.dayCount(user.records.length)}
                      </span>
                    </div>
                    <span className="font-num font-bold tabular-nums text-sm">
                      {formatMoney(user.totalLak)}
                    </span>
                  </button>

                  {/* Expanded day records */}
                  {isExpanded && (
                    <div className="border-t border-border/30">
                      <div className="px-4 py-1 bg-muted/20 grid grid-cols-[1fr_auto_auto_auto] gap-2 text-xs text-muted-foreground font-medium uppercase tracking-wide">
                        <span>{t.cardPerDiem.colDate}</span>
                        <span className="text-center">{t.cardPerDiem.colHalfDay}</span>
                        <span className="text-right">{t.cardPerDiem.colRate}</span>
                        <span className="text-right">{t.cardPerDiem.colAmount}</span>
                      </div>
                      {user.records.map((rec) => {
                        const isEditing = editingRecord === rec.id;
                        const isPatchPending =
                          patchMutation.isPending && patchMutation.variables?.recordId === rec.id;

                        return (
                          <div
                            key={rec.id}
                            className="px-4 py-2.5 border-t border-border/20 grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center"
                            data-testid={`per-diem-record-${rec.id}`}
                          >
                            {/* Date */}
                            <span className="text-sm">
                              {format(parseISO(rec.expenseDate), "dd/MM/yyyy")}
                            </span>

                            {/* Half-day toggle */}
                            <button
                              className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                                rec.isHalfDay
                                  ? "bg-warning/20 border-warning/40 text-warning-foreground font-semibold"
                                  : "bg-muted border-border text-muted-foreground"
                              }`}
                              onClick={() => handleToggleHalfDay(rec.id, rec.isHalfDay)}
                              disabled={isPatchPending}
                              data-testid={`per-diem-halfday-${rec.id}`}
                            >
                              {isPatchPending && patchMutation.variables?.data?.isHalfDay !== undefined ? (
                                <Loader2 className="w-3 h-3 animate-spin inline" />
                              ) : rec.isHalfDay ? (
                                "½"
                              ) : (
                                t.cardPerDiem.fullDay
                              )}
                            </button>

                            {/* Rate — editable */}
                            {isEditing ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  className="w-20 text-xs border rounded px-1.5 py-0.5 font-num bg-background"
                                  value={editRate}
                                  onChange={(e) => setEditRate(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleSaveRate(rec.id);
                                    if (e.key === "Escape") setEditingRecord(null);
                                  }}
                                  autoFocus
                                  data-testid={`per-diem-rate-input-${rec.id}`}
                                />
                                <button
                                  className="text-xs text-primary font-semibold"
                                  onClick={() => handleSaveRate(rec.id)}
                                  disabled={patchMutation.isPending}
                                  data-testid={`per-diem-rate-save-${rec.id}`}
                                >
                                  {patchMutation.isPending ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    t.common.save
                                  )}
                                </button>
                                <button
                                  className="text-xs text-muted-foreground"
                                  onClick={() => setEditingRecord(null)}
                                >
                                  {t.common.cancel}
                                </button>
                              </div>
                            ) : (
                              <button
                                className="text-right font-num text-xs tabular-nums text-muted-foreground hover:text-foreground hover:underline transition-colors"
                                onClick={() => {
                                  setEditingRecord(rec.id);
                                  setEditRate(String(rec.rateUsed));
                                }}
                                data-testid={`per-diem-rate-${rec.id}`}
                              >
                                {new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(rec.rateUsed)}
                              </button>
                            )}

                            {/* Amount */}
                            <span className="text-right font-num font-bold text-sm tabular-nums">
                              {formatMoney(rec.amountLak)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
