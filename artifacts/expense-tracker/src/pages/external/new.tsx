import { useState, useEffect } from "react";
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
  DEFAULT_RATE_TABLE,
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
  const [budgetCurrency, setBudgetCurrency] = useState("LAK");
  const [budgetRate, setBudgetRate] = useState("");
  // Extra (non-base) currencies the trip will also use, each with its own
  // editable rate. All rows are submitted alongside the base currency's rate so
  // every configured currency is offered when recording expenses.
  const [extraCurrencies, setExtraCurrencies] = useState<
    { currency: string; rate: string }[]
  >([]);
  // Cash brought, entered per configured currency (base + additional). Keyed
  // by currency code; values are display strings with thousands separators.
  const [cashAmounts, setCashAmounts] = useState<Record<string, string>>({});
  // Optional credit card: when enabled, its per-currency spending limit is
  // entered with the same row pattern as cash. Only submitted when enabled.
  const [hasCreditCard, setHasCreditCard] = useState(false);
  const [creditAmounts, setCreditAmounts] = useState<Record<string, string>>({});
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

  const isForeign = budgetCurrency !== "LAK";

  // One cash row per configured currency: the base currency first, then every
  // additional currency row. Amounts typed for currencies that later get
  // removed are kept in state but never submitted (rows derive from this list).
  const cashCurrencies = [
    budgetCurrency,
    ...extraCurrencies.map((c) => c.currency),
  ].filter((code, i, arr) => arr.indexOf(code) === i);

  function setCashFor(code: string, value: string) {
    setCashAmounts((prev) => ({ ...prev, [code]: formatLiveNumber(value) }));
  }

  function setCreditFor(code: string, value: string) {
    setCreditAmounts((prev) => ({ ...prev, [code]: formatLiveNumber(value) }));
  }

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
    if (next === budgetCurrency) return;
    // The base cash field's typed value follows the base-currency switch (the
    // visible input keeps its text), unless the target currency already has
    // its own amount from a previous visit.
    setCashAmounts((prev) => {
      const moving = (prev[budgetCurrency] ?? "").trim();
      if (moving === "" || (prev[next] ?? "").trim() !== "") return prev;
      const copy = { ...prev, [next]: prev[budgetCurrency] };
      delete copy[budgetCurrency];
      return copy;
    });
    setBudgetCurrency(next);
    if (next === "LAK") {
      setBudgetRate("");
    } else {
      const def = getDefaultRate(next);
      setBudgetRate(def > 0 ? formatThousands(String(def)) : "");
    }
    // Never keep a duplicate extra row for the newly-picked base currency.
    setExtraCurrencies((prev) => prev.filter((c) => c.currency !== next));
  }

  // Full pool of currencies offered for extra rows: destination currency and
  // the base set first (via getCurrencyOptions), then every other currency in
  // the built-in rate table. LAK is excluded — it's always available at 1:1.
  const extraCurrencyPool = [
    ...currencyOptions,
    ...Object.keys(DEFAULT_RATE_TABLE),
  ].filter((code, i, arr) => code !== "LAK" && arr.indexOf(code) === i);

  function extraChoicesFor(index: number): string[] {
    const used = new Set([
      budgetCurrency,
      ...extraCurrencies.filter((_, i) => i !== index).map((c) => c.currency),
    ]);
    return extraCurrencyPool.filter(
      (code) => !used.has(code) || code === extraCurrencies[index]?.currency,
    );
  }

  function addExtraCurrency() {
    const used = new Set([
      budgetCurrency,
      ...extraCurrencies.map((c) => c.currency),
    ]);
    const next = extraCurrencyPool.find((code) => !used.has(code));
    if (!next) return;
    const def = getDefaultRate(next);
    setExtraCurrencies((prev) => [
      ...prev,
      { currency: next, rate: def > 0 ? formatThousands(String(def)) : "" },
    ]);
  }

  function changeExtraCurrency(index: number, next: string) {
    const def = getDefaultRate(next);
    setExtraCurrencies((prev) =>
      prev.map((row, i) =>
        i === index
          ? { currency: next, rate: def > 0 ? formatThousands(String(def)) : "" }
          : row,
      ),
    );
  }

  function changeExtraRate(index: number, value: string) {
    setExtraCurrencies((prev) =>
      prev.map((row, i) =>
        i === index ? { ...row, rate: formatLiveNumber(value) } : row,
      ),
    );
  }

  function removeExtraCurrency(index: number) {
    setExtraCurrencies((prev) => prev.filter((_, i) => i !== index));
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

  async function handleSubmit() {
    if (!tripName.trim()) {
      toast({ variant: "destructive", title: t.external.validateName });
      return;
    }
    if (!startDate || !endDate) {
      toast({ variant: "destructive", title: t.external.validateDates });
      return;
    }
    // YYYY-MM-DD strings compare correctly lexicographically.
    if (endDate < startDate) {
      toast({
        variant: "destructive",
        title: t.external.validateEndBeforeStart,
      });
      return;
    }
    // Parse the per-currency cash rows: only currently-configured currencies
    // are submitted, and blank/zero rows are dropped.
    const cashEntries: { currency: string; amount: number }[] = [];
    for (const code of cashCurrencies) {
      const raw = (cashAmounts[code] ?? "").trim();
      if (raw === "") continue;
      const n = Number(raw.replace(/,/g, ""));
      if (Number.isFinite(n) && n > 0) cashEntries.push({ currency: code, amount: n });
    }
    // Credit-card limit rows follow the exact same parsing rules as cash.
    const creditEntries: { currency: string; amount: number }[] = [];
    if (hasCreditCard) {
      for (const code of cashCurrencies) {
        const raw = (creditAmounts[code] ?? "").trim();
        if (raw === "") continue;
        const n = Number(raw.replace(/,/g, ""));
        if (Number.isFinite(n) && n > 0)
          creditEntries.push({ currency: code, amount: n });
      }
    }
    const hasCash = (cashAmounts[budgetCurrency] ?? "").trim() !== "";
    const hasCreditInBase =
      hasCreditCard && (creditAmounts[budgetCurrency] ?? "").trim() !== "";
    const rateNum = isForeign ? Number(budgetRate.replace(/,/g, "")) : 1;
    // A foreign rate is required whenever total cash (or a credit limit) would
    // be converted to kip; otherwise the value is silently dropped.
    if (
      isForeign &&
      (hasCash || hasCreditInBase) &&
      (!Number.isFinite(rateNum) || rateNum <= 0)
    ) {
      toast({ variant: "destructive", title: t.external.rateMustBePositive });
      return;
    }

    const sendRate = isForeign && Number.isFinite(rateNum) && rateNum > 0;

    // Every extra currency row must carry a valid positive rate.
    const extraRates: { currency: string; rate: number }[] = [];
    for (const row of extraCurrencies) {
      const n = Number(row.rate.replace(/,/g, ""));
      if (!Number.isFinite(n) || n <= 0) {
        toast({
          variant: "destructive",
          title: t.external.rateInvalidFor(row.currency),
        });
        return;
      }
      if (row.currency !== budgetCurrency) {
        extraRates.push({ currency: row.currency, rate: n });
      }
    }

    // Base currency's rate first (when foreign), then the extra rows.
    const rateRows = [
      ...(sendRate ? [{ currency: budgetCurrency, rate: rateNum }] : []),
      ...extraRates,
    ];

    // Cash is entered per currency; the server derives the stored kip
    // equivalent from these rows using the submitted rates. When the base
    // currency is foreign without a usable rate its cash row is blocked above,
    // so every submitted entry always has a matching rate (LAK is 1:1).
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
          ...(cashEntries.length > 0 ? { cashAmounts: cashEntries } : {}),
          ...(creditEntries.length > 0
            ? { creditCardAmounts: creditEntries }
            : {}),
          ...(rateRows.length > 0 ? { exchangeRates: rateRows } : {}),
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

  return (
    <div className="relative overflow-hidden max-w-2xl">
      {showFlag && selectedCode && (
        <div
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center transition-opacity duration-500"
          aria-hidden="true"
          data-testid="flag-watermark"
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
        <p className="text-sm text-muted-foreground mt-1">{t.external.newTripSubtitle}</p>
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
        <div>
          <h2 className="font-bold">{t.external.moneyTitle}</h2>
          <p className="text-xs text-muted-foreground">{t.external.moneyHint}</p>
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

        {/* Additional currencies, each with its own editable rate */}
        <div className="space-y-2 border-t border-border pt-4">
          <div>
            <Label>{t.external.additionalCurrenciesLabel}</Label>
            <p className="text-xs text-muted-foreground">
              {t.external.additionalCurrenciesHint}
            </p>
          </div>
          {extraCurrencies.map((row, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Select
                value={row.currency}
                onValueChange={(v) => changeExtraCurrency(idx, v)}
              >
                <SelectTrigger
                  data-testid={`select-extra-currency-${idx}`}
                  className="w-32 shrink-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {extraChoicesFor(idx).map((code) => (
                    <SelectItem key={code} value={code}>
                      {code} ({getCurrencySymbol(code)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground shrink-0">
                1 {row.currency} =
              </span>
              <Input
                data-testid={`input-extra-rate-${idx}`}
                value={row.rate}
                onChange={(e) => changeExtraRate(idx, e.target.value)}
                placeholder={t.external.ratePlaceholder}
                inputMode="decimal"
                className="flex-1"
              />
              <span className="text-xs text-muted-foreground shrink-0">₭</span>
              <button
                type="button"
                onClick={() => removeExtraCurrency(idx)}
                data-testid={`button-remove-extra-currency-${idx}`}
                className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={addExtraCurrency}
            data-testid="button-add-currency"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <Plus className="h-4 w-4" />
            {t.external.addCurrency}
          </button>
        </div>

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
          <Label>{t.external.totalCashLabel}</Label>
          {cashCurrencies.map((code) => (
            <div key={code} className="flex items-center gap-2">
              <Input
                data-testid={
                  code === budgetCurrency
                    ? "input-total-cash"
                    : `input-total-cash-${code}`
                }
                value={cashAmounts[code] ?? ""}
                onChange={(e) => setCashFor(code, e.target.value)}
                onBlur={() =>
                  setCashAmounts((prev) => ({
                    ...prev,
                    [code]: formatThousands(prev[code] ?? ""),
                  }))
                }
                placeholder={t.external.totalCashPlaceholder}
                inputMode="decimal"
                className="flex-1"
              />
              <span className="text-sm text-muted-foreground w-16 text-center">
                {getCurrencySymbol(code)} {code}
              </span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {t.external.totalCashHint}
          </p>
        </div>

        {/* Optional credit card with a per-currency spending limit */}
        <div className="space-y-2 border-t border-border pt-4">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="checkbox-credit-card"
              checked={hasCreditCard}
              onChange={(e) => setHasCreditCard(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span className="text-sm font-medium">
              {t.external.creditCardToggle}
            </span>
          </label>
          {hasCreditCard && (
            <div className="space-y-2">
              <Label>{t.external.creditLimitLabel}</Label>
              {cashCurrencies.map((code) => (
                <div key={code} className="flex items-center gap-2">
                  <Input
                    data-testid={
                      code === budgetCurrency
                        ? "input-credit-limit"
                        : `input-credit-limit-${code}`
                    }
                    value={creditAmounts[code] ?? ""}
                    onChange={(e) => setCreditFor(code, e.target.value)}
                    onBlur={() =>
                      setCreditAmounts((prev) => ({
                        ...prev,
                        [code]: formatThousands(prev[code] ?? ""),
                      }))
                    }
                    placeholder={t.external.totalCashPlaceholder}
                    inputMode="decimal"
                    className="flex-1"
                  />
                  <span className="text-sm text-muted-foreground w-16 text-center">
                    {getCurrencySymbol(code)} {code}
                  </span>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                {t.external.creditLimitHint}
              </p>
            </div>
          )}
        </div>
      </div>

      <div
        data-testid="planning-hint"
        className="rounded-xl border border-dashed border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
      >
        {t.external.planLaterHint}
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
