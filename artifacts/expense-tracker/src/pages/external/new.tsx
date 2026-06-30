import { useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateExternalTrip,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import { DESTINATION_LIST } from "@/constants/destinations";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";

interface ActivityRow {
  name: string;
  plannedAmount: string;
}

function todayInput(): string {
  return new Date().toISOString().split("T")[0];
}

export default function ExternalTripNew() {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const createTrip = useCreateExternalTrip();

  const [tripName, setTripName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState(todayInput());
  const [endDate, setEndDate] = useState(todayInput());
  const [activities, setActivities] = useState<ActivityRow[]>([
    { name: "", plannedAmount: "" },
  ]);

  function updateActivity(i: number, patch: Partial<ActivityRow>) {
    setActivities((prev) =>
      prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)),
    );
  }

  function addActivity() {
    setActivities((prev) => [...prev, { name: "", plannedAmount: "" }]);
  }

  function removeActivity(i: number) {
    setActivities((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function handleSubmit() {
    if (!tripName.trim()) {
      toast({ variant: "destructive", title: t.external.validateName });
      return;
    }
    if (!startDate || !endDate) {
      toast({ variant: "destructive", title: t.external.validateDates });
      return;
    }
    const cleanActivities = activities
      .filter((a) => a.name.trim().length > 0)
      .map((a) => ({
        name: a.name.trim(),
        plannedAmount:
          a.plannedAmount.trim() === ""
            ? null
            : Number(a.plannedAmount.replace(/,/g, "")),
      }));

    try {
      const res = await createTrip.mutateAsync({
        data: {
          tripName: tripName.trim(),
          destination: destination || null,
          startDate,
          endDate,
          activities: cleanActivities,
        },
      });
      await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      toast({ title: t.external.createSuccess });
      setLocation(`/external/trips/${res.id}`);
    } catch {
      toast({ variant: "destructive", title: t.external.createFail });
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <button
        onClick={() => setLocation("/external")}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        {t.external.back}
      </button>

      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t.external.newTripTitle}</h1>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="tripName">{t.external.tripNameLabel}</Label>
          <Input
            id="tripName"
            data-testid="input-external-trip-name"
            value={tripName}
            onChange={(e) => setTripName(e.target.value)}
            placeholder={t.external.tripNamePlaceholder}
          />
        </div>

        <div className="space-y-2">
          <Label>{t.external.destinationLabel}</Label>
          <Select value={destination} onValueChange={setDestination}>
            <SelectTrigger data-testid="select-external-destination">
              <SelectValue placeholder={t.external.destinationPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {DESTINATION_LIST.map((d) => (
                <SelectItem key={d.code} value={d.label}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="startDate">{t.external.startDateLabel}</Label>
            <Input
              id="startDate"
              type="date"
              data-testid="input-external-start-date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="endDate">{t.external.endDateLabel}</Label>
            <Input
              id="endDate"
              type="date"
              data-testid="input-external-end-date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold">{t.external.activitiesTitle}</h2>
            <p className="text-xs text-muted-foreground">
              {t.external.activitiesHint}
            </p>
          </div>
          <button
            onClick={addActivity}
            data-testid="button-add-activity-row"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <Plus className="h-4 w-4" />
            {t.external.add}
          </button>
        </div>

        <div className="space-y-3">
          {activities.map((a, i) => (
            <div key={i} className="flex gap-2 items-start">
              <Input
                data-testid={`input-activity-name-${i}`}
                value={a.name}
                onChange={(e) => updateActivity(i, { name: e.target.value })}
                placeholder={t.external.activityNamePlaceholder}
                className="flex-1"
              />
              <Input
                data-testid={`input-activity-amount-${i}`}
                value={a.plannedAmount}
                onChange={(e) =>
                  updateActivity(i, {
                    plannedAmount: e.target.value.replace(/[^0-9.]/g, ""),
                  })
                }
                placeholder={t.external.budgetPlaceholder}
                inputMode="decimal"
                className="w-32"
              />
              {activities.length > 1 && (
                <button
                  onClick={() => removeActivity(i)}
                  data-testid={`button-remove-activity-${i}`}
                  className="h-10 w-10 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <button
        onClick={handleSubmit}
        disabled={createTrip.isPending}
        data-testid="button-submit-external-trip"
        className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50"
      >
        {createTrip.isPending && (
          <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        )}
        {t.external.createTrip}
      </button>
    </div>
  );
}
