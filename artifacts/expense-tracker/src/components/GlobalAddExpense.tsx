import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import {
  useListTrips,
  useGetTrip,
  useGetCurrentUser,
  getListTripsQueryKey,
  getGetTripQueryKey,
  getGetCurrentUserQueryKey,
  type Trip,
} from "@workspace/api-client-react";
import { Plus, Plane, Loader2, MapPin } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { localizeDestination } from "@/constants/destinations";
import ExpenseEntryModal from "@/components/ExpenseEntryModal";

export default function GlobalAddExpense() {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const { t, lang } = useI18n();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [noTripsDialogOpen, setNoTripsDialogOpen] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const { data: currentUser } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  const { data: tripsPage } = useListTrips(undefined, {
    query: { queryKey: getListTripsQueryKey() },
  });
  const tripsLoading = tripsPage === undefined;
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  // SUPER_ADMIN can add expenses to any trip; owners and EDITORs to their own/shared trips
  const ownTrips = isSuperAdmin
    ? tripsPage?.data
    : tripsPage?.data?.filter((tr: Trip) =>
        tr.ownerId === currentUser?.id ||
        (tr as { myRole?: string | null }).myRole === "EDITOR"
      );

  const { data: tripDetail } = useGetTrip(selectedTripId ?? 0, {
    query: {
      enabled: !!selectedTripId,
      queryKey: getGetTripQueryKey(selectedTripId ?? 0),
    },
  });

  // If the picker was opened while trips were still loading, apply the
  // no-trips / single-trip shortcuts once the trips query resolves.
  useEffect(() => {
    if (!pickerOpen || tripsLoading) return;
    if (!ownTrips || ownTrips.length === 0) {
      setPickerOpen(false);
      setNoTripsDialogOpen(true);
    } else if (ownTrips.length === 1) {
      openForTrip(ownTrips[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickerOpen, tripsLoading, ownTrips?.length]);

  // Hide while creating a trip, on onboarding, and on settings/profile pages.
  if (/^\/trips\/new$/.test(location)) return null;
  if (/^\/onboarding$/.test(location)) return null;
  if (/^\/settings$/.test(location)) return null;

  function openForTrip(tripId: number) {
    setSelectedTripId(tripId);
    setPickerOpen(false);
    setModalOpen(true);
  }

  function handleFabClick() {
    const detailMatch = location.match(/^\/trips\/(\d+)(\/.*)?$/);
    if (detailMatch) {
      const tripId = Number(detailMatch[1]);
      // Verify the user owns this trip before opening the expense modal
      const isOwned = ownTrips?.some((tr: Trip) => tr.id === tripId);
      if (isOwned === false) {
        toast({
          variant: "destructive",
          title: t.modalMisc.notAllowedTitle,
          description: t.modalMisc.notAllowedDesc,
        });
        return;
      }
      openForTrip(tripId);
      return;
    }
    if (tripsLoading) {
      // Open the picker immediately in a loading state; the effect below
      // applies the no-trips / single-trip shortcuts once trips resolve.
      setPickerOpen(true);
      return;
    }
    if (!ownTrips || ownTrips.length === 0) {
      setNoTripsDialogOpen(true);
      return;
    }
    if (ownTrips!.length === 1) {
      openForTrip(ownTrips![0].id);
      return;
    }
    setPickerOpen(true);
  }

  return (
    <>
      <div className="fixed bottom-20 md:bottom-8 right-4 md:right-8 z-50">
        <button
          data-testid="fab-add-expense-global"
          onClick={handleFabClick}
          className="flex items-center justify-center w-16 h-16 bg-primary text-primary-foreground rounded-full shadow-[0_0_24px_-2px_hsl(var(--primary)/0.7)] hover:scale-105 active:scale-95 transition-transform"
          aria-label={t.modalMisc.addExpenseAria}
        >
          <Plus className="w-6 h-6" />
        </button>
      </div>

      <Dialog open={noTripsDialogOpen} onOpenChange={setNoTripsDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 text-primary mx-auto mb-2">
              <MapPin className="w-6 h-6" />
            </div>
            <DialogTitle className="text-center">
              {t.modalMisc.createTripFirstTitle}
            </DialogTitle>
            <DialogDescription className="text-center">
              {t.modalMisc.createTripFirstDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 pt-2">
            <Button
              data-testid="no-trips-create-trip-cta"
              onClick={() => {
                setNoTripsDialogOpen(false);
                setLocation("/trips/new");
              }}
            >
              {t.modalMisc.createTrip}
            </Button>
            <Button
              variant="outline"
              onClick={() => setNoTripsDialogOpen(false)}
            >
              {t.common.cancel}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.modalMisc.selectTripTitle}</DialogTitle>
            <DialogDescription className="sr-only">
              {t.modalMisc.selectTripDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[60dvh] overflow-y-auto">
            {tripsLoading && (
              <div
                data-testid="picker-trips-loading"
                className="flex items-center justify-center gap-2 py-6 text-muted-foreground text-sm"
              >
                <Loader2 className="w-5 h-5 animate-spin" />{" "}
                {t.modalMisc.loadingEllipsis}
              </div>
            )}
            {ownTrips?.map((tr: Trip) => (
              <button
                key={tr.id}
                type="button"
                data-testid={`picker-trip-${tr.id}`}
                onClick={() => openForTrip(tr.id)}
                className="w-full text-left p-3 border rounded-xl hover:bg-muted/50 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Plane className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">{tr.tripName}</div>
                  {tr.destination && (
                    <div className="text-xs text-muted-foreground truncate">
                      {localizeDestination(tr.destination, lang)}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {modalOpen && !tripDetail && (
        <Dialog open onOpenChange={() => setModalOpen(false)}>
          <DialogContent className="max-w-xs">
            <div className="flex items-center justify-center gap-2 py-6 text-muted-foreground text-sm">
              <Loader2 className="w-5 h-5 animate-spin" />{" "}
              {t.modalMisc.loadingEllipsis}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {tripDetail && (
        <ExpenseEntryModal
          trip={tripDetail}
          open={modalOpen}
          onOpenChange={setModalOpen}
        />
      )}
    </>
  );
}
