import React, { useState } from "react";
import { useLocation } from "wouter";
import {
  useListTrips,
  useGetTrip,
  useGetCurrentUser,
  getListTripsQueryKey,
  getGetTripQueryKey,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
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
import ExpenseEntryModal from "@/components/ExpenseEntryModal";

export default function GlobalAddExpense() {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [noTripsDialogOpen, setNoTripsDialogOpen] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const { data: currentUser } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  const { data: tripsResult } = useListTrips({
    query: { queryKey: getListTripsQueryKey() },
  });
  const tripsUnknown = tripsResult as unknown as { data: Trip[] } | Trip[] | undefined;
  const trips: Trip[] | undefined = Array.isArray(tripsUnknown) ? tripsUnknown : (tripsUnknown as { data: Trip[] } | undefined)?.data;
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  // SUPER_ADMIN can add expenses to any trip; others only to their own
  const tripsArr = trips?.data ?? [];
  const ownTrips = isSuperAdmin
    ? tripsArr
    : tripsArr.filter((t) => t.ownerId === currentUser?.id);

  const { data: tripDetail } = useGetTrip(selectedTripId ?? 0, {
    query: {
      enabled: !!selectedTripId,
      queryKey: getGetTripQueryKey(selectedTripId ?? 0),
    },
  });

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
      const isOwned = ownTrips?.some((t) => t.id === tripId);
      if (isOwned === false) {
        toast({
          variant: "destructive",
          title: "ບໍ່ໄດ້ຮັບອະນຸຍາດ",
          description: "ທ່ານສາມາດເພີ່ມຄ່າໃຊ້ຈ່າຍໄດ້ສະເພາະການເດີນທາງຂອງທ່ານເທົ່ານັ້ນ.",
        });
        return;
      }
      openForTrip(tripId);
      return;
    }
    if (trips === undefined) {
      toast({
        title: "ກຳລັງໂຫຼດ...",
        description: "ກະລຸນາລໍຖ້າໃຫ້ໂຫຼດລາຍການເດີນທາງ.",
      });
      return;
    }
    if (ownTrips.length === 0) {
      setNoTripsDialogOpen(true);
      return;
    }
    if (ownTrips.length === 1) {
      openForTrip(ownTrips[0].id);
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
          aria-label="ເພີ່ມຄ່າໃຊ້ຈ່າຍ"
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
            <DialogTitle className="text-center">ສ້າງການເດີນທາງກ່ອນ</DialogTitle>
            <DialogDescription className="text-center">
              ທ່ານຈຳເປັນຕ້ອງສ້າງການເດີນທາງກ່ອນທີ່ຈະເພີ່ມຄ່າໃຊ້ຈ່າຍ.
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
              ສ້າງການເດີນທາງ
            </Button>
            <Button
              variant="outline"
              onClick={() => setNoTripsDialogOpen(false)}
            >
              ຍົກເລີກ
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>ເລືອກການເດີນທາງ</DialogTitle>
            <DialogDescription className="sr-only">ເລືອກການເດີນທາງທີ່ຕ້ອງການບັນທຶກຄ່າໃຊ້ຈ່າຍ</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-[60dvh] overflow-y-auto">
            {ownTrips?.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`picker-trip-${t.id}`}
                onClick={() => openForTrip(t.id)}
                className="w-full text-left p-3 border rounded-xl hover:bg-muted/50 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Plane className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">{t.tripName}</div>
                  {t.destination && (
                    <div className="text-xs text-muted-foreground truncate">
                      {t.destination}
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
              <Loader2 className="w-5 h-5 animate-spin" /> ກຳລັງໂຫຼດ...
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
