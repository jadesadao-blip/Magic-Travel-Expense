import React, { useMemo, useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetTrip, getGetTripQueryKey,
  useGetTripTimeline, getGetTripTimelineQueryKey,
  useGetCurrentUser, getGetCurrentUserQueryKey,
  useTransitionTripStatus,
  getListTripsQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { ArrowLeft, Receipt, Plus, TrendingDown, TrendingUp, Minus, CheckCircle, XCircle, Banknote, SendHorizonal, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { categoryLabel } from "@/lib/utils";
import ExpenseEntryModal from "@/components/ExpenseEntryModal";
import EditExpenseModal from "@/components/EditExpenseModal";
import type { Expense } from "@workspace/api-client-react";

const CATEGORY_DOT_COLORS = [
  "bg-blue-500",
  "bg-violet-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-cyan-500",
  "bg-orange-500",
  "bg-pink-500",
  "bg-teal-500",
  "bg-indigo-500",
];

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "DRAFT":
      return <Badge variant="secondary" className="text-xs px-2 py-0.5 font-semibold shrink-0">ຮ່າງ</Badge>;
    case "ACTIVE":
      return <Badge className="text-xs px-2 py-0.5 font-semibold bg-success text-success-foreground hover:bg-success/90 shrink-0">ດຳເນີນການ</Badge>;
    case "SUBMITTED":
      return <Badge className="text-xs px-2 py-0.5 font-semibold border border-warning/60 text-warning bg-warning/10 shrink-0">ລໍຖ້າກວດ</Badge>;
    case "APPROVED":
      return <Badge className="text-xs px-2 py-0.5 font-semibold border border-blue-500/60 text-blue-500 bg-blue-500/10 shrink-0">ອະນຸມັດແລ້ວ</Badge>;
    case "CLEARED":
      return <Badge className="text-xs px-2 py-0.5 font-semibold border border-primary/60 text-primary bg-primary/10 shrink-0">ສຳເລັດ</Badge>;
    default:
      return <Badge variant="secondary" className="text-xs shrink-0">{status}</Badge>;
  }
}

