import React, { useState } from "react";
import { Link } from "wouter";
import { useListTrips, getListTripsQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { MapPin, Calendar, Plane, TrendingUp, AlertTriangle } from "lucide-react";

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(val)
    .replace("LAK", "₭");

type TripStatus = "all" | "ACTIVE" | "SUBMITTED" | "CLEARED" | "DRAFT";

const FILTER_TABS: { label: string; value: TripStatus }[] = [
  { label: "ທັງໝົດ", value: "all" },
  { label: "ກຳລັງເດີນທາງ", value: "ACTIVE" },
  { label: "ລໍຖ້າກວດ", value: "SUBMITTED" },
  { label: "ສຳເລັດ", value: "CLEARED" },
];

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "DRAFT":
      return <Badge variant="secondary" className="text-[10px] px-2 py-0.5 font-medium">ຮ່າງ</Badge>;
    case "ACTIVE":
      return <Badge className="text-[10px] px-2 py-0.5 font-medium bg-success text-success-foreground hover:bg-success/90">ດຳເນີນການ</Badge>;
    case "SUBMITTED":
      return <Badge className="text-[10px] px-2 py-0.5 font-medium border border-warning/60 text-warning bg-warning/10">ລໍຖ້າກວດ</Badge>;
    case "CLEARED":
      return <Badge className="text-[10px] px-2 py-0.5 font-medium border border-primary/60 text-primary bg-primary/10">ສຳເລັດ</Badge>;
    default:
      return <Badge variant="secondary" className="text-[10px]">{status}</Badge>;
  }
}

export default function TripsList() {
  const { data: user } = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey() } });
  const { data: trips, isLoading } = useListTrips({
    query: { queryKey: getListTripsQueryKey() },
  });
  const [tab, setTab] = useState<TripStatus>("all");

  if (isLoading) {
    return (
      <div className="space-y-4 pb-24">
        <div className="flex justify-between items-center">
          <Skeleton className="h-8 w-36" />
        </div>
        <Skeleton className="h-10 w-full rounded-full" />
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-40 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const filteredTrips = (trips ?? []).filter(
    (t) => tab === "all" || t.status === tab
  );

  const countFor = (s: TripStatus) =>
    s === "all" ? (trips?.length ?? 0) : (trips ?? []).filter((t) => t.status === s).length;

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-24">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ການເດີນທາງ</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {trips?.length ?? 0} ລາຍການທັງໝົດ
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
        {FILTER_TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(t.value)}
            className={`shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
              tab === t.value
                ? "bg-primary text-black"
                : "bg-card border border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
            <span className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full ${
              tab === t.value ? "bg-black/15 text-black" : "bg-muted text-muted-foreground"
            }`}>
              {countFor(t.value)}
            </span>
          </button>
        ))}
      </div>

      {/* Trip list */}
      {filteredTrips.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
            <Plane className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-base font-bold mb-1.5">ຍັງບໍ່ມີລາຍການ</h3>
          <p className="text-sm text-muted-foreground max-w-xs">
            ຍັງບໍ່ມີລາຍການໃນໝວດໝູ່ນີ້.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredTrips.map((trip) => {
            const spent = trip.totalSpent ?? 0;
            const budget = trip.totalBudget ?? 0;
            const pct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
            const over = spent > budget;

            return (
              <Link key={trip.id} href={`/trips/${trip.id}`} className="block">
                <div className="group rounded-xl bg-card border border-border overflow-hidden hover:border-primary/40 transition-all cursor-pointer active:scale-[0.99]">
                  {/* top accent bar */}
                  <div
                    className={`h-1 ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : "bg-primary"}`}
                    style={{ width: `${Math.max(pct, 8)}%`, opacity: 0.8 }}
                  />

                  <div className="p-4 space-y-3">
                    {/* Row 1: name + status */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-bold text-base truncate leading-tight">{trip.tripName}</h3>
                        {user?.role !== "EMPLOYEE" && trip.ownerName && (
                          <p className="text-xs text-muted-foreground mt-0.5">ໂດຍ: {trip.ownerName}</p>
                        )}
                      </div>
                      <StatusBadge status={trip.status} />
                    </div>

                    {/* Row 2: destination + dates */}
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {trip.destination && (
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-xs">{trip.destination}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs">
                          {format(new Date(trip.startDate), "dd/MM/yy")} – {format(new Date(trip.endDate), "dd/MM/yy")}
                        </span>
                      </div>
                    </div>

                    {/* Row 3: budget progress */}
                    <div className="space-y-1.5 pt-1 border-t border-border/50">
                      <div className="flex items-center gap-1.5 mb-1">
                        <TrendingUp className="w-3 h-3 text-muted-foreground" />
                        <span className="text-[10px] text-muted-foreground uppercase tracking-wide">ງົບປະມານ</span>
                      </div>
                      <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : "bg-primary"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex justify-between items-baseline">
                        <div>
                          <span className="text-[10px] text-muted-foreground">ໃຊ້ຈ່າຍ </span>
                          <span className={`text-sm font-num font-bold tabular-nums ${over ? "text-destructive" : "text-foreground"}`}>
                            {formatMoney(spent)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-muted-foreground">ງົບ </span>
                          <span className="text-sm font-num font-semibold tabular-nums text-muted-foreground">
                            {formatMoney(budget)}
                          </span>
                        </div>
                      </div>

                      {/* Top category badge */}
                      {trip.topCategory && (
                        <div className={`flex items-center gap-1.5 mt-1 px-2 py-1 rounded-lg w-fit max-w-full ${
                          trip.topCategory.over
                            ? "bg-destructive/10 text-destructive"
                            : trip.topCategory.pct >= 80
                            ? "bg-warning/10 text-warning"
                            : "bg-primary/10 text-primary"
                        }`}>
                          {trip.topCategory.over && <AlertTriangle className="w-3 h-3 shrink-0" />}
                          <span className="text-[10px] font-semibold truncate">{trip.topCategory.categoryName}</span>
                          <span className="text-[10px] font-num font-bold tabular-nums shrink-0">{trip.topCategory.pct}%</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
