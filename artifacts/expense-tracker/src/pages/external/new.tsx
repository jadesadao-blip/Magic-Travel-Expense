import { useRef, useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateExternalTrip,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import { DESTINATION_LIST, getCountryCodePreview } from "@/constants/destinations";
import { LAO_PROVINCES } from "@/constants/laoProvinces";
import {
  getCurrencyOptions,
  getDefaultRate,
  getCurrencySymbol,
} from "@workspace/currency";
import type { ComponentType } from "react";
import LA from "country-flag-icons/react/3x2/LA";
import KH from "country-flag-icons/react/3x2/KH";
import TH from "country-flag-icons/react/3x2/TH";
import VN from "country-flag-icons/react/3x2/VN";
import MM from "country-flag-icons/react/3x2/MM";
import CN from "country-flag-icons/react/3x2/CN";
import MY from "country-flag-icons/react/3x2/MY";
import SG from "country-flag-icons/react/3x2/SG";
import IN from "country-flag-icons/react/3x2/IN";
import JP from "country-flag-icons/react/3x2/JP";
import KR from "country-flag-icons/react/3x2/KR";
import US from "country-flag-icons/react/3x2/US";
import AU from "country-flag-icons/react/3x2/AU";
import EU from "country-flag-icons/react/3x2/EU";
import RU from "country-flag-icons/react/3x2/RU";
import GB from "country-flag-icons/react/3x2/GB";
import AE from "country-flag-icons/react/3x2/AE";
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
  dayNumber?: number | null;
}

/** Key used to remember the currency nudge dismissal across sessions. */
const CURRENCY_NUDGE_KEY = "external.nudge.currency.dismissed";

function formatThousands(value: string): string {
  const stripped = value.replace(/,/g, "");
  const num = parseFloat(stripped);
  if (!Number.isFinite(num)) return value;
  if (stripped.includes(".")) {
    const [intPart, decPart] = stripped.split(".");
    const formatted = Number(intPart).toLocaleString("en-US");
    return `${formatted}.${decPart}`;
  }
  return num.toLocaleString("en-US");
}

/**
 * Live-format a numeric field as the user types: insert thousands separators in
 * the integer part while preserving an in-progress decimal (trailing dot, any
 * number of decimal digits). Strips any non-numeric characters and collapses
 * multiple dots so the comma/decimal mark always renders immediately rather than
 * only on blur.
 */
function formatLiveNumber(value: string): string {
  let cleaned = value.replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    cleaned =
      cleaned.slice(0, firstDot + 1) +
      cleaned.slice(firstDot + 1).replace(/\./g, "");
  }
  if (cleaned === "") return "";
  const [intPart, decPart] = cleaned.split(".");
  const intFormatted =
    intPart === "" ? "0" : Number(intPart).toLocaleString("en-US");
  return cleaned.includes(".") ? `${intFormatted}.${decPart ?? ""}` : intFormatted;
}

const FLAG_COMPONENTS: Record<string, ComponentType<{ className?: string; title?: string }>> = {
  LA, KH, TH, VN, MM, CN, MY, SG, IN, JP, KR, US, AU, EU, RU, GB, AE,
};

/** Sentinel option value for the domestic (within-Laos) destination choice. */
const DOMESTIC_OPTION = "__DOMESTIC__";

function FlagIcon({ code, className }: { code: string; className?: string }) {
  const Comp = FLAG_COMPONENTS[code];
  if (!Comp) return null;
  return <Comp className={className} />;
}

