import React, { useState } from "react";
import { useUser } from "@clerk/clerk-react";
import { useGetDashboard, getGetDashboardQueryKey, useGetCurrentUser, getGetCurrentUserQueryKey, useListTrips, getListTripsQueryKey } from "@workspace/api-client-react";
import { format } from "date-fns";
import { Link } from "wouter";
import { Bell, Plus, Plane, MapPin, Calendar, TrendingUp, Clock, Wallet, AlertTriangle, CheckCircle, Banknote, BarChart3, ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import CreateTripModal from "@/components/CreateTripModal";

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

const YTD_COLORS = ["#E5FF00", "#3B82F6", "#8B5CF6", "#6B7280"];

function DonutChart({ segments }: { segments: { pct: number; color: string }[] }) {
  const r = 36;
  const cx = 50;
  const cy = 50;
  const circ = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full">
      {segments.map((seg, i) => {
        const dash = (seg.pct / 100) * circ;
        const offset = -(acc / 100) * circ;
        acc += seg.pct;
        return (
          <circle
            key={i}
            cx={cx} cy={cy} r={r}
            fill="none"
            stroke={seg.color}
            strokeWidth="16"
            strokeDasharray={`${dash} ${circ}`}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        );
      })}
      <circle cx={cx} cy={cy} r="24" fill="hsl(var(--background))" />
    </svg>
  );
}

type TripFilterStatus = "all" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "CLEARED";

