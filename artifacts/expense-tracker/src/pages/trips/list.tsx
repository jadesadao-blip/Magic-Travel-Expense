import React, { useState } from "react";
import { Link } from "wouter";
import { useListTrips, getListTripsQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { MapPin, Calendar, Plus, Plane } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function TripsList() {
  const { data: user } = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey() } });
  const { data: trips, isLoading } = useListTrips({
    query: { queryKey: getListTripsQueryKey() }
  });
  const [tab, setTab] = useState("all");

  const formatMoney = (val: number) => {
    return new Intl.NumberFormat('en-LA', {
      style: 'currency',
      currency: 'LAK',
      maximumFractionDigits: 0
    }).format(val).replace('LAK', '₭');
  };

  const getStatusBadge = (status: string) => {
    switch(status) {
      case 'DRAFT': return <Badge variant="secondary">ຮ່າງ</Badge>;
      case 'ACTIVE': return <Badge className="bg-success text-success-foreground hover:bg-success/90">ດໍາເນີນການ</Badge>;
      case 'SUBMITTED': return <Badge variant="outline" className="border-warning text-warning">ລໍຖ້າກວດສອບ</Badge>;
      case 'CLEARED': return <Badge variant="outline" className="border-primary text-primary">ສໍາເລັດ</Badge>;
      default: return <Badge>{status}</Badge>;
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="flex justify-between items-center mb-6">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-10 w-32" />
        </div>
        {[1, 2, 3].map(i => (
          <Skeleton key={i} className="h-32 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  const filteredTrips = trips?.filter(t => tab === "all" || t.status === tab) || [];

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ການເດີນທາງ</h1>
          <p className="text-sm text-muted-foreground mt-1">ຈັດການລາຍການຄ່າໃຊ້ຈ່າຍ</p>
        </div>
        <Link href="/trips/new">
          <button 
            data-testid="btn-create-trip"
            className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-full font-medium shadow-sm hover-elevate active-elevate text-sm"
          >
            <Plus className="w-4 h-4" />
            ສ້າງໃໝ່
          </button>
        </Link>
      </div>

      <Tabs defaultValue="all" onValueChange={setTab}>
        <TabsList className="w-full grid grid-cols-4 mb-4">
          <TabsTrigger value="all">ທັງໝົດ</TabsTrigger>
          <TabsTrigger value="ACTIVE">ດໍາເນີນການ</TabsTrigger>
          <TabsTrigger value="SUBMITTED">ລໍຖ້າກວດ</TabsTrigger>
          <TabsTrigger value="CLEARED">ສໍາເລັດ</TabsTrigger>
        </TabsList>
      </Tabs>

      {filteredTrips.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed rounded-2xl bg-muted/20">
          <div className="w-16 h-16 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-4">
            <Plane className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-semibold mb-2">ຍັງບໍ່ມີຂໍ້ມູນ</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-xs">
            ຍັງບໍ່ມີລາຍການໃນໝວດໝູ່ນີ້. ເລີ່ມຕົ້ນໂດຍການສ້າງລາຍການເດີນທາງໃໝ່.
          </p>
          <Link href="/trips/new">
            <button className="text-sm bg-primary text-primary-foreground px-6 py-2.5 rounded-full font-medium shadow-sm hover-elevate">
              + ສ້າງລາຍການໃໝ່
            </button>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredTrips.map(trip => {
            const isOverBudget = trip.totalSpent > (trip.totalBudget || 0);
            const percentage = trip.totalBudget ? (trip.totalSpent / trip.totalBudget) * 100 : 0;
            const progressW = Math.min(percentage, 100);
            
            return (
              <Link key={trip.id} href={`/trips/${trip.id}`}>
                <Card className="hover-elevate cursor-pointer transition-colors border-border/60 shadow-sm overflow-hidden">
                  <div className={`h-1.5 w-full ${isOverBudget ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${progressW}%` }} />
                  <CardContent className="p-4">
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <h3 className="font-semibold text-lg">{trip.tripName}</h3>
                        {user?.role !== 'EMPLOYEE' && trip.ownerName && (
                          <div className="text-xs text-muted-foreground mt-0.5">ໂດຍ: {trip.ownerName}</div>
                        )}
                      </div>
                      {getStatusBadge(trip.status)}
                    </div>
                    
                    <div className="flex flex-col gap-2 text-sm text-muted-foreground mb-4">
                      {trip.destination && (
                        <div className="flex items-center gap-2">
                          <MapPin className="w-4 h-4" />
                          <span>{trip.destination}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4" />
                        <span>{format(new Date(trip.startDate), 'dd/MM/yyyy')} - {format(new Date(trip.endDate), 'dd/MM/yyyy')}</span>
                      </div>
                    </div>
                    
                    <div className="flex justify-between items-end border-t pt-3">
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">ຈ່າຍໄປແລ້ວ</div>
                        <div className={`font-num font-bold tabular-nums ${isOverBudget ? 'text-destructive' : 'text-foreground'}`}>
                          {formatMoney(trip.totalSpent)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-muted-foreground mb-1">ງົບປະມານລວມ</div>
                        <div className="font-num font-semibold tabular-nums text-foreground">
                          {formatMoney(trip.totalBudget)}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
