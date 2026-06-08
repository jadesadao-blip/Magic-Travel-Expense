import React, { useState } from "react";
import { useLocation } from "wouter";
import {
  useListTrips,
  useGetTrip,
  getListTripsQueryKey,
  getGetTripQueryKey,
} from "@workspace/api-client-react";
import { Plus, Plane, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import ExpenseEntryModal from "@/components/ExpenseEntryModal";

export default function GlobalAddExpense() {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();

  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const { data: trips } = useListTrips({
    query: { queryKey: getListTripsQueryKey() },
  });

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
      openForTrip(Number(detailMatch[1]));
      return;
    }
    if (trips === undefined) {
      toast({
        title: "ກຳລັງໂຫຼດ...",
        description: "ກະລຸນາລໍຖ້າໃຫ້ໂຫຼດລາຍການເດີນທາງ.",
      });
      return;
    }
    if (trips.length === 0) {
      toast({
        title: "ຍັງບໍ່ມີການເດີນທາງ",
        description: "ກະລຸນາສ້າງການເດີນທາງກ່ອນເພີ່ມຄ່າໃຊ້ຈ່າຍ.",
      });
      setLocation("/trips/new");
      return;
    }
    if (trips.length === 1) {
      openForTrip(trips[0].id);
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

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>ເລືອກການເດີນທາງ</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-[60dvh] overflow-y-auto">
            {trips?.map((t) => (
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
