import { Link } from "wouter";
import { useListExternalTrips } from "@workspace/api-client-react";
import { Plane, Plus, Calendar, MapPin } from "lucide-react";
import { useI18n } from "@/i18n";
import { getFlagEmoji, getCountryCodePreview } from "@/constants/destinations";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en")}`;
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
  const { data: trips, isLoading } = useListExternalTrips();
  const { t } = useI18n();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t.external.listTitle}</h1>
          <p className="text-sm text-muted-foreground">
            {t.external.listSubtitle}
          </p>
        </div>
        <Link href="/external/trips/new">
          <span
            data-testid="button-new-external-trip"
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {t.external.createNew}
          </span>
        </Link>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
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
            <Link key={trip.id} href={`/external/trips/${trip.id}`}>
              <div
                data-testid={`card-external-trip-${trip.id}`}
                className="rounded-2xl border border-border bg-card p-5 hover:border-primary/50 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-bold leading-tight">
                    {trip.tripName}
                  </h2>
                </div>
                <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {trip.destination && (
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" />
                      <span>{getFlagEmoji(getCountryCodePreview(trip.destination))}</span>
                      {trip.destination}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {fmtDate(trip.startDate)} – {fmtDate(trip.endDate)}
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground">{t.external.colPlanned}</p>
                    <p className="text-sm font-bold">
                      {fmtLak(trip.plannedTotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      {t.external.actualWithCount(trip.expenseCount)}
                    </p>
                    <p className="text-sm font-bold">
                      {fmtLak(trip.actualTotalLak)}
                    </p>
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
