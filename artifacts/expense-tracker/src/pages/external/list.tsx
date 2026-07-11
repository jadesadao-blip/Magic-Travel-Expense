import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  useListExternalTrips,
  useDeleteTrip,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import type { ExternalTripListItem } from "@workspace/api-client-react";
import { Plane, Plus, Calendar, MapPin, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { getFlagImageUrl, getCountryCodePreview } from "@/constants/destinations";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en")}`;
}

function fmtForeignAmount(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString("en", { maximumFractionDigits: 2 })}`;
}

/**
 * Format a LAK amount in the trip's base currency (dividing by baseRate). When
 * the base currency is LAK (no baseRate), the Kip value is shown directly.
 */
function fmtBase(currency: string, lak: number, baseRate: number | null): string {
  if (baseRate && baseRate > 0) {
    return `${currency} ${(lak / baseRate).toLocaleString("en", { maximumFractionDigits: 2 })}`;
  }
  return fmtLak(lak);
}

/**
 * One money cell on a trip card: a base-currency value with a small ≈ Kip
 * secondary line (only when the base currency differs from LAK), plus an
 * optional "% left" line for the remaining cell. A null value renders "—".
 */
function CardMoneyCell({
  label,
  currency,
  lak,
  baseRate,
  pct,
  pctLabel,
  testid,
}: {
  label: string;
  currency: string;
  lak: number | null;
  baseRate: number | null;
  pct?: number | null;
  pctLabel?: (n: number) => string;
  testid?: string;
}) {
  const hasBase = baseRate != null && baseRate > 0;
  return (
    <div className="min-w-0" data-testid={testid}>
      <p className="text-[11px] text-muted-foreground truncate">{label}</p>
      {lak == null ? (
        <p className="text-sm font-bold">—</p>
      ) : (
        <>
          <p className="text-sm font-bold truncate">{fmtBase(currency, lak, baseRate)}</p>
          {hasBase && (
            <p className="text-[10px] text-muted-foreground truncate">
              ≈ {fmtLak(lak)}
            </p>
          )}
        </>
      )}
      {pct != null && pctLabel && (
        <p className="text-[10px] font-medium text-primary">{pctLabel(pct)}</p>
      )}
    </div>
  );
}

function fmtDate(d: string): string {
  const date = new Date(d.includes("T") ? d : `${d}T00:00:00`);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function ExternalTripsList() {
  const { data: trips, isLoading, isError, refetch } = useListExternalTrips();
  const { t } = useI18n();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { mutateAsync: deleteTrip, isPending: isDeleting } = useDeleteTrip();
  const [, setLocation] = useLocation();

  const [tripToDelete, setTripToDelete] = useState<ExternalTripListItem | null>(null);

  async function handleConfirmDelete() {
    if (!tripToDelete) return;
    try {
      await deleteTrip({ tripId: tripToDelete.id });
      await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      toast({ title: t.external.deleteTripSuccess });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 403 || status === 400) {
        toast({ variant: "destructive", title: t.external.deleteTripStatusError });
      } else {
        toast({ variant: "destructive", title: t.external.deleteFail });
      }
    } finally {
      setTripToDelete(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight break-words">{t.external.listTitle}</h1>
          <p className="text-sm text-muted-foreground">
            {t.external.listSubtitle}
          </p>
        </div>
        <Link href="/external/trips/new">
          <span
            data-testid="button-new-external-trip"
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="h-4 w-4 shrink-0" />
            {t.external.createNew}
          </span>
        </Link>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : isError ? (
        <div
          data-testid="external-list-error"
          className="flex flex-col items-center justify-center gap-4 py-20 text-center"
        >
          <p className="text-base font-semibold text-foreground">{t.common.loadFailed}</p>
          <button
            onClick={() => refetch()}
            data-testid="button-retry-external-list"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 active:scale-95 transition-all"
          >
            {t.common.retry}
          </button>
        </div>
      ) : !trips || trips.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
            <Plane className="h-8 w-8 text-muted-foreground" />
          </div>
          <p className="text-lg font-semibold">{t.external.emptyTitle}</p>
          <p className="text-sm text-muted-foreground mb-6">
            {t.external.emptyDesc}
          </p>
          <Link href="/external/trips/new">
            <span className="inline-flex items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-xl font-bold text-sm cursor-pointer">
              <Plus className="h-4 w-4" />
              {t.external.emptyCta}
            </span>
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {trips.map((trip) => (
            <div key={trip.id} className="relative">
              <Link href={`/external/trips/${trip.id}`}>
                <div
                  data-testid={`card-external-trip-${trip.id}`}
                  className="rounded-2xl border border-border bg-card p-5 hover:border-primary/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-lg font-bold leading-tight pr-6">
                      {trip.tripName}
                    </h2>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                    {trip.destination && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5" />
                        <img
                          src={getFlagImageUrl(getCountryCodePreview(trip.destination))}
                          alt=""
                          className="h-3 w-4 rounded-[2px] object-cover"
                        />
                        {trip.destination}
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" />
                      {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)}
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3">
                    <CardMoneyCell
                      label={t.external.totalCashDisplay}
                      currency={trip.baseCurrency}
                      lak={trip.totalCash}
                      baseRate={trip.baseRate}
                      testid={`card-cash-${trip.id}`}
                    />
                    <CardMoneyCell
                      label={t.external.cardSpent}
                      currency={trip.baseCurrency}
                      lak={trip.actualTotalLak}
                      baseRate={trip.baseRate}
                      testid={`card-spent-${trip.id}`}
                    />
                    <CardMoneyCell
                      label={t.external.cardRemaining}
                      currency={trip.baseCurrency}
                      lak={
                        trip.totalCash != null
                          ? trip.totalCash - trip.actualTotalLak
                          : null
                      }
                      baseRate={trip.baseRate}
                      pct={
                        trip.totalCash != null && trip.totalCash > 0
                          ? Math.round(
                              ((trip.totalCash - trip.actualTotalLak) / trip.totalCash) * 100,
                            )
                          : null
                      }
                      pctLabel={t.external.pctLeft}
                      testid={`card-remaining-${trip.id}`}
                    />
                  </div>
                </div>
                {(trip.currencyTotals ?? []).filter((c) => c.currency !== "LAK").length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(trip.currencyTotals ?? [])
                      .filter((c) => c.currency !== "LAK")
                      .map((c) => (
                        <span
                          key={c.currency}
                          className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          {fmtForeignAmount(c.currency, c.amount)}
                        </span>
                      ))}
                  </div>
                )}
            </Link>

              {trip.isOwner && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      data-testid={`btn-trip-menu-${trip.id}`}
                      className="absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors z-10"
                      onClick={(e) => e.preventDefault()}
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      data-testid={`btn-edit-trip-${trip.id}`}
                      className="gap-2"
                      onSelect={() =>
                        setLocation(`/external/trips/${trip.id}?edit=plan`)
                      }
                    >
                      <Pencil className="h-4 w-4" />
                      {t.external.editPlanButton}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      data-testid={`btn-delete-trip-${trip.id}`}
                      className="text-destructive focus:text-destructive gap-2"
                      onSelect={() => setTripToDelete(trip)}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t.external.deleteTripLabel}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          ))}
        </div>
      )}

      <AlertDialog open={!!tripToDelete} onOpenChange={(open) => !open && setTripToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.external.deleteTripConfirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.external.deleteTripConfirmDesc(tripToDelete?.tripName ?? "")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.external.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {t.external.deleteTripLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
