import React, { useState } from "react";
import { useUser } from "@clerk/clerk-react";
import { useGetDashboard, getGetDashboardQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey, useListTrips, getListTripsQueryKey } from "@workspace/api-client-react";
import { format } from "date-fns";
import { Link } from "wouter";
import { Bell, Plus, Plane, MapPin, Calendar, FileSpreadsheet, TrendingUp, Clock, Wallet } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import ImportExcelModal from "@/components/ImportExcelModal";

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(val)
    .replace("LAK", "₭");

function getInitials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

type TripStatus = "all" | "ACTIVE" | "SUBMITTED" | "CLEARED";

const FILTER_TABS: { label: string; value: TripStatus }[] = [
  { label: "ທັງໝົດ", value: "all" },
  { label: "ກຳລັງເດີນທາງ", value: "ACTIVE" },
  { label: "ລໍຖ້າສະສາງ", value: "SUBMITTED" },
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

export default function Dashboard() {
  const { data: summary, isLoading: summaryLoading } = useGetDashboard({
    query: { queryKey: getGetDashboardQueryKey() },
  });
  const { data: user } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  const { data: trips, isLoading: tripsLoading } = useListTrips({
    query: { queryKey: getListTripsQueryKey() },
  });
  const { user: clerkUser } = useUser();

  const [tab, setTab] = useState<TripStatus>("all");
  const [importOpen, setImportOpen] = useState(false);

  const isLoading = summaryLoading || tripsLoading;

  if (isLoading) {
    return (
      <div className="space-y-5 pb-24">
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-3">
            <Skeleton className="w-12 h-12 rounded-full" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
          <Skeleton className="w-10 h-10 rounded-full" />
        </div>
        <div className="flex gap-3 overflow-x-auto pb-1">
          <Skeleton className="h-28 w-40 shrink-0 rounded-xl" />
          <Skeleton className="h-28 w-40 shrink-0 rounded-xl" />
          <Skeleton className="h-28 w-40 shrink-0 rounded-xl" />
        </div>
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-lg" />
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-36 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (!summary) return null;

  const avatarUrl = clerkUser?.imageUrl;
  const initials = getInitials(user?.fullName || "U");
  const greeting = user?.fullName?.split(" ")[0] ?? "ທ່ານ";
  const roleLabel = user?.role === "MANAGER" ? "ຜູ້ຈັດການ" : user?.role === "FINANCE" ? "ການເງິນ" : "ພະນັກງານ";
  const subtitle = [roleLabel, user?.department].filter(Boolean).join(" · ");

  const pendingClearanceBalance = (trips ?? [])
    .filter((t) => t.status === "SUBMITTED")
    .reduce((sum, t) => sum + (t.totalBudget ?? 0), 0);

  const pendingCount =
    summary.statusBreakdown?.find((s) => s.status === "SUBMITTED")?.count ?? 0;

  const filteredTrips = (trips ?? []).filter(
    (t) => tab === "all" || t.status === tab
  );

  return (
    <div className="space-y-5 pb-24 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* ── Header ── */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-3">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={user?.fullName}
              className="w-12 h-12 rounded-full object-cover border border-border"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center">
              <span className="text-sm font-bold text-primary">{initials}</span>
            </div>
          )}
          <div>
            <p className="text-[11px] text-muted-foreground leading-none mb-1">ສະບາຍດີ 👋</p>
            <h2 className="text-base font-bold leading-none">{greeting}</h2>
            {subtitle && (
              <p className="text-[11px] text-muted-foreground mt-0.5">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setImportOpen(true)}
            className="w-9 h-9 rounded-full flex items-center justify-center border border-border bg-card hover:bg-muted transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-muted-foreground" />
          </button>
          <button className="w-9 h-9 rounded-full flex items-center justify-center border border-border bg-card hover:bg-muted transition-colors relative">
            <Bell className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
      </div>

      <ImportExcelModal open={importOpen} onOpenChange={setImportOpen} />

      {/* ── Summary Cards (horizontal scroll) ── */}
      <div className="-mx-4 px-4 flex gap-3 overflow-x-auto pb-1 scrollbar-none">
        {/* Card 1: Pending Clearance Balance */}
        <div className="shrink-0 w-44 rounded-xl bg-primary p-4 flex flex-col gap-2">
          <div className="flex items-center gap-1.5 mb-auto">
            <Wallet className="w-4 h-4 text-black/70" />
            <span className="text-[11px] font-semibold text-black/70 uppercase tracking-wide">
              ລໍຖ້າສະສາງ
            </span>
          </div>
          <div className="text-lg font-num font-black tabular-nums text-black leading-none truncate">
            {formatMoney(pendingClearanceBalance)}
          </div>
          <p className="text-[10px] text-black/60 leading-tight">ເງິນແຮທີ່ຍັງບໍ່ໄດ້ສະສາງ</p>
        </div>

        {/* Card 2: Active Trips */}
        <div className="shrink-0 w-40 rounded-xl bg-card border border-border p-4 flex flex-col gap-2">
          <div className="flex items-center gap-1.5 mb-auto">
            <Plane className="w-4 h-4 text-success" />
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              ກຳລັງເດີນທາງ
            </span>
          </div>
          <div className="text-4xl font-num font-black tabular-nums text-foreground leading-none">
            {summary.activeTrips}
          </div>
          <p className="text-[10px] text-muted-foreground leading-tight">ທຣິບທີ່ດຳເນີນຢູ່</p>
        </div>

        {/* Card 3: Pending Approvals */}
        <div className="shrink-0 w-40 rounded-xl bg-card border border-border p-4 flex flex-col gap-2">
          <div className="flex items-center gap-1.5 mb-auto">
            <Clock className="w-4 h-4 text-warning" />
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              ລໍຖ້າອະນຸມັດ
            </span>
          </div>
          <div className="text-4xl font-num font-black tabular-nums text-foreground leading-none">
            {pendingCount}
          </div>
          <p className="text-[10px] text-muted-foreground leading-tight">ທຣິບລໍຖ້າກວດສອບ</p>
        </div>
      </div>

      {/* ── CTA Button ── */}
      <Link href="/trips/new">
        <button
          data-testid="btn-new-trip"
          className="w-full h-14 rounded-xl bg-primary text-black font-bold text-base flex items-center justify-center gap-2.5 shadow-lg hover:opacity-90 active:scale-[0.98] transition-all"
        >
          <Plus className="w-5 h-5" strokeWidth={2.5} />
          ສ້າງແຜນເດີນທາງໃໝ່
        </button>
      </Link>

      {/* ── Trip List with Filter Tabs ── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold tracking-tight flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-primary" />
            ລາຍການເດີນທາງ
          </h3>
          <Link href="/trips">
            <span className="text-xs text-muted-foreground hover:text-primary transition-colors cursor-pointer">ຈັດການ →</span>
          </Link>
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
          {FILTER_TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setTab(t.value)}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                tab === t.value
                  ? "bg-primary text-black"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Trip Cards */}
        {filteredTrips.length === 0 ? (
          <div className="py-14 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mb-3">
              <Plane className="w-7 h-7 text-primary" />
            </div>
            <p className="font-semibold text-sm mb-1">ຍັງບໍ່ມີລາຍການ</p>
            <p className="text-xs text-muted-foreground">
              ກົດ "ສ້າງແຜນເດີນທາງໃໝ່" ເພື່ອເລີ່ມຕົ້ນ
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTrips.map((trip) => {
              const spent = trip.totalSpent ?? 0;
              const budget = trip.totalBudget ?? 0;
              const pct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
              const over = spent > budget;

              return (
                <Link key={trip.id} href={`/trips/${trip.id}`}>
                  <div className="group rounded-xl bg-card border border-border overflow-hidden hover:border-primary/40 transition-all cursor-pointer active:scale-[0.99]">
                    {/* Top color bar */}
                    <div
                      className={`h-1 w-full ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : "bg-primary"}`}
                      style={{ opacity: 0.7 }}
                    />

                    <div className="p-4 space-y-3">
                      {/* Name + status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm truncate leading-tight">{trip.tripName}</h3>
                          {trip.destination && (
                            <div className="flex items-center gap-1 mt-0.5 text-muted-foreground">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="text-xs truncate">{trip.destination}</span>
                            </div>
                          )}
                        </div>
                        <StatusBadge status={trip.status} />
                      </div>

                      {/* Dates */}
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs">
                          {format(new Date(trip.startDate), "dd MMM")} →{" "}
                          {format(new Date(trip.endDate), "dd MMM yyyy")}
                        </span>
                      </div>

                      {/* Budget progress */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-baseline">
                          <span className="text-[10px] text-muted-foreground uppercase tracking-wide">ໃຊ້ຈ່າຍ</span>
                          <span className="text-[10px] text-muted-foreground uppercase tracking-wide">ງົບ</span>
                        </div>
                        <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${over ? "bg-destructive" : "bg-primary"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex justify-between items-baseline">
                          <span className={`text-sm font-num font-bold tabular-nums ${over ? "text-destructive" : "text-foreground"}`}>
                            {formatMoney(spent)}
                          </span>
                          <span className="text-xs font-num text-muted-foreground tabular-nums">
                            {formatMoney(budget)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
