import React from "react";
import { useRoute, useLocation } from "wouter";
import {
  useGetTripSummary,
  getGetTripSummaryQueryKey,
  useGetTrip,
  getGetTripQueryKey,
  useTransitionTripStatus,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Download, Receipt, Send, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import PrintableReport from "@/components/PrintableReport";

const STORAGE_PREFIX = `${import.meta.env.BASE_URL}api/storage`.replace(/\/{2,}/g, "/");
function storageUrl(fileUrl: string) { return `${STORAGE_PREFIX}${fileUrl}`; }

export default function TripSummary() {
  const [, params] = useRoute("/trips/:id/summary");
  const tripId = Number(params?.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const { data: summary, isLoading } = useGetTripSummary(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripSummaryQueryKey(tripId) }
  });

  const { data: trip } = useGetTrip(tripId, {
    query: { enabled: !!tripId, queryKey: getGetTripQueryKey(tripId) }
  });

  const submitMutation = useTransitionTripStatus();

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

  const handleSubmitForApproval = async () => {
    if (!tripId) return;
    try {
      await submitMutation.mutateAsync({ tripId, data: { status: "SUBMITTED" } });
      toast({ title: "ສົ່ງອະນຸມັດສຳເລັດ", description: "ການເດີນທາງຖືກສົ່ງເພື່ອອະນຸມັດແລ້ວ" });
      setLocation(`/trips/${tripId}`);
    } catch {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດສົ່ງອະນຸມັດໄດ້ ກະລຸນາລອງໃໝ່" });
    }
  };

  if (isLoading) return <div className="p-4"><Skeleton className="h-64 w-full" /></div>;
  if (!summary) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center px-6">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Download className="w-8 h-8 text-muted-foreground" />
        </div>
        <h2 className="text-base font-bold mb-1">ບໍ່ພົບສະຫຼຸບການເດີນທາງ</h2>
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
        <CardContent className="p-6">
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

      {summary.days.length > 0 && (
        <div className="space-y-4">
          <h3 className="font-bold">ລາຍລະອຽດຄ່າໃຊ້ຈ່າຍ</h3>
          {summary.days.map(day => (
            <div key={day.dayNumber} className="space-y-2">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-1">
                ມື້ທີ {day.dayNumber} — {formatMoney(day.totalLak)}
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
                          alt="ໃບບິນ"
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
                      <div className="text-sm font-medium truncate">{exp.description}</div>
                      <div className="text-xs text-muted-foreground">{exp.categoryName ?? "—"}</div>
                    </div>
                    <div className="font-num font-bold text-sm tabular-nums whitespace-nowrap shrink-0">
                      {formatMoney(exp.amountLak)}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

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
            ສົ່ງອະນຸມັດ
          </Button>
        )}
        <Button
          variant="outline"
          className="w-full h-12 flex items-center gap-2 text-base"
          onClick={() => window.print()}
          data-testid="button-export-pdf"
        >
          <Download className="w-5 h-5" />
          ອອກລາຍງານ PDF
        </Button>
      </div>
    </div>
    <PrintableReport summary={summary} />
    </>
  );
}