function todayInput(): string {
  return new Date().toISOString().split("T")[0];
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

function fmtDateShort(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function getDayCount(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`).getTime();
  const e = new Date(`${end}T00:00:00`).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

export default function ExternalTripNew() {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const createTrip = useCreateExternalTrip();

  const [tripName, setTripName] = useState("");
  const [destination, setDestination] = useState("");
  const [destType, setDestType] = useState<"international" | "domestic">("international");
  const [startDate, setStartDate] = useState(todayInput());
  const [endDate, setEndDate] = useState(todayInput());
  const [activities, setActivities] = useState<ActivityRow[]>([
    { name: "", plannedAmount: "" },
  ]);
  const [budgetCurrency, setBudgetCurrency] = useState("LAK");
  const [budgetRate, setBudgetRate] = useState("");
  const [totalCash, setTotalCash] = useState("");
  const [splitByDay, setSplitByDay] = useState(false);
  const [currencyNudgeDismissed, setCurrencyNudgeDismissed] = useState(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem(CURRENCY_NUDGE_KEY) === "1",
  );

  function dismissCurrencyNudge() {
    setCurrencyNudgeDismissed(true);
    if (typeof window !== "undefined")
      window.localStorage.setItem(CURRENCY_NUDGE_KEY, "1");
  }

  const currencySymbol = getCurrencySymbol(budgetCurrency);
  const isForeign = budgetCurrency !== "LAK";

  const nameInputs = useRef<(HTMLInputElement | null)[]>([]);

  const hasDates = !!startDate && !!endDate && endDate >= startDate;
  const dayCount = hasDates ? getDayCount(startDate, endDate) : 0;

  // Domestic (within-Laos) plans always preview the Lao flag; international
  // plans map the selected country label to its ISO code. Both are shown as a
  // very faint watermark behind the form (see the flag block below).
  const selectedCode =
    destType === "domestic"
      ? "LA"
      : destination
        ? getCountryCodePreview(destination)
        : null;
  const showFlag = !!selectedCode;

  // Currency options: base set (LAK/USD/CNY/THB) plus the destination's own
  // currency, resolved from the selected country. Rates come from the built-in
  // default table (no live FX API) and stay editable in the form.
  const currencyOptions = getCurrencyOptions(selectedCode);

  // Apply a foreign currency, seeding the editable rate from the default table.
  function selectBudgetCurrency(next: string) {
    setBudgetCurrency(next);
    if (next === "LAK") {
      setBudgetRate("");
    } else {
      const def = getDefaultRate(next);
      setBudgetRate(def > 0 ? formatThousands(String(def)) : "");
    }
  }

  // When the destination changes such that the previously-picked currency is no
  // longer offered, fall back to LAK so the select never shows a stale value.
  useEffect(() => {
    if (!currencyOptions.includes(budgetCurrency)) {
      setBudgetCurrency("LAK");
      setBudgetRate("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCode]);

  function focusRow(i: number) {
    requestAnimationFrame(() => nameInputs.current[i]?.focus());
  }

  function updateActivity(i: number, patch: Partial<ActivityRow>) {
    setActivities((prev) =>
      prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)),
    );
  }

  function addActivity(dayNumber?: number | null) {
    setActivities((prev) => [...prev, { name: "", plannedAmount: "", dayNumber: dayNumber ?? null }]);
  }

  function removeActivity(i: number) {
    setActivities((prev) => prev.filter((_, idx) => idx !== i));
  }

  function handleToggleSplitByDay(on: boolean) {
    setSplitByDay(on);
    if (!on) {
      setActivities((prev) => prev.map((a) => ({ ...a, dayNumber: null })));
    } else if (on && dayCount > 0) {
      setActivities((prev) =>
        prev.map((a) => (a.dayNumber == null ? { ...a, dayNumber: 1 } : a)),
      );
    }
  }

  function applySuggestion(key: string, label: string, dayNumber?: number | null) {
    if (key === "other") {
      setActivities((prev) => {
        focusRow(prev.length);
        return [...prev, { name: "", plannedAmount: "", dayNumber: dayNumber ?? null }];
      });
      return;
    }
    const existingIdx = activities.findIndex(
      (a) => a.name.trim() === label && (dayNumber == null || a.dayNumber === dayNumber),
    );
    if (existingIdx >= 0) {
      focusRow(existingIdx);
      return;
    }
    const emptyIdx = activities.findIndex(
      (a) => a.name.trim() === "" && (dayNumber == null || a.dayNumber === dayNumber),
    );
    if (emptyIdx >= 0) {
      updateActivity(emptyIdx, { name: label });
      focusRow(emptyIdx);
    } else {
      setActivities((prev) => {
        focusRow(prev.length);
        return [...prev, { name: label, plannedAmount: "", dayNumber: dayNumber ?? null }];
      });
    }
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
    const hasBudgets = activities.some(
      (a) => a.name.trim().length > 0 && a.plannedAmount.trim() !== "",
    );
    const hasCash = totalCash.trim() !== "";
    const rateNum = isForeign ? Number(budgetRate.replace(/,/g, "")) : 1;
    // A foreign rate is required whenever any amount (activity budget OR total
    // cash) would be converted to kip; otherwise the value is silently dropped.
    if (
      isForeign &&
      (hasBudgets || hasCash) &&
      (!Number.isFinite(rateNum) || rateNum <= 0)
    ) {
      toast({ variant: "destructive", title: t.external.rateMustBePositive });
      return;
    }

    const cleanActivities = activities
      .filter((a) => a.name.trim().length > 0)
      .map((a) => {
        const raw =
          a.plannedAmount.trim() === ""
            ? null
            : Number(a.plannedAmount.replace(/,/g, ""));
        return {
          name: a.name.trim(),
          plannedAmount: raw === null ? null : raw * rateNum,
          dayNumber: a.dayNumber ?? null,
        };
      });

    const sendRate = isForeign && Number.isFinite(rateNum) && rateNum > 0;

    // Total cash is entered in the selected budget currency; store it in kip so
    // it stays comparable to expenses regardless of the currency it was typed in.
    const cashRaw =
      totalCash.trim() === "" ? null : Number(totalCash.replace(/,/g, ""));
    const totalCashLak =
      cashRaw != null && Number.isFinite(cashRaw) && cashRaw > 0
        ? cashRaw * rateNum
        : null;

    try {
      const res = await createTrip.mutateAsync({
        data: {
          tripName: tripName.trim(),
          destination: destination || null,
          startDate,
          endDate,
          // Only mark a foreign base currency when we also have a valid rate to
          // store, so the plan always has a displayable kip equivalent.
          ...(sendRate ? { baseCurrency: budgetCurrency } : {}),
          activities: cleanActivities,
          ...(totalCashLak != null ? { totalCash: totalCashLak } : {}),
          ...(sendRate
            ? { exchangeRates: [{ currency: budgetCurrency, rate: rateNum }] }
            : {}),
        },
      });
      await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      toast({ title: t.external.createSuccess });
      setLocation(`/external/trips/${res.id}`);
    } catch (err: unknown) {
      const serverMsg = (err as { data?: { error?: string } } | null)?.data?.error;
      toast({
        variant: "destructive",
        title: t.external.createFail,
        ...(serverMsg ? { description: serverMsg } : {}),
      });
    }
  }

  const rateNum = isForeign ? Number(budgetRate.replace(/,/g, "")) : 1;
  const totalInCurrency = activities.reduce((sum, a) => {
    const n = parseFloat(a.plannedAmount.replace(/,/g, ""));
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
  const totalInKip = totalInCurrency * (Number.isFinite(rateNum) && rateNum > 0 ? rateNum : 1);

  const dayActivitiesByDay: Map<number, { row: ActivityRow; idx: number }[]> = new Map();
  const generalActivities: { row: ActivityRow; idx: number }[] = [];
  activities.forEach((row, idx) => {
    if (splitByDay && row.dayNumber != null) {
      const list = dayActivitiesByDay.get(row.dayNumber) ?? [];
      list.push({ row, idx });
      dayActivitiesByDay.set(row.dayNumber, list);
    } else {
      generalActivities.push({ row, idx });
    }
  });

  function DayActivityList({
    items,
    dayNumber,
  }: {
    items: { row: ActivityRow; idx: number }[];
    dayNumber?: number | null;
  }) {
    return (
      <>
        <div className="space-y-3">
          {items.map(({ row, idx }) => (
            <div key={idx} className="flex gap-2 items-start">
              <Input
                ref={(el) => { nameInputs.current[idx] = el; }}
                data-testid={`input-activity-name-${idx}`}
                value={row.name}
                onChange={(e) => updateActivity(idx, { name: e.target.value })}
                placeholder={t.external.activityNamePlaceholder}
                className="flex-1"
              />
              <Input
                data-testid={`input-activity-amount-${idx}`}
                value={row.plannedAmount}
                onChange={(e) =>
                  updateActivity(idx, {
                    plannedAmount: formatLiveNumber(e.target.value),
                  })
                }
                onBlur={() =>
                  setActivities((prev) =>
                    prev.map((item, j) =>
                      j === idx
                        ? { ...item, plannedAmount: formatThousands(item.plannedAmount) }
                        : item
                    )
                  )
                }
                placeholder={`${t.external.budgetShort} (${currencySymbol})`}
                inputMode="decimal"
                className="w-32"
              />
              {activities.length > 1 && (
                <button
                  onClick={() => removeActivity(idx)}
                  data-testid={`button-remove-activity-${idx}`}
                  className="h-10 w-10 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-2">
          {t.external.activitySuggestions.map((sug) => (
            <button
              key={sug.key}
              type="button"
              onClick={() => applySuggestion(sug.key, sug.label, dayNumber)}
              data-testid={`chip-activity-suggestion-${sug.key}${dayNumber != null ? `-day${dayNumber}` : ""}`}
              className="inline-flex items-center rounded-full border border-border bg-muted/50 px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted hover:border-primary/40 active:scale-95 transition-all"
            >
              {sug.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => addActivity(dayNumber)}
          data-testid={`button-add-activity-row${dayNumber != null ? `-day${dayNumber}` : ""}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <Plus className="h-4 w-4" />
          {t.external.add}
        </button>
      </>
    );
  }

  return (
    <div className="relative overflow-hidden max-w-2xl">
      {showFlag && selectedCode && (
        <div
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center transition-opacity duration-500"
          aria-hidden="true"
        >
          <FlagIcon
            code={selectedCode}
            className="w-[480px] opacity-[0.05] select-none"
          />
          {/* Dark scrim over the flag so form fields/labels stay high-contrast. */}
          <div className="absolute inset-0 bg-background/70" />
        </div>
      )}

      {/* Form content sits above the destination watermark (relative z-10) so
          the faint flag + scrim never cover the fields. */}
      <div className="relative z-10 space-y-6">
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
          <Select
            value={destType === "domestic" ? DOMESTIC_OPTION : destination}
            onValueChange={(v) => {
              if (v === DOMESTIC_OPTION) {
                setDestType("domestic");
                // Clear any previously-chosen country; the province sub-select
                // will set the stored destination to a Lao province.
                setDestination("");
              } else {
                setDestType("international");
                setDestination(v);
              }
            }}
          >
            <SelectTrigger data-testid="select-external-destination">
              <SelectValue placeholder={t.external.destinationPlaceholder}>
                {destType === "domestic" ? (
                  <span className="flex items-center gap-2">
                    <FlagIcon
                      code="LA"
                      className="w-5 h-[14px] rounded-[2px] shrink-0 overflow-hidden"
                    />
                    {t.external.destinationDomestic}
                  </span>
                ) : (
                  destination && (() => {
                    const found = DESTINATION_LIST.find((d) => d.label === destination);
                    if (!found) return destination;
                    return (
                      <span className="flex items-center gap-2">
                        <FlagIcon
                          code={found.code}
                          className="w-5 h-[14px] rounded-[2px] shrink-0 overflow-hidden"
                        />
                        {found.label}
                      </span>
                    );
                  })()
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DOMESTIC_OPTION}>
                <span className="flex items-center gap-2">
                  <FlagIcon
                    code="LA"
                    className="w-5 h-[14px] rounded-[2px] shrink-0 overflow-hidden"
                  />
                  {t.external.destinationDomestic}
                </span>
              </SelectItem>
              {DESTINATION_LIST.map((d) => (
                <SelectItem key={d.code} value={d.label}>
                  <span className="flex items-center gap-2">
                    <FlagIcon
                      code={d.code}
                      className="w-5 h-[14px] rounded-[2px] shrink-0 overflow-hidden"
                    />
                    {d.label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {destType === "domestic" && (
            <Select value={destination} onValueChange={setDestination}>
              <SelectTrigger data-testid="select-external-province">
                <SelectValue placeholder={t.external.selectProvince} />
              </SelectTrigger>
              <SelectContent>
                {LAO_PROVINCES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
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
          {!splitByDay && (
            <button
              onClick={() => addActivity()}
              data-testid="button-add-activity-row"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            >
              <Plus className="h-4 w-4" />
              {t.external.add}
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="space-y-2">
            <Label>{t.external.budgetCurrencyLabel}</Label>
            <Select value={budgetCurrency} onValueChange={selectBudgetCurrency}>
              <SelectTrigger
                data-testid="select-budget-currency"
                className="w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {currencyOptions.map((code) => (
                  <SelectItem key={code} value={code}>
                    {code} ({getCurrencySymbol(code)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isForeign && (
            <div className="space-y-2 flex-1">
              <Label htmlFor="budgetRate">
                {t.external.rateLabel(budgetCurrency)}
              </Label>
              <Input
                id="budgetRate"
                data-testid="input-budget-rate"
                value={budgetRate}
                onChange={(e) => setBudgetRate(formatLiveNumber(e.target.value))}
                onBlur={() => setBudgetRate((v) => formatThousands(v))}
                placeholder={t.external.ratePlaceholder}
                inputMode="decimal"
              />
            </div>
          )}
        </div>
        {isForeign && (
          <p className="text-xs text-muted-foreground">
            {t.external.budgetCurrencyHint}
          </p>
        )}
        {!currencyNudgeDismissed && (
          <div
            data-testid="nudge-currency"
            className="flex items-start gap-2 rounded-lg bg-primary/5 border border-primary/20 px-3 py-2 text-xs text-muted-foreground"
          >
            <span className="flex-1">{t.external.nudgeCurrency}</span>
            <button
              type="button"
              onClick={dismissCurrencyNudge}
              data-testid="button-dismiss-currency-nudge"
              className="shrink-0 font-medium text-primary hover:underline"
            >
              {t.external.nudgeDismiss}
            </button>
          </div>
        )}

        {/* Total cash brought */}
        <div className="space-y-2">
          <Label htmlFor="totalCash">{t.external.totalCashLabel}</Label>
          <div className="flex items-center gap-2">
            <Input
              id="totalCash"
              data-testid="input-total-cash"
              value={totalCash}
              onChange={(e) => setTotalCash(formatLiveNumber(e.target.value))}
              onBlur={() => setTotalCash((v) => formatThousands(v))}
              placeholder={t.external.totalCashPlaceholder}
              inputMode="decimal"
              className="flex-1"
            />
            <span className="text-sm text-muted-foreground w-10 text-center">
              {currencySymbol}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {t.external.totalCashHint}
          </p>
        </div>

        {/* Split by day toggle — only when dates are set */}
        {hasDates && (
          <label
            className="flex items-center gap-2.5 cursor-pointer select-none"
            data-testid="toggle-split-by-day"
          >
            <input
              type="checkbox"
              checked={splitByDay}
              onChange={(e) => handleToggleSplitByDay(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span className="text-sm font-medium">{t.external.splitByDay}</span>
          </label>
        )}

        {/* Activity input sections */}
        {splitByDay && dayCount > 0 ? (
          <div className="space-y-5">
            {Array.from({ length: dayCount }, (_, i) => {
              const dn = i + 1;
              const dateStr = addDays(startDate, i);
              const items = dayActivitiesByDay.get(dn) ?? [];
              return (
                <div key={dn} className="space-y-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border pb-1">
                    {t.external.daySection(dn, fmtDateShort(dateStr))}
                  </p>
                  <DayActivityList items={items} dayNumber={dn} />
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {t.external.activitySuggestionsLabel}
              </p>
              <div className="flex flex-wrap gap-2">
                {t.external.activitySuggestions.map((sug) => (
                  <button
                    key={sug.key}
                    type="button"
                    onClick={() => applySuggestion(sug.key, sug.label)}
                    data-testid={`chip-activity-suggestion-${sug.key}`}
                    className="inline-flex items-center rounded-full border border-border bg-muted/50 px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted hover:border-primary/40 active:scale-95 transition-all"
                  >
                    {sug.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {activities.map((a, i) => (
                <div key={i} className="flex gap-2 items-start">
                  <Input
                    ref={(el) => {
                      nameInputs.current[i] = el;
                    }}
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
                        plannedAmount: formatLiveNumber(e.target.value),
                      })
                    }
                    onBlur={() =>
                      setActivities((prev) =>
                        prev.map((item, j) =>
                          j === i
                            ? { ...item, plannedAmount: formatThousands(item.plannedAmount) }
                            : item
                        )
                      )
                    }
                    placeholder={`${t.external.budgetShort} (${currencySymbol})`}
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
          </>
        )}

        {/* Running budget total */}
        {totalInCurrency > 0 && (
          <div
            data-testid="budget-total-row"
            className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-sm font-medium"
          >
            <span className="text-muted-foreground">{t.external.totalBudgetLabel}</span>
            <span className="flex items-center gap-2 text-foreground">
              {!isForeign ? (
                <span>₭{formatThousands(String(Math.round(totalInCurrency)))}</span>
              ) : (
                <>
                  <span>{formatThousands(String(totalInCurrency))} {budgetCurrency}</span>
                  {Number.isFinite(rateNum) && rateNum > 0 && (
                    <span className="text-muted-foreground">
                      {t.external.approxKip(formatThousands(String(Math.round(totalInKip))))}
                    </span>
                  )}
                </>
              )}
            </span>
          </div>
        )}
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
    </div>
  );
}
