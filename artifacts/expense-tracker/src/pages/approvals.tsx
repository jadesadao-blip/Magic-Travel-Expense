import React from "react";
import { Link } from "wouter";
import { useListTrips, getListTripsQueryKey } from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import { CheckCircle, MapPin, Calendar, User, FileX, Loader2 } from "lucide-react";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";
import { useI18n } from "@/i18n";

const formatMoney = (val: number) =>
  new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(val)
    .replace("LAK", "₭");

export default function ApprovalsPage() {
  const { t } = useI18n();
  const { data: tripsPage, isLoading, isError, isFetching, dataUpdatedAt, refetch } = useListTrips(undefined, {
    query: { queryKey: getListTripsQueryKey(), refetchInterval: 30_000 },
  });
  const refreshIndicator = useLastRefreshed(isFetching, dataUpdatedAt ?? 0);

  const submittedTrips = (tripsPage?.data ?? [] as Trip[]).filter((t: Trip) => t.status === "SUBMITTED");

  if (isLoading) {
    return (
      <div className="space-y-4 pb-24">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-32" />
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        data-testid="approvals-error"
        className="py-16 flex flex-col items-center justify-center text-center px-4 border border-dashed border-destructive/40 rounded-xl bg-destructive/5"
      >
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
          <FileX className="w-8 h-8 text-destructive" />
        </div>
        <h3 className="text-base font-bold mb-1.5 text-destructive">{t.common.loadFailed}</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          {t.pages.approvals.fetchError}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="approvals-retry-button"
        >
          {isFetching ? (
            <>
              <Loader2 className="w-3 h-3 animate-spin mr-1.5" />
              {`${t.common.loading}…`}
            </>
          ) : (
            t.common.retry
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-24 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t.pages.approvals.title}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t.pages.approvals.pendingCount(submittedTrips.length)}
          </p>
        </div>
        <RefreshIndicator {...refreshIndicator} />
      </div>

      {submittedTrips.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center px-4 border border-dashed border-border rounded-xl bg-card/50">
          <div className="w-16 h-16 rounded-full bg-success/10 flex items-center justify-center mb-4">
            <CheckCircle className="w-8 h-8 text-success" />
          </div>
          <h3 className="text-base font-bold mb-1.5">{t.pages.approvals.emptyTitle}</h3>
          <p className="text-sm text-muted-foreground max-w-xs">
            {t.pages.approvals.emptySubtitle}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {submittedTrips.map((trip: Trip) => (
            <Link key={trip.id} href={`/trips/${trip.id}`} className="block">
              <div
                data-testid={`approval-row-${trip.id}`}
                className="rounded-xl bg-card border border-warning/30 hover:border-warning/60 transition-all cursor-pointer active:scale-[0.99] overflow-hidden"
              >
                <div className="h-1 w-full bg-warning/60" />
                <div className="p-4 space-y-3">

                  {/* Top row: name + amount */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold text-sm leading-tight truncate">{trip.tripName}</h3>
                      {trip.ownerName && (
                        <div className="flex items-center gap-1.5 mt-1 text-muted-foreground">
                          <User className="w-3 h-3 shrink-0" />
                          <span className="text-xs truncate">{trip.ownerName}</span>
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-num font-bold tabular-nums">{formatMoney(trip.totalBudget ?? 0)}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{t.pages.approvals.totalBudget}</p>
                    </div>
                  </div>

                  {/* Bottom row: destination + dates */}
                  <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
                    {trip.destination && (
                      <span className="flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {trip.destination}
                      </span>
                    )}
                    <span className="flex items-center gap-1 shrink-0">
                      <Calendar className="w-3 h-3 shrink-0" />
                      {format(parseLocalDate(trip.startDate), "dd MMM")}
                      {" → "}
                      {format(parseLocalDate(trip.endDate), "dd MMM yyyy")}
                    </span>
                    {trip.createdAt && (
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {t.pages.approvals.submittedOn(format(new Date(trip.createdAt), "dd/MM/yyyy"))}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