const FILTER_TABS: { label: string; value: TripFilterStatus }[] = [
  { label: "ທັງໝົດ", value: "all" },
  { label: "ກຳລັງເດີນທາງ", value: "ACTIVE" },
  { label: "ລໍຖ້າກວດ", value: "SUBMITTED" },
  { label: "ອະນຸມັດແລ້ວ", value: "APPROVED" },
  { label: "ສຳເລັດ", value: "CLEARED" },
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
    return <Badge className={`text-[10px] px-2 py-0.5 font-medium shrink-0 border ${cfg.cls}`}>{cfg.label}</Badge>;
  }
  return <Badge variant="secondary" className="text-[10px] shrink-0">{status}</Badge>;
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

  const [tab, setTab] = useState<TripFilterStatus>("all");
  const [createOpen, setCreateOpen] = useState(false);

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
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl col-span-2 md:col-span-1" />
        </div>
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!summary) return null;

  const avatarUrl = clerkUser?.imageUrl;
  const initials = getInitials(user?.fullName || "U");
  const greeting = user?.fullName?.split(" ")[0] ?? "ທ່ານ";
  const roleLabel = user?.role === "MANAGER" ? "ຜູ້ຈັດການ" : user?.role === "FINANCE" ? "ການເງິນ" : user?.role === "ADMIN" ? "ຜູ້ດູແລ" : "ພະນັກງານ";
  const subtitle = [roleLabel, user?.department].filter(Boolean).join(" · ");

  const isManager = user?.role === "MANAGER" || user?.role === "ADMIN";
  const isFinance = user?.role === "FINANCE" || user?.role === "ADMIN";
  const canApprove = isManager || isFinance;

  const pendingClearanceBalance = (trips ?? [])
    .filter((t) => t.status === "SUBMITTED")
    .reduce((sum, t) => sum + (t.totalBudget ?? 0), 0);

  const pendingApprovalTrips = (trips ?? []).filter((t) => t.status === "SUBMITTED");
  const pendingClearTrips = (trips ?? []).filter((t) => t.status === "APPROVED");

  const pendingCount =
    summary.statusBreakdown?.find((s) => s.status === "SUBMITTED")?.count ?? 0;

  const filteredTrips = (trips ?? []).filter(
    (t) => tab === "all" || t.status === tab
  );

  // ── Action Center ─────────────────────────────────────────────────────────
  const rejectedTrips = (trips ?? []).filter((t) => t.status === "REJECTED");

  // ── YTD Analytics ─────────────────────────────────────────────────────────
  const currentYear = new Date().getFullYear();
  const ytdTrips = (trips ?? []).filter(
    (t) => new Date(t.startDate).getFullYear() === currentYear,
  );
  const ytdTotal = ytdTrips.reduce((s, t) => s + (t.totalSpent ?? 0), 0);

  // Attribute each trip's full spend to its dominant category
  const catAmtMap = new Map<string, number>();
  for (const t of ytdTrips) {
    const spent = t.totalSpent ?? 0;
    if (spent <= 0) continue;
    const key = t.topCategory?.categoryName ?? "ອື່ນໆ";
    catAmtMap.set(key, (catAmtMap.get(key) ?? 0) + spent);
  }
  const sortedCats = [...catAmtMap.entries()]
    .sort((a, b) => b[1] - a[1]);
  const top3 = sortedCats.slice(0, 3);
  const othersAmt = sortedCats.slice(3).reduce((s, [, v]) => s + v, 0);

  const donutSegments = [
    ...top3.map(([name, amt], i) => ({
      name,
      amt,
      pct: ytdTotal > 0 ? (amt / ytdTotal) * 100 : 0,
      color: YTD_COLORS[i],
    })),
    ...(othersAmt > 0
      ? [{ name: "ອື່ນໆ", amt: othersAmt, pct: ytdTotal > 0 ? (othersAmt / ytdTotal) * 100 : 0, color: YTD_COLORS[3] }]
      : []),
  ];

  return (
    <div className="space-y-5 pb-24 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* ── Header ── */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-3">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={user?.fullName}
              className="w-12 h-12 rounded-full object-cover border border-border shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
              <span className="text-sm font-bold text-primary">{initials}</span>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground leading-none mb-1">ສະບາຍດີ 👋</p>
            <h2 className="text-base font-bold leading-none truncate">{greeting}</h2>
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button className="w-9 h-9 rounded-full flex items-center justify-center border border-border bg-card hover:bg-muted transition-colors">
            <Bell className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
      </div>


      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-xl bg-primary p-3 md:p-5 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-1.5">
            <Wallet className="w-3 h-3 md:w-4 md:h-4 text-black/70 shrink-0" />
            <span className="text-[10px] md:text-xs font-semibold text-black/70 uppercase tracking-wide truncate">
              ລໍຖ້າສະສາງ
            </span>
          </div>
          <div className="text-sm md:text-xl font-num font-bold tabular-nums text-black leading-none truncate">
            {formatMoney(pendingClearanceBalance)}
          </div>
          <p className="text-[10px] md:text-sm text-black/60 leading-tight truncate">ເງິນແຮທີ່ຍັງບໍ່ໄດ້ສະສາງ</p>
        </div>

        <div className="rounded-xl bg-card border border-border p-3 md:p-5 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-1.5">
            <Plane className="w-3 h-3 md:w-4 md:h-4 text-success shrink-0" />
            <span className="text-[10px] md:text-xs font-semibold text-muted-foreground uppercase tracking-wide truncate">
              ກຳລັງເດີນທາງ
            </span>
          </div>
          <div className="text-base md:text-xl font-num font-bold tabular-nums text-foreground leading-none">
            {summary.activeTrips}
          </div>
          <p className="text-[10px] md:text-sm text-muted-foreground leading-tight">ທຣິບທີ່ດຳເນີນຢູ່</p>
        </div>

        <div className="col-span-2 md:col-span-1 rounded-xl bg-card border border-border p-3 md:p-5 flex flex-col gap-2 md:gap-3">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 md:w-4 md:h-4 text-warning shrink-0" />
            <span className="text-[10px] md:text-xs font-semibold text-muted-foreground uppercase tracking-wide truncate">
              ລໍຖ້າອະນຸມັດ
            </span>
          </div>
          <div className="text-base md:text-xl font-num font-bold tabular-nums text-foreground leading-none">
            {pendingCount}
          </div>
          <p className="text-[10px] md:text-sm text-muted-foreground leading-tight">ທຣິບລໍຖ້າກວດສອບ</p>
        </div>
      </div>

      {/* ── Action Center: Rejected Trips ── */}
      {rejectedTrips.length > 0 && (
        <div className="rounded-xl border border-red-500/50 bg-red-500/8 p-4 flex items-start gap-3">
          <div className="w-8 h-8 rounded-full bg-red-500/15 flex items-center justify-center shrink-0 mt-0.5">
            <AlertTriangle className="w-4 h-4 text-red-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-red-400 leading-tight">
              ຕ້ອງດຳເນີນການ: ມີ {rejectedTrips.length} ທຣິບ{rejectedTrips.length > 1 ? "" : ""} ທີ່ຕ້ອງແກ້ໄຂ
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 mb-3">
              ກະລຸນາກວດສອບ ແລະ ແກ້ໄຂຂໍ້ມູນທີ່ຖືກປະຕິເສດ
            </p>
            <div className="space-y-2">
              {rejectedTrips.map((trip) => (
                <Link key={trip.id} href={`/trips/${trip.id}`}>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-red-500/8 border border-red-500/25 px-3 py-2 hover:border-red-500/50 transition-all cursor-pointer">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate">{trip.tripName}</p>
                      {trip.destination && (
                        <p className="text-[10px] text-muted-foreground truncate">{trip.destination}</p>
                      )}
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Approval Queue (Manager / Finance only) ── */}
      {canApprove && pendingApprovalTrips.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-warning shrink-0" />
            <h3 className="text-sm font-bold tracking-tight">ລໍຖ້າການອະນຸມັດ</h3>
            <span className="text-[10px] font-semibold bg-warning/15 text-warning px-2 py-0.5 rounded-full">{pendingApprovalTrips.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingApprovalTrips.map((trip) => (
              <Link key={trip.id} href={`/trips/${trip.id}`}>
                <div className="rounded-xl bg-warning/5 border border-warning/30 p-4 hover:border-warning/60 transition-all cursor-pointer">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{trip.tripName}</p>
                      <p className="text-xs text-muted-foreground truncate">{trip.ownerName}</p>
                    </div>
                    <StatusBadge status={trip.status} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{format(new Date(trip.startDate), "dd MMM")} → {format(new Date(trip.endDate), "dd MMM yyyy")}</span>
                    <span className="font-num font-bold text-foreground">{formatMoney(trip.totalBudget ?? 0)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ── Clearance Queue (Finance only) ── */}
      {isFinance && pendingClearTrips.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4 text-blue-500 shrink-0" />
            <h3 className="text-sm font-bold tracking-tight">ລໍຖ້າການສະສາງ</h3>
            <span className="text-[10px] font-semibold bg-blue-500/15 text-blue-500 px-2 py-0.5 rounded-full">{pendingClearTrips.length}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingClearTrips.map((trip) => (
              <Link key={trip.id} href={`/trips/${trip.id}`}>
                <div className="rounded-xl bg-blue-500/5 border border-blue-500/30 p-4 hover:border-blue-500/60 transition-all cursor-pointer">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{trip.tripName}</p>
                      <p className="text-xs text-muted-foreground truncate">{trip.ownerName}</p>
                    </div>
                    <StatusBadge status={trip.status} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{format(new Date(trip.startDate), "dd MMM")} → {format(new Date(trip.endDate), "dd MMM yyyy")}</span>
                    <span className="font-num font-bold text-foreground">{formatMoney(trip.totalBudget ?? 0)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ── CTA Button ── */}
      <button
        data-testid="btn-new-trip"
        onClick={() => setCreateOpen(true)}
        className="w-full h-12 rounded-xl bg-primary text-black font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all"
      >
        <Plus className="w-5 h-5 shrink-0" strokeWidth={2.5} />
        ສ້າງແຜນໃໝ່
      </button>
      <CreateTripModal open={createOpen} onOpenChange={setCreateOpen} />

      {/* ── Spending Insights (YTD) ── */}
      {ytdTrips.length > 0 && (
        <div className="rounded-xl bg-card border border-border p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-primary shrink-0" />
              <h3 className="text-sm font-bold tracking-tight">ສະຖິຕິການໃຊ້ຈ່າຍ</h3>
              <span className="text-[10px] font-semibold bg-primary/10 text-primary px-2 py-0.5 rounded-full">YTD {currentYear}</span>
            </div>
            <span className="text-xs font-num font-bold tabular-nums text-foreground">{formatMoney(ytdTotal)}</span>
          </div>

          {donutSegments.length > 0 ? (
            <div className="flex items-center gap-4">
              {/* Donut Chart */}
              <div className="w-24 h-24 shrink-0">
                <DonutChart segments={donutSegments} />
              </div>

              {/* Legend + stacked bar */}
              <div className="flex-1 min-w-0 space-y-3">
                {/* Horizontal stacked bar */}
                <div className="flex h-2 w-full rounded-full overflow-hidden gap-px">
                  {donutSegments.map((seg, i) => (
                    <div
                      key={i}
                      className="h-full rounded-sm transition-all"
                      style={{ width: `${seg.pct}%`, backgroundColor: seg.color }}
                    />
                  ))}
                </div>

                {/* Category legend rows */}
                <div className="space-y-2">
                  {donutSegments.map((seg, i) => (
                    <div key={i} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="text-xs text-muted-foreground truncate">{seg.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] font-num text-muted-foreground">{Math.round(seg.pct)}%</span>
                        <span className="text-xs font-num font-bold tabular-nums text-foreground">{formatMoney(seg.amt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground text-center py-3">ຍັງບໍ່ມີຂໍ້ມູນການໃຊ້ຈ່າຍ</p>
          )}

          <div className="pt-1 border-t border-border/50 flex items-center justify-between text-[10px] text-muted-foreground">
            <span>{ytdTrips.length} ທຣິບ ໃນປີ {currentYear}</span>
            <span>ອ້າງອີງຈາກໝວດໝູ່ທີ່ໃຊ້ຈ່າຍສູງສຸດຂອງແຕ່ລະທຣິບ</span>
          </div>
        </div>
      )}

      {/* ── Trip List with Filter Tabs ── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold tracking-tight flex items-center gap-1.5 min-w-0">
            <TrendingUp className="w-4 h-4 text-primary shrink-0" />
            <span className="truncate">ລາຍການເດີນທາງ</span>
          </h3>
          <Link href="/trips">
            <span className="text-xs text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0">ຈັດການ →</span>
          </Link>
        </div>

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

        {filteredTrips.length === 0 ? (
          <div className="py-14 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mb-3">
              <Plane className="w-7 h-7 text-primary" />
            </div>
            <p className="font-semibold text-sm mb-1">ຍັງບໍ່ມີລາຍການ</p>
            <p className="text-xs text-muted-foreground">
              ກົດ "ສ້າງແຜນໃໝ່" ດ້ານເທິງ ເພື່ອເລີ່ມຕົ້ນ
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTrips.map((trip) => {
              const spent = trip.totalSpent ?? 0;
              const budget = trip.totalBudget ?? 0;
              const pct = budget > 0 ? Math.min((spent / budget) * 100, 100) : 0;
              const over = spent > budget;

              return (
                <Link key={trip.id} href={`/trips/${trip.id}`}>
                  <div className="group rounded-xl bg-card border border-border overflow-hidden hover:border-primary/40 transition-all cursor-pointer active:scale-[0.99] h-full">
                    <div
                      className={`h-1 w-full ${over ? "bg-destructive" : trip.status === "CLEARED" ? "bg-success" : trip.status === "APPROVED" ? "bg-blue-500" : "bg-primary"}`}
                      style={{ opacity: 0.7 }}
                    />

                    <div className="p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="font-bold text-sm text-foreground truncate leading-tight line-clamp-1">{trip.tripName}</h3>
                          {trip.destination && (
                            <div className="flex items-center gap-1.5 mt-1 text-muted-foreground">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="text-xs truncate">{trip.destination}</span>
                            </div>
                          )}
                        </div>
                        <StatusBadge status={trip.status} />
                      </div>

                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-xs truncate">
                          {format(new Date(trip.startDate), "dd MMM")} → {format(new Date(trip.endDate), "dd MMM yyyy")}
                        </span>
                      </div>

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
