import React, { useState } from "react";
import { Link } from "wouter";
import { useListTrips, getListTripsQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { MapPin, Calendar, Plane, AlertTriangle, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(val)
    .replace("LAK", "₭");

type TripStatus = "all" | "DRAFT" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "CLEARED" | "REJECTED";

const FILTER_TABS: { label: string; value: TripStatus }[] = [
  { label: "ທັງໝົດ", value: "all" },
  { label: "ກຳລັງເດີນທາງ", value: "ACTIVE" },
  { label: "ລໍຖ້າອະນຸມັດ", value: "SUBMITTED" },
  { label: "ສະສາງສຳເລັດ", value: "CLEARED" },
  { label: "ຕ້ອງແກ້ໄຂ", value: "REJECTED" },
];

function StatusBadge({ status }: { status: string }) {
  const CONFIGS: Record<string, { label: string; cls: string }> = {
    DRAFT:     { label: "ຮ່າງ",           cls: "bg-muted/70 text-muted-foreground border-muted-foreground/30" },
    ACTIVE:    { label: "ກຳລັງເດີນທາງ",   cls: "bg-blue-500/10 text-blue-600 border-blue-500/40" },
    SUBMITTED: { label: "ລໍຖ້າອະນຸມັດ",   cls: "bg-orange-500/10 text-orange-600 border-orange-500/40" },
    APPROVED:  { label: "ລໍຖ້າສະສາງ",    cls: "bg-yellow-400/10 text-yellow-600 border-yellow-400/50" },
    CLEARED:   { label: "ສະສາງສຳເລັດ",   cls: "bg-emerald-500/10 text-emerald-600 border-emerald-500/40" },
    REJECTED:  { label: "ຕ້ອງແກ້ໄຂ",     cls: "bg-destructive/10 text-destructive border-destructive/40" },
  };
  const cfg = CONFIGS[status];
  if (cfg) {
    return <Badge className={`text-[10px] px-2 py-0.5 font-medium border ${cfg.cls}`}>{cfg.label}</Badge>;
  }
  return <Badge variant="secondary" className="text-[10px]">{status}</Badge>;
}

export default function TripsList() {
  const { data: user } = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey() } });
  const { data: trips, isLoading } = useListTrips({
    query: { queryKey: getListTripsQueryKey() },
  });
  const [tab, setTab] = useState<TripStatus>("all");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  async function handleDelete(e: React.MouseEvent, tripId: number, tripName: string) {
    e.preventDefault();
    e.stopPropagation();
    const confirmed = window.confirm(`ລຶບການເດີນທາງ "${tripName}" ແທ້ບໍ່?\n\nການກະທຳນີ້ບໍ່ສາມາດກູ້ຄືນໄດ້.`);
    if (!confirmed) return;
    setDeletingId(tripId);
    try {
      const res = await fetch(`/api/trips/${tripId}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(`ລຶບບໍ່ສຳເລັດ: ${(body as { error?: string }).error ?? res.status}`);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
    } catch {
      alert("ລຶບບໍ່ສຳເລັດ — ກວດການເຊື່ອມຕໍ່ network.");
    } finally {
      setDeletingId(null);
    }
  }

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

  const allTrips = trips ?? [];
  // "ທັງໝົດ" excludes CLEARED — those only show under their own tab
  const filteredTrips = allTrips.filter(
    (t) => tab === "all" ? t.status !== "CLEARED" : t.status === tab
  );

  const countFor = (s: TripStatus) =>
    s === "all"
      ? allTrips.filter((t) => t.status !== "CLEARED").length
      : allTrips.filter((t) => t.status === s).length;

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-24">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ການເດີນທາງ</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {allTrips.filter((t) => t.status !== "CLEARED").length} ລາຍການທັງໝົດ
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTrips.map((trip) => {
            const spent = trip.totalSpent ?? 0;
            const budget = trip.totalBudget ?? 0;
            const pct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
            const over = spent > budget;
            const isDeleting = deletingId === trip.id;

            return (
              <div key={trip.id} className="relative">
                <Link href={`/trips/${trip.id}`} className="block">
                  <div className="group rounded-xl bg-card border border-border overflow-hidden hover:border-primary/40 transition-all cursor-pointer active:scale-[0.99] h-full">
                    {/* Top color bar — full width */}
                    <div
                      className={`h-1 w-full ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : "bg-primary"}`}
                      style={{ opacity: 0.7 }}
                    />

                    <div className="p-5 space-y-3">
                      {/* Name + status */}
                      <div className="flex items-start justify-between gap-3">
                        <div className={`min-w-0 flex-1 ${isSuperAdmin ? "pr-8" : ""}`}>
                          <h3 className="font-bold text-sm text-foreground truncate leading-tight line-clamp-1">{trip.tripName}</h3>
                          {trip.destination ? (
                            <div className="flex items-center gap-1.5 mt-1 text-muted-foreground">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="text-xs truncate">{trip.destination}</span>
                            </div>
                          ) : user?.role !== "EMPLOYEE" && trip.ownerName ? (
                            <p className="text-xs text-muted-foreground mt-0.5">ໂດຍ: {trip.ownerName}</p>
                          ) : null}
                        </div>
                        <StatusBadge status={trip.status} />
                      </div>

                      {/* Dates */}
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs truncate">
                          {format(new Date(trip.startDate), "dd MMM")} → {format(new Date(trip.endDate), "dd MMM yyyy")}
                        </span>
                      </div>

                      {/* Budget progress */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">ໃຊ້ຈ່າຍ</span>
                          <span className="text-xs text-muted-foreground uppercase tracking-wide">ງົບ</span>
                        </div>
                        <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${over ? "bg-destructive" : "bg-primary"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-num font-bold tabular-nums ${over ? "text-destructive" : "text-foreground"}`}>
                            {formatMoney(spent)}
                          </span>
                          <span className="text-xs font-num text-muted-foreground tabular-nums">
                            {formatMoney(budget)}
                          </span>
                        </div>

                        {/* Top category badge */}
                        {trip.topCategory && (
                          <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg w-fit max-w-full ${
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

                        {/* Over-budget badge */}
                        {trip.hasOverBudget && (
                          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-destructive/10 text-destructive w-fit">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span className="text-[10px] font-semibold">ເກີນງົບໝວດໝູ່</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>

                {/* Super Admin delete button — floats top-right, outside the Link */}
                {isSuperAdmin && (
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={(e) => handleDelete(e, trip.id, trip.tripName)}
                    title="ລຶບການເດີນທາງນີ້ (Super Admin)"
                    className="absolute top-3 right-3 z-10 flex items-center justify-center w-7 h-7 rounded-full bg-destructive/90 hover:bg-destructive text-white shadow-md transition-all hover:scale-110 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isDeleting
                      ? <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      : <Trash2 className="w-3.5 h-3.5" />
                    }
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
