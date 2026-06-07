import React from "react";
import { useRoute, useLocation } from "wouter";
import { useGetTripSummary, getGetTripSummaryQueryKey } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import PrintableReport from "@/components/PrintableReport";

export default function TripSummary() {
  const [, params] = useRoute("/trips/:id/summary");
  const tripId = Number(params?.id);
  const [, setLocation] = useLocation();

  const { data: summary, isLoading } = useGetTripSummary(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripSummaryQueryKey(tripId) }
  });

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('en-LA', {
      style: 'currency',
      currency: 'LAK',
      maximumFractionDigits: 0
    }).format(val).replace('LAK', '₭');
  };

  const getBalanceTypeLao = (type: string) => {
    if (type === 'REFUND') return "ສົ່ງເງິນຄືນບໍລິສັດ";
    if (type === 'REIMBURSE') return "ບໍລິສັດຈ່າຍຄືນໃຫ້";
    return "ພໍດີ";
  };

  if (isLoading) return <div className="p-4"><Skeleton className="h-64 w-full" /></div>;
  if (!summary) return <div>ບໍ່ພົບຂໍ້ມູນ</div>;

  return (
    <>
    <div className="space-y-6 pb-20 print:hidden">
      <div className="flex items-center gap-3">
        <button onClick={() => setLocation(`/trips/${tripId}`)} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-bold">ສະຫຼຸບການເດີນທາງ</h1>
        </div>
      </div>

      <Card className={`${summary.balanceType === 'REFUND' ? 'bg-success/10 border-success/20' : summary.balanceType === 'REIMBURSE' ? 'bg-warning/10 border-warning/20' : 'bg-muted'}`}>
        <CardContent className="p-6 text-center">
          <p className="text-sm font-medium mb-2">{getBalanceTypeLao(summary.balanceType)}</p>
          <div className={`text-4xl font-num font-black tabular-nums mb-4 ${summary.balanceType === 'REFUND' ? 'text-success' : summary.balanceType === 'REIMBURSE' ? 'text-warning' : 'text-foreground'}`}>
            {formatMoney(Math.abs(summary.balance))}
          </div>
          
          <div className="grid grid-cols-2 gap-4 text-sm mt-6 pt-4 border-t border-border/50">
            <div>
              <div className="text-muted-foreground mb-1">ງົບປະມານລວມ</div>
              <div className="font-num font-bold tabular-nums">{formatMoney(summary.totalBudget)}</div>
            </div>
            <div>
              <div className="text-muted-foreground mb-1">ຈ່າຍໄປແລ້ວ</div>
              <div className="font-num font-bold tabular-nums">{formatMoney(summary.totalSpent)}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h3 className="font-bold">ສະຫຼຸບຕາມໝວດໝູ່</h3>
        {summary.categories.map(cat => (
          <div key={cat.id} className="flex justify-between items-center p-3 bg-card rounded-lg border border-border/50">
            <span className="font-medium text-sm">{cat.categoryName}</span>
            <span className="font-num font-bold text-sm tabular-nums">{formatMoney(cat.spentAmount)}</span>
          </div>
        ))}
      </div>

      <Button
        className="w-full h-12 mt-6 flex items-center gap-2 text-base"
        onClick={() => window.print()}
        data-testid="button-export-pdf"
      >
        <Download className="w-5 h-5" />
        ອອກລາຍງານ PDF ເພື່ອອະນຸມັດ
      </Button>
    </div>
    <PrintableReport summary={summary} />
    </>
  );
}