export default function TripDetail() {
  const [, params] = useRoute("/trips/:id");
  const tripId = Number(params?.id);
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [reassignExpense, setReassignExpense] = useState<Expense | null>(null);

  const { data: trip, isLoading: isLoadingTrip } = useGetTrip(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripQueryKey(tripId) }
  });

  const { data: timeline, isLoading: isLoadingTimeline } = useGetTripTimeline(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripTimelineQueryKey(tripId) }
  });

  const { data: currentUser } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() }
  });

  const transitionMutation = useTransitionTripStatus();

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('en-LA', {
      style: 'currency',
      currency: 'LAK',
      maximumFractionDigits: 0
    }).format(val).replace('LAK', '₭');
  };

  const formatMoneyCompact = (val: number) => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M₭`;
    if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}K₭`;
    return `${sign}${abs}₭`;
  };

  const categoryColorMap = useMemo(() => {
    const colorMap = new Map<number, string>();
    (trip?.categories ?? []).forEach((cat, idx) => {
      colorMap.set(cat.id, CATEGORY_DOT_COLORS[idx % CATEGORY_DOT_COLORS.length]);
    });
    return colorMap;
  }, [trip]);

  function transition(status: string) {
    transitionMutation.mutate(
      { tripId, data: { status: status as never } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(tripId) });
          queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
        },
      },
    );
  }

  if (isLoadingTrip || isLoadingTimeline) {
    return <div className="p-4 space-y-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-60 w-full" /></div>;
  }

  if (!trip) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center px-6">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Receipt className="w-8 h-8 text-muted-foreground" />
        </div>
        <h2 className="text-base font-bold mb-1">ບໍ່ພົບລາຍການເດີນທາງ</h2>
        <p className="text-sm text-muted-foreground mb-6">
          ລາຍການນີ້ອາດຖືກລຶບ ຫຼື ທ່ານບໍ່ມີສິດເຂົ້າເຖິງ
        </p>
        <Button variant="outline" onClick={() => setLocation("/trips")}>
          <ArrowLeft className="w-4 h-4 mr-1.5" />
          ກັບໄປລາຍການເດີນທາງ
        </Button>
      </div>
    );
  }

  const status = trip.status;
  const isOwner = trip.ownerId === currentUser?.id;
  const isManager = currentUser?.role === "MANAGER" || currentUser?.role === "ADMIN";
  const isFinance = currentUser?.role === "FINANCE" || currentUser?.role === "ADMIN";
  const isLocked = status === "SUBMITTED" || status === "APPROVED" || status === "CLEARED";
  const isOverBudget = trip.totalSpent > trip.totalBudget;
  const isPending = transitionMutation.isPending;

  function getDayStatus(totalLak: number, dailyBudget: number) {
    if (dailyBudget <= 0) return "neutral";
    const perc = totalLak / dailyBudget;
    if (perc > 1) return "over";
    if (perc > 0.8) return "warning";
    return "good";
  }

  return (
    <div className="space-y-6 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => setLocation("/trips")} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold truncate max-w-[200px]">{trip.tripName}</h1>
            <p className="text-xs text-muted-foreground">
              {format(new Date(trip.startDate), 'dd/MM/yyyy')} - {format(new Date(trip.endDate), 'dd/MM/yyyy')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={status} />
          <Link href={`/trips/${tripId}/summary`}>
            <Badge variant="outline" className="cursor-pointer hover:bg-muted">ສະຫຼຸບ</Badge>
          </Link>
        </div>
      </div>

      {/* ── Status Action Bar ── */}
      {/* Employee: DRAFT → ACTIVE */}
      {isOwner && status === "DRAFT" && (
        <Button
          data-testid="btn-start-trip"
          className="w-full flex items-center gap-2"
          onClick={() => transition("ACTIVE")}
          disabled={isPending}
        >
          <Play className="w-4 h-4" />
          ເລີ່ມເດີນທາງ
        </Button>
      )}

      {/* Employee: ACTIVE → SUBMITTED */}
      {isOwner && status === "ACTIVE" && (
        <div className="space-y-2">
          <Button
            data-testid="btn-add-expense"
            className="w-full flex items-center gap-2"
            onClick={() => setExpenseModalOpen(true)}
          >
            <Plus className="w-4 h-4" />
            ບັນທຶກລາຍຈ່າຍ
          </Button>
          <Button
            data-testid="btn-submit-trip"
            variant="outline"
            className="w-full flex items-center gap-2 border-warning/50 text-warning hover:bg-warning/10"
            onClick={() => transition("SUBMITTED")}
            disabled={isPending}
          >
            <SendHorizonal className="w-4 h-4" />
            ສົ່ງຂໍອະນຸມັດ
          </Button>
        </div>
      )}

      {/* Employee: DRAFT (no trip started yet - quick add) */}
      {isOwner && status === "DRAFT" && (
        <p className="text-xs text-muted-foreground text-center -mt-3">ກົດ "ເລີ່ມເດີນທາງ" ເພື່ອເລີ່ມບັນທຶກຄ່າໃຊ້ຈ່າຍ</p>
      )}

      {/* Manager: SUBMITTED → APPROVED or → DRAFT (reject) */}
      {isManager && status === "SUBMITTED" && (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-warning uppercase tracking-wide">ລໍຖ້າການອະນຸມັດຈາກທ່ານ</p>
          {trip.ownerName && (
            <p className="text-xs text-muted-foreground">ຜູ້ຍື່ນ: <span className="font-semibold text-foreground">{trip.ownerName}</span></p>
          )}
          <div className="flex gap-2">
            <Button
              data-testid="btn-approve-trip"
              className="flex-1 flex items-center justify-center gap-2 bg-success text-success-foreground hover:bg-success/90"
              onClick={() => transition("APPROVED")}
              disabled={isPending}
            >
              <CheckCircle className="w-4 h-4" />
              ອະນຸມັດ
            </Button>
            <Button
              data-testid="btn-reject-trip"
              variant="outline"
              className="flex-1 flex items-center justify-center gap-2 border-destructive/50 text-destructive hover:bg-destructive/10"
              onClick={() => transition("DRAFT")}
              disabled={isPending}
            >
              <XCircle className="w-4 h-4" />
              ຕີກັບ
            </Button>
          </div>
        </div>
      )}

      {/* Manager: can also reject from APPROVED state */}
      {isManager && status === "APPROVED" && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-blue-500 uppercase tracking-wide">ອະນຸມັດແລ້ວ — ລໍຖ້າການສະສາງ</p>
          <Button
            data-testid="btn-reject-approved-trip"
            variant="outline"
            className="w-full flex items-center justify-center gap-2 border-destructive/50 text-destructive hover:bg-destructive/10"
            onClick={() => transition("DRAFT")}
            disabled={isPending}
          >
            <XCircle className="w-4 h-4" />
            ຍົກເລີກການອະນຸມັດ
          </Button>
        </div>
      )}

      {/* Finance: APPROVED → CLEARED */}
      {isFinance && !isManager && status === "APPROVED" && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-primary uppercase tracking-wide">ລໍຖ້າການສະສາງຈາກທ່ານ</p>
          {trip.ownerName && (
            <p className="text-xs text-muted-foreground">ຜູ້ຍື່ນ: <span className="font-semibold text-foreground">{trip.ownerName}</span></p>
          )}
          <Button
            data-testid="btn-clear-trip"
            className="w-full flex items-center justify-center gap-2"
            onClick={() => transition("CLEARED")}
            disabled={isPending}
          >
            <Banknote className="w-4 h-4" />
            ສະສາງສຳເລັດ
          </Button>
        </div>
      )}

      {/* Finance: APPROVED → CLEARED (also for ADMIN who is both manager and finance) */}
      {isFinance && isManager && status === "APPROVED" && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
          <p className="text-xs font-semibold text-primary uppercase tracking-wide">ອະນຸມັດແລ້ວ — ສໍາເລັດການສະສາງ</p>
          <div className="flex gap-2">
            <Button
              data-testid="btn-clear-trip"
              className="flex-1 flex items-center justify-center gap-2"
              onClick={() => transition("CLEARED")}
              disabled={isPending}
            >
              <Banknote className="w-4 h-4" />
              ສະສາງສຳເລັດ
            </Button>
            <Button
              data-testid="btn-reject-approved-trip"
              variant="outline"
              className="flex-1 flex items-center justify-center gap-2 border-destructive/50 text-destructive hover:bg-destructive/10"
              onClick={() => transition("DRAFT")}
              disabled={isPending}
            >
              <XCircle className="w-4 h-4" />
              ຍົກເລີກ
            </Button>
          </div>
        </div>
      )}

      {/* Locked banner when SUBMITTED/APPROVED/CLEARED */}
      {isLocked && isOwner && (
        <div className="rounded-xl border border-border bg-muted/30 p-3 text-center text-xs text-muted-foreground">
          {status === "SUBMITTED" && "ທຣິບນີ້ຢູ່ໃນຂັ້ນຕອນກວດສອບ — ບໍ່ສາມາດແກ້ໄຂໄດ້"}
          {status === "APPROVED" && "ທຣິບນີ້ໄດ້ຮັບການອະນຸມັດແລ້ວ — ລໍຖ້າການສະສາງ"}
          {status === "CLEARED" && "ທຣິບນີ້ສຳເລັດແລ້ວ"}
        </div>
      )}

      {/* Budget Overview */}
      <Card className="bg-primary text-primary-foreground border border-primary/80">
        <CardContent className="p-5">
          <div className="flex justify-between items-end mb-4">
            <div>
              <div className="text-sm opacity-80 mb-1">ຈ່າຍໄປແລ້ວ</div>
              <div className={`text-2xl font-num font-extrabold tabular-nums ${isOverBudget ? 'text-destructive-foreground bg-destructive px-2 rounded' : ''}`}>
                {formatMoney(trip.totalSpent)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs opacity-80 mb-1">ງົບປະມານ</div>
              <div className="text-lg font-num font-bold tabular-nums">{formatMoney(trip.totalBudget)}</div>
            </div>
          </div>
          <div className="w-full h-2 bg-primary-foreground/20 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${isOverBudget ? 'bg-destructive-foreground' : 'bg-primary-foreground'}`}
              style={{ width: `${Math.min((trip.totalSpent / (trip.totalBudget || 1)) * 100, 100)}%` }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Settlement Summary — shown whenever Category V (Advance Cash) exists */}
      {(() => {
        const reserveCats = (trip.categories ?? []).filter(c => c.categoryName.startsWith("V."));
        if (reserveCats.length === 0) return null;
        const totalAdvance = reserveCats.reduce((s, c) => s + c.allocatedAmountLak, 0);
        const totalExpenses = trip.totalSpent;
        const balance = totalAdvance - totalExpenses;
        const isPositive = balance >= 0;
        return (
          <Card className="border border-primary/30 bg-primary/5">
            <CardContent className="p-4 space-y-3">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
                <Banknote className="w-3.5 h-3.5" />
                ສະຫຼຸບການສະສາງ (ເງິນແຮ)
              </p>

              {/* Three-column summary */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-background/60 py-2 px-1 space-y-0.5">
                  <p className="text-[10px] text-muted-foreground leading-tight">ເງິນແຮທັງໝົດ</p>
                  <p className="text-sm font-num font-bold tabular-nums text-foreground">
                    {formatMoney(totalAdvance)}
                  </p>
                </div>
                <div className="rounded-lg bg-background/60 py-2 px-1 space-y-0.5">
                  <p className="text-[10px] text-muted-foreground leading-tight">ລາຍຈ່າຍທັງໝົດ</p>
                  <p className="text-sm font-num font-bold tabular-nums text-foreground">
                    {formatMoney(totalExpenses)}
                  </p>
                </div>
                <div className="rounded-lg bg-background/60 py-2 px-1 space-y-0.5">
                  <p className="text-[10px] text-muted-foreground leading-tight">ຍອດດຸ່ນດ່ຽງ</p>
                  <p className={`text-sm font-num font-bold tabular-nums ${isPositive ? 'text-primary' : 'text-destructive'}`}>
                    {formatMoney(Math.abs(balance))}
                  </p>
                </div>
              </div>

              {/* Settlement verdict */}
              <div className={`rounded-lg px-3 py-2.5 text-center space-y-0.5 ${isPositive ? 'bg-primary/10 border border-primary/20' : 'bg-destructive/10 border border-destructive/20'}`}>
                <p className={`text-xs font-bold uppercase tracking-widest ${isPositive ? 'text-primary' : 'text-destructive'}`}>
                  {isPositive ? 'ເງິນຕ້ອງສົ່ງຄືນ' : 'ເງິນຕ້ອງເບີກເພີ່ມ'}
                </p>
                <p className={`text-xl font-num font-extrabold tabular-nums ${isPositive ? 'text-primary' : 'text-destructive'}`}>
                  {formatMoney(Math.abs(balance))}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* Categories */}
      <div>
        <h3 className="text-sm font-bold mb-3 px-1">ໝວດໝູ່ງົບປະມານ</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {trip.categories?.map((cat, catIdx) => {
            const perc = cat.allocatedAmountLak ? (cat.spentAmount / cat.allocatedAmountLak) * 100 : 0;
            const isCatOver = cat.spentAmount > cat.allocatedAmountLak;
            const dotColor = categoryColorMap.get(cat.id);
            const catN = catIdx + 1;
            return (
              <Card key={cat.id} className="text-sm">
                <CardContent className="p-3">
                  <div className="flex justify-between items-center mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {dotColor && (
                        <span className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
                      )}
                      <span className="font-semibold text-xs leading-tight truncate">{cat.categoryName}</span>
                    </div>
                    <span className={`font-num font-bold tabular-nums text-sm ${isCatOver ? 'text-destructive' : ''}`}>{formatMoney(cat.spentAmount)}</span>
                  </div>
                  {cat.subItem && (
                    <p className="text-[10px] text-muted-foreground mb-1.5 truncate">{cat.subItem}</p>
                  )}
                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isCatOver ? 'bg-destructive' : perc > 80 ? 'bg-warning' : 'bg-primary'}`}
                      style={{ width: `${Math.min(perc, 100)}%` }}
                      data-testid={`cat-bar-fill-${catN}`}
                    />
                  </div>
                  <div className="flex justify-between mt-1 text-[10px] text-muted-foreground">
                    <span data-testid={`cat-remaining-${catN}`}>ເຫຼືອ {formatMoney(cat.remaining)}</span>
                    <span>ຈາກ {formatMoney(cat.allocatedAmountLak)}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Timeline */}
      <div className="space-y-6">
        <h3 className="text-sm font-bold px-1 pt-2 border-t">ລາຍການຄ່າໃຊ້ຈ່າຍ</h3>

        {timeline?.length === 0 ? (
          <div className="py-10 text-muted-foreground text-sm">
            {isLocked ? "ບໍ່ມີລາຍການຄ່າໃຊ້ຈ່າຍ" : 'ຍັງບໍ່ມີຄ່າໃຊ້ຈ່າຍ. ກົດ "ບັນທຶກລາຍຈ່າຍ" ດ້ານເທິງ!'}
          </div>
        ) : (
          timeline?.map((day) => {
            const dayStatus = getDayStatus(day.totalLak, day.dailyBudget);
            const remaining = day.dailyBudget - day.totalLak;
            const statusConfig = {
              good: { dot: "bg-emerald-500", text: "text-emerald-600", icon: <TrendingDown className="w-3 h-3" /> },
              warning: { dot: "bg-amber-500", text: "text-amber-600", icon: <Minus className="w-3 h-3" /> },
              over: { dot: "bg-destructive", text: "text-destructive", icon: <TrendingUp className="w-3 h-3" /> },
              neutral: { dot: "bg-muted-foreground", text: "text-muted-foreground", icon: <Minus className="w-3 h-3" /> },
            }[dayStatus];

            return (
              <div key={day.dayNumber} className="space-y-3 relative">
                <div className="flex justify-between items-center sticky top-0 bg-background/95 py-2 z-10 backdrop-blur">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${statusConfig.dot}`}
                      data-testid={`day-status-dot-${day.dayNumber}`}
                    />
                    <Badge variant="secondary" className="font-semibold">ມື້ທີ {day.dayNumber}</Badge>
                    <span className="text-[10px] text-muted-foreground">{format(new Date(day.date), 'dd/MM/yyyy')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">
                      ລວມ: <span className="font-semibold text-foreground">{formatMoney(day.totalLak)}</span>
                    </span>
                    {day.dailyBudget > 0 && (
                      <span
                        className={`flex items-center gap-0.5 font-semibold ${statusConfig.text}`}
                        data-testid={`day-remaining-${day.dayNumber}`}
                      >
                        {statusConfig.icon}
                        {formatMoneyCompact(Math.abs(remaining))}
                      </span>
                    )}
                  </div>
                </div>

                {day.dailyBudget > 0 && (
                  <div className="h-1 w-full bg-muted rounded-full overflow-hidden ml-2" data-testid={`day-budget-bar-${day.dayNumber}`}>
                    <div
                      data-testid={`day-budget-bar-fill-${day.dayNumber}`}
                      className={`h-full rounded-full transition-all ${
                        dayStatus === "over" ? "bg-destructive" : dayStatus === "warning" ? "bg-amber-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${Math.min((day.totalLak / day.dailyBudget) * 100, 100)}%` }}
                    />
                  </div>
                )}

                <div className="space-y-2 pl-2 border-l-2 border-muted ml-2">
                  {day.expenses.map(exp => {
                    const isDeletedCategory = exp.categoryId != null && !exp.categoryName;
                    const catDotColor = exp.categoryId != null ? categoryColorMap.get(exp.categoryId) : undefined;
                    return (
                      <button
                        key={exp.id}
                        type="button"
                        onClick={() => !isLocked && setReassignExpense(exp)}
                        className={`w-full text-left ml-4 p-3 bg-card rounded-xl border border-border/50 flex flex-col gap-2 transition-colors ${
                          isLocked ? "cursor-default opacity-80" : "hover:bg-muted/50 cursor-pointer"
                        }`}
                        data-testid={`expense-row-${exp.id}`}
                      >
                        <div className="flex justify-between items-start">
                          <div className="font-medium text-sm">{exp.description}</div>
                          <div className="font-num font-bold text-sm tabular-nums">{formatMoney(exp.amountLak)}</div>
                        </div>
                        <div className="flex justify-between items-center text-xs">
                          <div className="text-muted-foreground flex items-center gap-2">
                            {catDotColor && (
                              <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${catDotColor}`} data-testid={`expense-cat-dot-${exp.id}`} />
                            )}
                            <Badge variant={isDeletedCategory ? "destructive" : "outline"} className="text-[10px] px-1.5 py-0">{categoryLabel(exp.categoryId, exp.categoryName)}</Badge>
                            {exp.amountPaid !== exp.amountLak && <span>{exp.amountPaid} {exp.currency}</span>}
                          </div>
                          <div className="flex items-center gap-1">
                            {exp.isNoBill && <Badge variant="secondary" className="text-[10px] bg-warning/10 text-warning px-1.5 py-0 border-warning/20">ບໍ່ມີບິນ</Badge>}
                            {exp.attachments && exp.attachments.length > 0 && <Receipt data-testid={`receipt-indicator-${exp.id}`} className="w-3 h-3 text-primary" />}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {!isLocked && (
        <>
          <ExpenseEntryModal
            trip={trip}
            open={expenseModalOpen}
            onOpenChange={setExpenseModalOpen}
          />
          <EditExpenseModal
            trip={trip}
            expense={reassignExpense}
            open={reassignExpense !== null}
            onOpenChange={(o) => {
              if (!o) setReassignExpense(null);
            }}
          />
        </>
      )}
    </div>
  );
}
