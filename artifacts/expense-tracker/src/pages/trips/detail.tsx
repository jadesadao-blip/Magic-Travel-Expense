import React, { useState } from "react";
import { useRoute, useLocation, Link } from "wouter";
import { 
  useGetTrip, getGetTripQueryKey,
  useGetTripTimeline, getGetTripTimelineQueryKey
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { ArrowLeft, Receipt, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { categoryLabel } from "@/lib/utils";
import ExpenseEntryModal from "@/components/ExpenseEntryModal";
import EditExpenseModal from "@/components/EditExpenseModal";
import type { Expense } from "@workspace/api-client-react";

export default function TripDetail() {
  const [, params] = useRoute("/trips/:id");
  const tripId = Number(params?.id);
  const [, setLocation] = useLocation();
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [reassignExpense, setReassignExpense] = useState<Expense | null>(null);

  const { data: trip, isLoading: isLoadingTrip } = useGetTrip(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripQueryKey(tripId) }
  });

  const { data: timeline, isLoading: isLoadingTimeline } = useGetTripTimeline(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripTimelineQueryKey(tripId) }
  });

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('en-LA', {
      style: 'currency',
      currency: 'LAK',
      maximumFractionDigits: 0
    }).format(val).replace('LAK', '₭');
  };

  if (isLoadingTrip || isLoadingTimeline) {
    return <div className="p-4 space-y-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-60 w-full" /></div>;
  }

  if (!trip) return <div>ບໍ່ພົບຂໍ້ມູນ</div>;

  const isOverBudget = trip.totalSpent > trip.totalBudget;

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
        <Link href={`/trips/${tripId}/summary`}>
          <Badge variant="outline" className="cursor-pointer hover:bg-muted">ສະຫຼຸບ</Badge>
        </Link>
      </div>

      {/* Primary CTA */}
      <Button
        data-testid="btn-add-expense"
        className="w-full flex items-center gap-2 shadow-md"
        onClick={() => setExpenseModalOpen(true)}
      >
        <Plus className="w-4 h-4" />
        ບັນທຶກລາຍຈ່າຍປະຈຳວັນ
      </Button>

      {/* Budget Overview */}
      <Card className="bg-primary text-primary-foreground border-none shadow-md">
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

      {/* Reserve card — sum of V. ເງິນແຮ categories */}
      {(() => {
        const reserveCats = (trip.categories ?? []).filter(c =>
          c.categoryName.startsWith("V.")
        );
        if (reserveCats.length === 0) return null;
        const totalReserve = reserveCats.reduce((s, c) => s + c.allocatedAmountLak, 0);
        const reserveSpent = reserveCats.reduce((s, c) => s + c.spentAmount, 0);
        const reserveRemaining = totalReserve - reserveSpent;
        const isOver = reserveRemaining < 0;
        return (
          <Card className="border border-primary/30 shadow-sm bg-primary/5">
            <CardContent className="p-4 flex justify-between items-center">
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">V. ເງິນແຮ — ຍອດຄົງເຫຼືອ</p>
                <p className={`text-xl font-num font-extrabold tabular-nums ${isOver ? 'text-destructive' : 'text-primary'}`}>
                  {formatMoney(reserveRemaining)}
                </p>
              </div>
              <div className="text-right text-xs text-muted-foreground space-y-0.5">
                <p>ວົງເງິນ: <span className="font-semibold text-foreground">{formatMoney(totalReserve)}</span></p>
                <p>ໃຊ້ໄປ: <span className="font-semibold text-foreground">{formatMoney(reserveSpent)}</span></p>
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* Categories */}
      <div>
        <h3 className="text-sm font-bold mb-3 px-1">ໝວດໝູ່ງົບປະມານ</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {trip.categories?.map(cat => {
            const perc = cat.allocatedAmountLak ? (cat.spentAmount / cat.allocatedAmountLak) * 100 : 0;
            const isCatOver = cat.spentAmount > cat.allocatedAmountLak;
            return (
              <Card key={cat.id} className="border-none shadow-sm text-sm">
                <CardContent className="p-3">
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-semibold text-xs leading-tight">{cat.categoryName}</span>
                    <span className={`font-num font-bold tabular-nums text-sm ${isCatOver ? 'text-destructive' : ''}`}>{formatMoney(cat.spentAmount)}</span>
                  </div>
                  {cat.subItem && (
                    <p className="text-[10px] text-muted-foreground mb-1.5 truncate">{cat.subItem}</p>
                  )}
                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full ${isCatOver ? 'bg-destructive' : perc > 80 ? 'bg-warning' : 'bg-primary'}`} 
                      style={{ width: `${Math.min(perc, 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between mt-1 text-[10px] text-muted-foreground">
                    <span>ເຫຼືອ {formatMoney(cat.remaining)}</span>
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
          <div className="text-center py-10 text-muted-foreground text-sm">ຍັງບໍ່ມີຄ່າໃຊ້ຈ່າຍ. ກົດ "ບັນທຶກລາຍຈ່າຍ" ດ້ານເທິງ!</div>
        ) : (
          timeline?.map((day) => (
            <div key={day.dayNumber} className="space-y-3 relative">
              <div className="flex justify-between items-center sticky top-0 bg-background/95 py-2 z-10 backdrop-blur">
                <Badge variant="secondary" className="font-semibold">ມື້ທີ {day.dayNumber}</Badge>
                <div className="text-xs text-muted-foreground">{format(new Date(day.date), 'dd/MM/yyyy')} • ລວມ: <span className="font-semibold text-foreground">{formatMoney(day.totalLak)}</span></div>
              </div>
              
              <div className="space-y-2 pl-2 border-l-2 border-muted ml-2">
                {day.expenses.map(exp => {
                  const isDeletedCategory = exp.categoryId != null && !exp.categoryName;
                  return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => setReassignExpense(exp)}
                    className="w-full text-left ml-4 p-3 bg-card rounded-xl shadow-sm border border-border/50 flex flex-col gap-2 hover:bg-muted/50 transition-colors"
                    data-testid={`expense-row-${exp.id}`}
                  >
                    <div className="flex justify-between items-start">
                      <div className="font-medium text-sm">{exp.description}</div>
                      <div className="font-num font-bold text-sm tabular-nums">{formatMoney(exp.amountLak)}</div>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <div className="text-muted-foreground flex items-center gap-2">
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
          ))
        )}
      </div>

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
    </div>
  );
}
