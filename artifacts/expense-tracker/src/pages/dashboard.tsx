import React, { useState } from "react";
import { useGetDashboard, getGetDashboardQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format } from "date-fns";
import { Link } from "wouter";
import { Wallet, CheckCircle2, Plane, Plus, FileSpreadsheet } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import ImportExcelModal from "@/components/ImportExcelModal";

export default function Dashboard() {
  const { data: summary, isLoading } = useGetDashboard({
    query: { queryKey: getGetDashboardQueryKey() }
  });
  const [importOpen, setImportOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-4 w-60" />
          </div>
          <Skeleton className="h-10 w-48 rounded-lg" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  }

  if (!summary) return null;

  const totalBudget = summary.totalBudget || 0;
  const totalSpent = summary.totalSpent || 0;
  const remaining = totalBudget - totalSpent;
  const percentage = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
  
  const isOverBudget = remaining < 0;
  const isWarning = percentage > 80 && !isOverBudget;

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('en-LA', {
      style: 'currency',
      currency: 'LAK',
      maximumFractionDigits: 0
    }).format(val).replace('LAK', '₭');
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ສະບາຍດີ, ຍິນດີຕ້ອນຮັບ</h1>
          <p className="text-sm text-muted-foreground mt-1">ພາບລວມຄ່າໃຊ້ຈ່າຍການເດີນທາງຂອງທ່ານ</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
            className="flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4" />
            ນຳເຂົ້າ Excel
          </Button>
          <Link href="/trips/new">
            <Button
              data-testid="btn-new-trip"
              size="sm"
              className="flex items-center gap-1.5 shadow-md"
            >
              <Plus className="w-4 h-4" />
              ສ້າງແຜນການເດີນທາງ
            </Button>
          </Link>
        </div>
        <ImportExcelModal open={importOpen} onOpenChange={setImportOpen} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Card className="bg-primary text-primary-foreground border-none shadow-md">
          <CardContent className="p-4 flex flex-col gap-1">
            <div className="flex items-center gap-2 opacity-80 mb-1">
              <Wallet className="w-4 h-4" />
              <span className="text-xs font-medium">ງົບປະມານລວມ</span>
            </div>
            <div className="text-lg font-num font-extrabold tabular-nums truncate">{formatMoney(totalBudget)}</div>
          </CardContent>
        </Card>
        
        <Card className="shadow-md border-none overflow-hidden relative">
          <div className={`absolute top-0 left-0 w-1 h-full ${isOverBudget ? 'bg-destructive' : isWarning ? 'bg-warning' : 'bg-success'}`} />
          <CardContent className="p-4 flex flex-col gap-1">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <CheckCircle2 className="w-4 h-4" />
              <span className="text-xs font-medium">ຈ່າຍໄປແລ້ວ</span>
            </div>
            <div className={`text-lg font-num font-extrabold tabular-nums truncate ${isOverBudget ? 'text-destructive' : ''}`}>
              {formatMoney(totalSpent)}
            </div>
          </CardContent>
        </Card>
      </div>

      {summary.activeTrips > 0 && (
        <Card className="shadow-sm border-none bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center justify-between">
              <span>ກໍາລັງດໍາເນີນ ({summary.activeTrips})</span>
              <Link href="/trips">
                <span className="text-xs font-normal text-muted-foreground hover:text-primary cursor-pointer">ເບິ່ງທັງໝົດ</span>
              </Link>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {summary.recentTrips.filter(t => t.status === 'ACTIVE').slice(0, 3).map((trip) => (
                <Link key={trip.id} href={`/trips/${trip.id}`}>
                  <div className="flex flex-col gap-2 p-3 rounded-xl hover:bg-muted/50 cursor-pointer transition-colors border border-transparent hover:border-border">
                    <div className="flex justify-between items-start">
                      <h3 className="font-semibold text-sm truncate pr-4">{trip.tripName}</h3>
                      <div className="text-xs text-muted-foreground flex-shrink-0">
                        {format(new Date(trip.startDate), 'dd MMM')}
                      </div>
                    </div>
                    <div className="flex justify-between items-end">
                      <div className="text-sm font-num font-semibold tabular-nums">
                        {formatMoney(trip.totalSpent)} <span className="text-xs text-muted-foreground font-normal">/ {formatMoney(trip.totalBudget)}</span>
                      </div>
                      <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
                        <div 
                          className={`h-full rounded-full ${trip.totalSpent > trip.totalBudget ? 'bg-destructive' : 'bg-primary'}`} 
                          style={{ width: `${Math.min((trip.totalSpent / (trip.totalBudget || 1)) * 100, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {summary.recentTrips.length === 0 && (
        <div className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed rounded-2xl bg-muted/20">
          <div className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-4">
            <Plane className="w-7 h-7" />
          </div>
          <h3 className="font-semibold mb-1 text-lg">ຍັງບໍ່ມີການເດີນທາງ</h3>
          <p className="text-sm text-muted-foreground">
            ໃຊ້ປຸ່ມ "ສ້າງແຜນການເດີນທາງໃນລະບົບ" ຢູ່ຂ້າງເທິງເພື່ອເລີ່ມຕົ້ນ.
          </p>
        </div>
      )}
    </div>
  );
}
