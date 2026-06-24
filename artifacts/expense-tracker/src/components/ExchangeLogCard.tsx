import React, { useState, useRef, useEffect, useCallback } from "react";
import { format } from "date-fns";
import { formatAmount, getCurrencySymbol, formatNumberInput, parseNumberInput } from "@/lib/format";
import {
  ArrowRight, ArrowLeftRight, Plus, Trash2, Receipt, Loader2, RefreshCcw, ImageIcon, Pencil, X,
} from "lucide-react";
import { useLastRefreshed } from "@/hooks/use-refetch-indicator";
import { RefreshIndicator } from "@/components/RefreshIndicator";
import {
  useListExchangeLogs,
  getListExchangeLogsQueryKey,
  useCreateExchangeLog,
  useDeleteExchangeLog,
  useUpdateExchangeLog,
  useRequestUploadUrl,
  useGetSettlementPreview,
  getGetSettlementPreviewQueryKey,
  useGetTripSummary,
  getGetTripSummaryQueryKey,
  useGetTrip,
} from "@workspace/api-client-react";
import type { ExchangeLog, ExchangeLogSummaryItem } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { storageUrl } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import EditExpenseModal from "@/components/EditExpenseModal";

function parseReceiptUrls(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((v) => typeof v === "string");
  } catch {
    // legacy single-string
  }
  return [raw];
}

function serializeReceiptUrls(urls: string[]): string | null {
  if (urls.length === 0) return null;
  if (urls.length === 1) return urls[0];
  return JSON.stringify(urls);
}

const CURRENCIES = ["LAK", "USD", "THB", "VND", "CNY", "EUR", "SGD", "JPY", "KRW", "MYR", "GBP"];

const LAO_MONTHS = [
  "ມັງກອນ", "ກຸມພາ", "ມີນາ", "ເມສາ",
  "ພຶດສະພາ", "ມິຖຸນາ", "ກໍລະກົດ", "ສິງຫາ",
  "ກັນຍາ", "ຕຸລາ", "ພະຈິກ", "ທັນວາ",
];

const fmtAmt = formatAmount;

// Approximate per-unit value ranking so the rate is always shown as
// "1 [stronger currency] = X [weaker currency]" (avoids "1 VND = 0 USD").
const CURRENCY_STRENGTH: Record<string, number> = {
  GBP: 110, EUR: 100, USD: 90, SGD: 80, MYR: 60, CNY: 55, THB: 50, JPY: 40, KRW: 30, LAK: 20, VND: 10,
};

function curStrength(c: string): number {
  return CURRENCY_STRENGTH[c] ?? 50;
}

interface OrientedRate {
  flipped: boolean;
  unitCur: string;
  perCur: string;
  value: number;
}

// canonRate = units of toCur per 1 fromCur. Returns the display orientation
// where the stronger currency is the "1" unit.
function orientRate(fromCur: string, toCur: string, canonRate: number): OrientedRate {
  const flipped = curStrength(toCur) > curStrength(fromCur);
  return {
    flipped,
    unitCur: flipped ? toCur : fromCur,
    perCur: flipped ? fromCur : toCur,
    value: flipped ? (canonRate > 0 ? 1 / canonRate : 0) : canonRate,
  };
}

function DateSelectFields({
  value, onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const years = Array.from({ length: 8 }, (_, i) => currentYear - 1 + i);

  const [day, setDay] = useState(() => value ? String(parseInt(value.split("-")[2])) : String(now.getDate()));
  const [month, setMonth] = useState(() => value ? String(parseInt(value.split("-")[1])) : String(now.getMonth() + 1));
  const [year, setYear] = useState(() => value ? value.split("-")[0] : String(currentYear));

  useEffect(() => {
    const d = day.padStart(2, "0");
    const m = month.padStart(2, "0");
    onChange(`${year}-${m}-${d}`);
  }, [day, month, year]);

  return (
    <div className="flex gap-2">
      <select
        value={day}
        onChange={(e) => setDay(e.target.value)}
        className="flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
          <option key={d} value={String(d)}>{d}</option>
        ))}
      </select>
      <select
        value={month}
        onChange={(e) => setMonth(e.target.value)}
        className="flex-[2] rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {LAO_MONTHS.map((name, i) => (
          <option key={i + 1} value={String(i + 1)}>{name}</option>
        ))}
      </select>
      <select
        value={year}
        onChange={(e) => setYear(e.target.value)}
        className="flex-1 rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      >
        {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
      </select>
    </div>
  );
}

function ReceiptThumbSingle({ url, label }: { url: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        title={label}
      >
        <Receipt className="w-3 h-3" />
        <span>{label}</span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <img
            src={storageUrl(url)}
            alt="ໃບບິນການແລກເງິນ"
            className="max-w-full max-h-full rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}

function ReceiptThumb({ url }: { url: string }) {
  const urls = parseReceiptUrls(url);
  if (urls.length === 0) return null;
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {urls.map((u, i) => (
        <ReceiptThumbSingle key={i} url={u} label={urls.length > 1 ? `ໃບບິນ ${i + 1}` : "ໃບບິນ"} />
      ))}
    </div>
  );
}

function FormReceiptThumbnail({ url, onRemove }: { url: string; onRemove: () => void }) {
  const [imgError, setImgError] = useState(false);
  return (
    <div className="relative group aspect-square rounded-lg overflow-hidden border border-border/50 bg-muted/20">
      {imgError ? (
        <div className="w-full h-full flex items-center justify-center">
          <Receipt className="w-6 h-6 text-muted-foreground/60" />
        </div>
      ) : (
        <img
          src={storageUrl(url)}
          alt="ໃບບິນ"
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
        />
      )}
      <button
        type="button"
        onClick={onRemove}
        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive"
        aria-label="ລຶບ"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
}

type ExchangeDirection = "OUT" | "IN";

export interface ExchangeFormFields {
  direction: ExchangeDirection;
  exchangeDate: string;
  fromCurrency: string;
  fromAmount: string;
  toCurrency: string;
  toAmount: string;
  notes: string;
  receiptUrls: string[];
}

const API_BASE = `${import.meta.env.BASE_URL}api/`.replace(/\/{2,}/g, "/");

interface LiveRateResult {
  rate: number | null;
  fetchedAt: number | null;
}

async function fetchLiveRateFromApi(from: string, to: string): Promise<LiveRateResult> {
  try {
    const resp = await fetch(`${API_BASE}live-rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    if (!resp.ok) return { rate: null, fetchedAt: null };
    return await resp.json() as LiveRateResult;
  } catch {
    return { rate: null, fetchedAt: null };
  }
}

interface ExchangeFormBodyProps {
  fields: ExchangeFormFields;
  onChange: (f: ExchangeFormFields) => void;
  uploading: boolean;
  onUploadClick: () => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export function ExchangeFormBody({
  fields, onChange, uploading, onUploadClick, fileRef, onFileChange,
}: ExchangeFormBodyProps) {
  const { direction, exchangeDate, fromCurrency, fromAmount, toCurrency, notes, receiptUrls } = fields;

  const handleDirectionChange = (newDir: ExchangeDirection) => {
    if (newDir === direction) return;
    if (newDir === "OUT") {
      const newTo = fields.toCurrency === "USD" ? "VND" : fields.toCurrency;
      onChange({ ...fields, direction: "OUT", fromCurrency: "USD", toCurrency: newTo, fromAmount: "", toAmount: "" });
    } else {
      const newFrom = fields.fromCurrency === "USD" ? "VND" : fields.fromCurrency;
      onChange({ ...fields, direction: "IN", fromCurrency: newFrom, toCurrency: "USD", fromAmount: "", toAmount: "" });
    }
  };

  const [liveRate, setLiveRate] = useState<number | null>(null);
  const [rateFetching, setRateFetching] = useState(false);
  const [rateStr, setRateStr] = useState("");
  const [rateLastUpdated, setRateLastUpdated] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState<number>(0);
  const rateAutoRef = useRef(true);
  const didInitRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;

  // Always express the rate as "1 [stronger currency] = X [weaker currency]".
  const flipped = curStrength(toCurrency) > curStrength(fromCurrency);
  const unitCur = flipped ? toCurrency : fromCurrency;
  const perCur = flipped ? fromCurrency : toCurrency;
  const toDisplayRate = (canon: number) => (flipped ? (canon > 0 ? 1 / canon : 0) : canon);
  const toCanonRate = (display: number) => (flipped ? (display > 0 ? 1 / display : 0) : display);
  const fmtRateStr = (v: number): string => {
    if (v <= 0) return "";
    const dec = v >= 100 ? 0 : v >= 1 ? 4 : 6;
    return Number(v.toFixed(dec)).toString();
  };

  const loadLiveRate = useCallback(async (from: string, to: string, isRetry = false) => {
    if (from === to) return;
    const seq = ++fetchSeqRef.current;
    setRateFetching(true);
    const result = await fetchLiveRateFromApi(from, to);
    if (seq !== fetchSeqRef.current) return;
    if (result.rate === null && !isRetry) {
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        loadLiveRate(from, to, true);
      }, 3000);
      return;
    }
    setLiveRate(result.rate);
    setRateFetching(false);
    if (result.rate !== null) {
      setRateLastUpdated(new Date());
      setSecondsAgo(0);
    }
  }, []);

  // Initialise on mount (seed rate from existing amounts when editing) and
  // reset/refetch whenever the currency pair changes.
  useEffect(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (!didInitRef.current) {
      didInitRef.current = true;
      const f = parseFloat(fieldsRef.current.fromAmount) || 0;
      const t = parseFloat(fieldsRef.current.toAmount) || 0;
      if (f > 0 && t > 0) {
        const fl = curStrength(toCurrency) > curStrength(fromCurrency);
        const canon = t / f;
        setRateStr(fmtRateStr(fl ? 1 / canon : canon));
        rateAutoRef.current = false;
      }
      loadLiveRate(fromCurrency, toCurrency);
      return;
    }
    rateAutoRef.current = true;
    setRateStr("");
    setLiveRate(null);
    setRateFetching(false);
    setRateLastUpdated(null);
    setSecondsAgo(0);
    loadLiveRate(fromCurrency, toCurrency);
  }, [fromCurrency, toCurrency, loadLiveRate]);

  // Periodic refresh: re-fetch the live rate every 60 s while the form is open.
  // The effect's own cleanup clears the interval on unmount and whenever the
  // currency pair changes (same lifecycle discipline as the retry timer).
  useEffect(() => {
    if (fromCurrency === toCurrency) return;
    const id = setInterval(() => {
      loadLiveRate(fromCurrency, toCurrency);
    }, 60_000);
    return () => clearInterval(id);
  }, [fromCurrency, toCurrency, loadLiveRate]);

  // Tick the "Updated Xs ago" counter every second while a rate is loaded.
  useEffect(() => {
    if (rateLastUpdated === null) return;
    const id = setInterval(() => {
      setSecondsAgo(Math.round((Date.now() - rateLastUpdated.getTime()) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [rateLastUpdated]);

  // Cancel any pending retry and invalidate in-flight fetches on unmount.
  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        clearTimeout(retryTimerRef.current);
      }
      ++fetchSeqRef.current;
    };
  }, []);

  // Auto-fill the rate from the live market rate until the user edits it.
  useEffect(() => {
    if (liveRate === null || liveRate <= 0) return;
    if (!rateAutoRef.current) return;
    const newRateStr = fmtRateStr(toDisplayRate(liveRate));
    setRateStr(newRateStr);
    const canon = toCanonRate(parseFloat(newRateStr) || 0);
    const f = parseFloat(fieldsRef.current.fromAmount) || 0;
    if (f > 0 && canon > 0) {
      const decimals = ["LAK", "VND", "KRW", "JPY"].includes(toCurrency) ? 0 : 2;
      const newTo = Number((f * canon).toFixed(decimals)).toString();
      if (newTo !== fieldsRef.current.toAmount) {
        onChange({ ...fieldsRef.current, toAmount: newTo });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRate]);

  const fromNum = parseFloat(fromAmount) || 0;
  const displayRateNum = parseFloat(rateStr) || 0;
  const canonRate = toCanonRate(displayRateNum);
  const receivedNum = fromNum > 0 && canonRate > 0 ? fromNum * canonRate : 0;
  const marketDisplayRate = liveRate !== null && liveRate > 0 ? toDisplayRate(liveRate) : null;

  // Compute the received amount (toAmount) from amount × rate. Kept authoritative
  // and updated synchronously in the input handlers so saving never reads a stale value.
  const computeToAmount = (fromStr: string, canon: number): string => {
    const f = parseFloat(fromStr) || 0;
    if (f <= 0 || canon <= 0) return "";
    const decimals = ["LAK", "VND", "KRW", "JPY"].includes(toCurrency) ? 0 : 2;
    return Number((f * canon).toFixed(decimals)).toString();
  };

  const handleFromAmountChange = (v: string) => {
    onChange({ ...fieldsRef.current, fromAmount: v, toAmount: computeToAmount(v, canonRate) });
  };

  const handleRateChange = (v: string) => {
    rateAutoRef.current = false;
    setRateStr(v);
    const canon = toCanonRate(parseFloat(v) || 0);
    onChange({ ...fieldsRef.current, toAmount: computeToAmount(fieldsRef.current.fromAmount, canon) });
  };

  const handleResetRate = () => {
    rateAutoRef.current = true;
    if (marketDisplayRate !== null) {
      const newRateStr = fmtRateStr(marketDisplayRate);
      setRateStr(newRateStr);
      const canon = toCanonRate(parseFloat(newRateStr) || 0);
      onChange({ ...fieldsRef.current, toAmount: computeToAmount(fieldsRef.current.fromAmount, canon) });
    }
    loadLiveRate(fromCurrency, toCurrency);
  };

  const set = (key: keyof ExchangeFormFields) => (val: string | null) =>
    onChange({ ...fields, [key]: val });

  return (
    <div className="space-y-4 py-1">
      {/* Direction toggle */}
      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">ປະເພດ</label>
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/20 p-1">
          <button
            type="button"
            data-testid="btn-direction-out"
            onClick={() => handleDirectionChange("OUT")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              direction === "OUT"
                ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ArrowRight className="w-3.5 h-3.5" />
            ແລກເງິນຕາ
          </button>
          <button
            type="button"
            data-testid="btn-direction-in"
            onClick={() => handleDirectionChange("IN")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
              direction === "IN"
                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            ແລກກັບຄືນ
          </button>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">ວັນທີ່ແລກ</label>
        <DateSelectFields value={exchangeDate} onChange={set("exchangeDate") as (v: string) => void} />
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-end">
        <div>
          <label className="block text-xs font-semibold text-muted-foreground mb-1.5">ສະກຸນທີ່ຈ່າຍ</label>
          <select
            value={fromCurrency}
            onChange={(e) => onChange({ ...fields, fromCurrency: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          >
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="flex items-center justify-center pb-2">
          <ArrowRight className="w-4 h-4 text-muted-foreground" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted-foreground mb-1.5">ສະກຸນທີ່ໄດ້ຮັບ</label>
          <select
            value={toCurrency}
            onChange={(e) => onChange({ ...fields, toCurrency: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          >
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
          ຈໍານວນທີ່ຈ່າຍ ({fromCurrency})
        </label>
        <input
          type="text"
          inputMode="decimal"
          data-testid="input-exchange-from-amount"
          value={formatNumberInput(fromAmount)}
          onChange={(e) => {
            const raw = parseNumberInput(e.target.value);
            if (/^\d*\.?\d*$/.test(raw)) handleFromAmountChange(raw);
          }}
          placeholder="0"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-num tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
        />
      </div>

      {/* Editable exchange rate (shop rate) */}
      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
          ອັດຕາແລກປ່ຽນ (ຕາມຮ້ານ)
        </label>
        <div className="flex items-center gap-2">
          <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm">
            <span className="font-num tabular-nums">1</span>
            <span className="text-xs font-bold text-muted-foreground">{unitCur}</span>
          </div>
          <span className="shrink-0 text-muted-foreground">=</span>
          <input
            type="text"
            inputMode="decimal"
            data-testid="input-exchange-rate"
            value={formatNumberInput(rateStr)}
            onChange={(e) => {
              const raw = parseNumberInput(e.target.value);
              if (/^\d*\.?\d*$/.test(raw)) handleRateChange(raw);
            }}
            placeholder="0"
            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm font-num tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <span className="shrink-0 text-xs font-bold text-muted-foreground">{perCur}</span>
        </div>
        <div className="flex items-center gap-1.5 mt-1.5 min-h-[18px]">
          {rateFetching && (
            <>
              <Loader2 className="w-3 h-3 animate-spin text-muted-foreground/60" />
              <span className="text-[11px] text-muted-foreground/60">ກຳລັງດຶງອັດຕາຕະຫຼາດ...</span>
            </>
          )}
          {!rateFetching && marketDisplayRate !== null && (
            <>
              <span data-testid="exchange-rate-hint" className="text-[11px] text-muted-foreground/60">
                ອັດຕາຕະຫຼາດ: {fmtAmt(marketDisplayRate, perCur)}
              </span>
              {rateLastUpdated !== null && (
                <span
                  data-testid="exchange-rate-updated-at"
                  className="text-[11px] text-muted-foreground/40"
                  title={rateLastUpdated.toLocaleTimeString()}
                >
                  · {secondsAgo < 5 ? "ຫາກໆນີ້" : `${secondsAgo}s ກ່ອນ`}
                </span>
              )}
              <button
                type="button"
                onClick={handleResetRate}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 transition-colors hover:text-amber-300"
                title="ດຶງອັດຕາຕະຫຼາດໃໝ່"
              >
                <RefreshCcw className="w-3 h-3" />
                ດຶງໃໝ່
              </button>
            </>
          )}
          {!rateFetching && marketDisplayRate === null && fromCurrency !== toCurrency && (
            <span data-testid="exchange-rate-fallback" className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/40">
              ບໍ່ສາມາດດຶງອັດຕາຕະຫຼາດໄດ້ — ກະລຸນາໃສ່ອັດຕາດ້ວຍຕົນເອງຈາກໃບບິນແລກເງິນ
              <button
                type="button"
                data-testid="exchange-rate-retry"
                onClick={handleResetRate}
                className="inline-flex items-center gap-1 font-semibold text-amber-400 transition-colors hover:text-amber-300"
                title="ດຶງອັດຕາຕະຫຼາດໃໝ່"
              >
                <RefreshCcw className="w-3 h-3" />
                ດຶງໃໝ່
              </button>
            </span>
          )}
        </div>
      </div>

      {/* Received (auto-calculated from amount × rate) */}
      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
          ໄດ້ຮັບ ({toCurrency})
        </label>
        <div data-testid="exchange-received-amount" className="flex w-full items-center justify-between rounded-lg border border-primary/20 bg-primary/8 px-3 py-2.5 text-base font-num font-bold tabular-nums text-primary">
          <span>{receivedNum > 0 ? fmtAmt(receivedNum, toCurrency) : "0"}</span>
          <span className="text-xs font-normal text-primary/70">{getCurrencySymbol(toCurrency)}</span>
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">ໝາຍເຫດ (ທາງເລືອກ)</label>
        <input
          type="text"
          value={notes}
          onChange={(e) => onChange({ ...fields, notes: e.target.value })}
          placeholder="ເຊັ່ນ: ແລກທີ່ທະນາຄານ BCEL"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
          ໃບບິນ / ສະລິບ
          {receiptUrls.length > 0 && (
            <span className="ml-2 text-[10px] font-normal bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">
              {receiptUrls.length} ຮູບ
            </span>
          )}
        </label>
        <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={onFileChange} />
        {receiptUrls.length > 0 && (
          <div className="grid grid-cols-4 gap-2 mb-2">
            {receiptUrls.map((url, idx) => (
              <FormReceiptThumbnail
                key={idx}
                url={url}
                onRemove={() => onChange({ ...fields, receiptUrls: receiptUrls.filter((_, i) => i !== idx) })}
              />
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={onUploadClick}
          disabled={uploading}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-border/60 bg-muted/20 py-2.5 text-sm text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors disabled:opacity-50"
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
          {uploading ? "ກຳລັງອັບໂຫຼດ..." : receiptUrls.length > 0 ? "ເພີ່ມຮູບ" : "ແຕ່ງຮູບໃບສະລິບ"}
        </button>
      </div>
    </div>
  );
}

function useUploadReceipt() {
  const requestUpload = useRequestUploadUrl();
  const { toast } = useToast();
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    onSuccess: (objectPaths: string[]) => void,
  ) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setUploading(true);
    try {
      const paths = await Promise.all(
        files.map(async (file) => {
          const { uploadURL, objectPath } = await requestUpload.mutateAsync({
            data: { name: file.name, size: file.size, contentType: file.type },
          });
          await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
          return objectPath;
        }),
      );
      onSuccess(paths);
      toast({ title: files.length > 1 ? `ອັບໂຫຼດ ${files.length} ຮູບສຳເລັດ` : "ອັບໂຫຼດສຳເລັດ" });
    } catch {
      toast({ variant: "destructive", title: "ອັບໂຫຼດລົ້ມເຫລວ" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return { uploading, fileRef, handleFileChange };
}

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

interface AddExchangeFormProps {
  tripId: number;
  onSave: () => void;
  onCancel: () => void;
}

function AddExchangeForm({ tripId, onSave, onCancel }: AddExchangeFormProps) {
  const { toast } = useToast();
  const [fields, setFields] = useState<ExchangeFormFields>({
    direction: "OUT",
    exchangeDate: todayStr(),
    fromCurrency: "USD",
    fromAmount: "",
    toCurrency: "VND",
    toAmount: "",
    notes: "",
    receiptUrls: [],
  });

  const createMutation = useCreateExchangeLog();
  const { uploading, fileRef, handleFileChange } = useUploadReceipt();

  const handleSave = async () => {
    const fromNum = parseFloat(fields.fromAmount) || 0;
    const toNum = parseFloat(fields.toAmount) || 0;
    if (!fields.fromAmount || !fields.toAmount || fromNum <= 0 || toNum <= 0) {
      toast({ variant: "destructive", title: "ກະລຸນາໃສ່ຈໍານວນ" });
      return;
    }
    if (fields.fromCurrency === fields.toCurrency) {
      toast({ variant: "destructive", title: "ສະກຸນຕ້ອງຕ່າງກັນ" });
      return;
    }
    const exchangeRate = toNum / fromNum;
    try {
      await createMutation.mutateAsync({
        tripId,
        data: {
          direction: fields.direction,
          exchangeDate: fields.exchangeDate,
          fromCurrency: fields.fromCurrency,
          fromAmount: fromNum,
          toCurrency: fields.toCurrency,
          toAmount: toNum,
          exchangeRate,
          receiptUrl: serializeReceiptUrls(fields.receiptUrls),
          notes: fields.notes.trim() || null,
        },
      });
      onSave();
    } catch (err) {
      const msg =
        (err as { data?: { error?: string } })?.data?.error ||
        (err instanceof Error ? err.message : undefined);
      toast({
        variant: "destructive",
        title: "ບັນທຶກລົ້ມເຫລວ",
        description: msg || undefined,
      });
    }
  };

  return (
    <>
      <ExchangeFormBody
        fields={fields}
        onChange={setFields}
        uploading={uploading}
        onUploadClick={() => fileRef.current?.click()}
        fileRef={fileRef}
        onFileChange={(e) =>
          handleFileChange(e, (paths) => setFields((f) => ({ ...f, receiptUrls: [...f.receiptUrls, ...paths] })))
        }
      />
      <DialogFooter className="gap-2 pt-2">
        <Button variant="ghost" onClick={onCancel} disabled={createMutation.isPending}>
          ຍົກເລີກ
        </Button>
        <Button data-testid="exchange-log-submit" onClick={handleSave} disabled={createMutation.isPending || uploading}>
          {createMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
          ບັນທຶກ
        </Button>
      </DialogFooter>
    </>
  );
}

interface EditExchangeFormProps {
  tripId: number;
  log: ExchangeLog;
  onSave: () => void;
  onCancel: () => void;
}

function EditExchangeForm({ tripId, log, onSave, onCancel }: EditExchangeFormProps) {
  const { toast } = useToast();
  const [fields, setFields] = useState<ExchangeFormFields>({
    direction: (log.direction ?? "OUT") as ExchangeDirection,
    exchangeDate: log.exchangeDate,
    fromCurrency: log.fromCurrency,
    fromAmount: String(log.fromAmount),
    toCurrency: log.toCurrency,
    toAmount: String(log.toAmount),
    notes: log.notes ?? "",
    receiptUrls: parseReceiptUrls(log.receiptUrl ?? null),
  });

  const updateMutation = useUpdateExchangeLog();
  const { uploading, fileRef, handleFileChange } = useUploadReceipt();

  const handleSave = async () => {
    const fromNum = parseFloat(fields.fromAmount) || 0;
    const toNum = parseFloat(fields.toAmount) || 0;
    if (!fields.fromAmount || !fields.toAmount || fromNum <= 0 || toNum <= 0) {
      toast({ variant: "destructive", title: "ກະລຸນາໃສ່ຈໍານວນ" });
      return;
    }
    if (fields.fromCurrency === fields.toCurrency) {
      toast({ variant: "destructive", title: "ສະກຸນຕ້ອງຕ່າງກັນ" });
      return;
    }
    const exchangeRate = toNum / fromNum;
    try {
      await updateMutation.mutateAsync({
        tripId,
        logId: log.id,
        data: {
          direction: fields.direction,
          exchangeDate: fields.exchangeDate,
          fromCurrency: fields.fromCurrency,
          fromAmount: fromNum,
          toCurrency: fields.toCurrency,
          toAmount: toNum,
          exchangeRate,
          receiptUrl: serializeReceiptUrls(fields.receiptUrls),
          notes: fields.notes.trim() || null,
        },
      });
      onSave();
    } catch (err) {
      const msg =
        (err as { data?: { error?: string } })?.data?.error ||
        (err instanceof Error ? err.message : undefined);
      toast({
        variant: "destructive",
        title: "ແກ້ໄຂລົ້ມເຫລວ",
        description: msg || undefined,
      });
    }
  };

  return (
    <>
      <ExchangeFormBody
        fields={fields}
        onChange={setFields}
        uploading={uploading}
        onUploadClick={() => fileRef.current?.click()}
        fileRef={fileRef}
        onFileChange={(e) =>
          handleFileChange(e, (paths) => setFields((f) => ({ ...f, receiptUrls: [...f.receiptUrls, ...paths] })))
        }
      />
      <DialogFooter className="gap-2 pt-2">
        <Button variant="ghost" onClick={onCancel} disabled={updateMutation.isPending}>
          ຍົກເລີກ
        </Button>
        <Button data-testid="exchange-log-submit" onClick={handleSave} disabled={updateMutation.isPending || uploading}>
          {updateMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
          ບັນທຶກການແກ້ໄຂ
        </Button>
      </DialogFooter>
    </>
  );
}

interface ExchangeLogEntryProps {
  log: ExchangeLog;
  tripId: number;
  isLocked: boolean;
  canBypassLock?: boolean;
  onDeleted: () => void;
  onEdited: () => void;
}

function ExchangeLogEntry({ log, tripId, isLocked, canBypassLock = false, onDeleted, onEdited }: ExchangeLogEntryProps) {
  const { toast } = useToast();
  const deleteMutation = useDeleteExchangeLog();
  const [confirming, setConfirming] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const handleDelete = async () => {
    if (!confirming) { setConfirming(true); return; }
    try {
      await deleteMutation.mutateAsync({ tripId, logId: log.id });
      onDeleted();
    } catch {
      toast({ variant: "destructive", title: "ລຶບລົ້ມເຫລວ" });
    }
    setConfirming(false);
  };

  const fromSym = getCurrencySymbol(log.fromCurrency);
  const toSym = getCurrencySymbol(log.toCurrency);

  const isOut = (log.direction ?? "OUT") === "OUT";

  return (
    <>
      <div data-testid={`exchange-log-row-${log.id}`} className="flex items-center gap-3 py-2.5 px-3 hover:bg-muted/10 rounded-lg group">
        <div className="w-16 shrink-0 flex flex-col gap-0.5">
          <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {format(new Date(log.exchangeDate.includes("T") ? log.exchangeDate : log.exchangeDate + "T00:00:00"), "dd/MM")}
          </span>
          <span className={`text-[9px] font-bold px-1 py-0.5 rounded w-fit ${
            isOut
              ? "bg-amber-500/15 text-amber-400"
              : "bg-emerald-500/15 text-emerald-400"
          }`}>
            {isOut ? "OUT" : "IN"}
          </span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`font-num font-bold tabular-nums text-sm ${isOut ? "text-amber-400" : "text-red-400"}`}>
              {fromSym}{fmtAmt(log.fromAmount, log.fromCurrency)}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground/60">{log.fromCurrency}</span>
            <ArrowRight className="w-3 h-3 text-muted-foreground/60 shrink-0" />
            <span className={`font-num font-bold tabular-nums text-sm ${isOut ? "text-emerald-400" : "text-emerald-400"}`}>
              {toSym}{fmtAmt(log.toAmount, log.toCurrency)}
            </span>
            <span className="text-[10px] font-bold text-muted-foreground/60">{log.toCurrency}</span>
          </div>
          <div className="flex items-center gap-3 mt-0.5">
            <span className="text-[10px] text-muted-foreground/60 font-mono">
              {(() => {
                const o = orientRate(log.fromCurrency, log.toCurrency, log.exchangeRate);
                return `ອັດຕາ 1 ${o.unitCur} = ${fmtAmt(o.value, o.perCur)} ${o.perCur}`;
              })()}
            </span>
            {log.notes && (
              <span className="text-[10px] text-muted-foreground/50 truncate max-w-[120px]">· {log.notes}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {log.receiptUrl && <ReceiptThumb url={log.receiptUrl} />}
          {(!isLocked || canBypassLock) && (
            <>
              {confirming ? (
                <button
                  type="button"
                  data-testid={`exchange-log-cancel-delete-${log.id}`}
                  onClick={() => setConfirming(false)}
                  className="p-1.5 rounded-lg text-muted-foreground/40 hover:text-foreground hover:bg-muted/20 transition-colors"
                  title="ຍົກເລີກ"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  data-testid={`exchange-log-edit-btn-${log.id}`}
                  onClick={() => setEditOpen(true)}
                  className="p-1.5 rounded-lg text-muted-foreground/40 hover:text-primary hover:bg-primary/10 transition-colors sm:opacity-0 sm:group-hover:opacity-100"
                  title="ແກ້ໄຂ"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                data-testid={`exchange-log-delete-btn-${log.id}`}
                onClick={handleDelete}
                disabled={deleteMutation.isPending}
                className={`p-1.5 rounded-lg transition-colors ${
                  confirming
                    ? "bg-destructive/20 text-destructive"
                    : "text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 sm:opacity-0 sm:group-hover:opacity-100"
                }`}
                title={confirming ? "ຄລິກອີກຄັ້ງເພື່ອຢືນຢັນ" : "ລຶບ"}
              >
                {deleteMutation.isPending
                  ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  : <Trash2 className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
        </div>
      </div>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent data-testid="exchange-log-edit-dialog" className="max-w-sm">
          <DialogHeader>
            <DialogTitle>ແກ້ໄຂການແລກປ່ຽນເງິນ</DialogTitle>
          </DialogHeader>
          <EditExchangeForm
            tripId={tripId}
            log={log}
            onSave={() => {
              setEditOpen(false);
              onEdited();
            }}
            onCancel={() => setEditOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: "ເງິນສົດ",
  BANK_TRANSFER: "ໂອນທະນາຄານ",
  SALARY_DEDUCTION: "ຫັກຈາກເງິນເດືອນ",
};

interface SettlementView {
  advanceUsd: number;
  exchangedUsd: number;
  remainingUsd: number;
  advanceFcy: number;
  spentFcy: number;
  remainingFcy: number;
  fcyCode: string;
  weightedRate: number;
  isStored: boolean;
  returnedUsd: number | null;
  netExpenseUsd: number | null;
  closingRate: number | null;
  settlementAmount: number | null;
  settlementDirection: string | null;
  paymentMethod: string | null;
  bankReference: string | null;
  paymentNote: string | null;
}

function BalanceSummaryCard({ tripId, tripStatus, hasExchangeLogs }: { tripId: number; tripStatus?: string; hasExchangeLogs: boolean }) {
  // For a cleared trip, show the figures that were locked in at clearing time
  // (the stored settlement record). For any other status, use the live preview.
  const isCleared = tripStatus === "CLEARED";

  // `enabled: !isCleared` stops the query (and its 30-second poll) for CLEARED
  // trips. React Query ignores `refetchInterval` whenever `enabled` is false, so
  // no background requests fire while the trip stays cleared. If the status ever
  // reverts to a non-CLEARED value mid-session the query re-enables and the
  // interval resumes automatically — no page reload required.
  const {
    data: previewData,
    isFetching: isPreviewFetching,
    dataUpdatedAt: previewUpdatedAt,
  } = useGetSettlementPreview(tripId, {
    query: { queryKey: getGetSettlementPreviewQueryKey(tripId), enabled: !isCleared, refetchInterval: 30_000 },
  });
  // Fetch summary for the stored settlement record (cleared trips).
  const {
    data: summaryData,
  } = useGetTripSummary(tripId, {
    query: { queryKey: getGetTripSummaryQueryKey(tripId), refetchInterval: 30_000 },
  });

  const queryClient = useQueryClient();
  const { data: tripData } = useGetTrip(tripId);
  const [expandedDays, setExpandedDays] = useState<Set<number>>(new Set());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [editingExpense, setEditingExpense] = useState<Record<string, any> | null>(null);

  const settlementRefresh = useLastRefreshed(isPreviewFetching, previewUpdatedAt ?? 0);

  const stored = isCleared ? summaryData?.settlement ?? null : null;
  const preview = previewData?.settlement ?? null;

  let view: SettlementView | null = null;
  if (stored) {
    view = {
      advanceUsd: stored.advanceUsd ?? 0,
      exchangedUsd: stored.exchangedUsd ?? 0,
      remainingUsd: stored.remainingUsd ?? 0,
      advanceFcy: stored.advanceFcy ?? 0,
      spentFcy: stored.spentFcy ?? 0,
      remainingFcy: stored.remainingFcy ?? 0,
      fcyCode: stored.fcyCode ?? "FCY",
      weightedRate:
        (stored.exchangedUsd ?? 0) > 0
          ? (stored.advanceFcy ?? 0) / (stored.exchangedUsd ?? 0)
          : 1,
      isStored: true,
      returnedUsd: stored.returnedUsd ?? 0,
      netExpenseUsd: stored.netExpenseUsd ?? 0,
      closingRate: stored.closingRate ?? null,
      settlementAmount: stored.settlementAmount,
      settlementDirection: summaryData?.settlementDirection ?? null,
      paymentMethod: stored.paymentMethod ?? null,
      bankReference: stored.bankReference ?? null,
      paymentNote: stored.paymentNote ?? null,
    };
  } else if (preview) {
    view = {
      advanceUsd: preview.advance_usd,
      exchangedUsd: preview.exchanged_usd,
      remainingUsd: preview.remaining_usd,
      advanceFcy: preview.advance_fcy,
      spentFcy: preview.spent_fcy,
      remainingFcy: preview.remaining_fcy,
      fcyCode: preview.fcy_code ?? "FCY",
      weightedRate: preview.weightedExchangeRate ?? 1,
      isStored: false,
      returnedUsd: null,
      netExpenseUsd: null,
      closingRate: null,
      settlementAmount: null,
      settlementDirection: null,
      paymentMethod: null,
      bankReference: null,
      paymentNote: null,
    };
  }

  const hasSettlement = view && (view.advanceUsd > 0 || view.advanceFcy > 0);
  const hasDailyData = summaryData?.days?.some(d => d.expenses.length > 0) ?? false;

  if (!hasExchangeLogs && !hasSettlement && !hasDailyData) return null;

  const { fcyCode } = view ?? { fcyCode: "FCY" };
  const fcySym = getCurrencySymbol(fcyCode);
  const usdSym = "$";

  return (
    <div className="border-b border-border/30" data-testid="settlement-card">
      {view && hasSettlement && (
        <div className="px-4 py-3 border-b border-border/20 bg-primary/3">
          <div className="flex items-center justify-between mb-2">
            <p
              className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider"
              data-testid="settlement-title"
              data-stored={view.isStored ? "true" : "false"}
            >
              {view.isStored ? "ສະຫຼຸບການສະສາງ" : "ຍອດຄົງເຫຼືອ"}
            </p>
            <RefreshIndicator {...settlementRefresh} />
          </div>
          <div className="flex flex-col gap-1.5">
            {view.advanceUsd > 0 && (
              <div className="flex items-center gap-2 text-[11px] flex-wrap">
                <span className="text-muted-foreground/60">💵 USD:</span>
                <span className="text-foreground/80">ໄດ້ <span className="font-bold text-foreground" data-testid="settlement-advance-usd">{usdSym}{fmtAmt(view.advanceUsd, "USD")}</span></span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-foreground/80">ແລກໄປ <span className="font-bold text-amber-400" data-testid="settlement-exchanged-usd">{usdSym}{fmtAmt(view.exchangedUsd, "USD")}</span></span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-foreground/80">ຍັງເຫຼືອ <span className="font-bold text-emerald-400" data-testid="settlement-remaining-usd">{usdSym}{fmtAmt(view.remainingUsd, "USD")}</span></span>
              </div>
            )}
            {view.advanceFcy > 0 && (
              <div className="flex items-center gap-2 text-[11px] flex-wrap" data-testid="settlement-fcy-code" data-fcy={fcyCode}>
                <span className="text-muted-foreground/60">🌏 {fcyCode}:</span>
                <span className="text-foreground/80">ໄດ້ <span className="font-bold text-foreground" data-testid="settlement-advance-fcy">{fcySym}{fmtAmt(view.advanceFcy, fcyCode)}</span></span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-foreground/80">ໃຊ້ <span className="font-bold text-amber-400" data-testid="settlement-spent-fcy">{fcySym}{fmtAmt(view.spentFcy, fcyCode)}</span></span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-foreground/80">ຍັງເຫຼືອ <span className="font-bold text-emerald-400" data-testid="settlement-remaining-fcy">{fcySym}{fmtAmt(view.remainingFcy, fcyCode)}</span></span>
              </div>
            )}
            {view.advanceFcy > 0 && view.weightedRate > 0 && (
              <div
                className="flex items-center gap-2 text-[10px] text-muted-foreground/50 tabular-nums"
                data-testid="settlement-weighted-rate"
              >
                <span>
                  1{usdSym} ≈ {fmtAmt(view.weightedRate, fcyCode)} {fcyCode}
                </span>
                <span className="text-muted-foreground/30">·</span>
                <span>
                  ໃຊ້ {fcySym}{fmtAmt(view.spentFcy, fcyCode)} ≈ ${fmtAmt(view.spentFcy / view.weightedRate, "USD")}
                </span>
              </div>
            )}
          </div>
          {(tripStatus === "SUBMITTED" || tripStatus === "APPROVED") &&
            view.remainingFcy > 0 && (
            <div
              className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 flex flex-col gap-1"
              data-testid="settlement-remaining-fcy-warning"
            >
              <div className="flex items-start gap-1.5 text-[12px] font-semibold text-amber-600 dark:text-amber-400">
                <span className="shrink-0">⚠️</span>
                <span>
                  ຍັງມີເງິນ {fcyCode} ຄ້າງຢູ່:{" "}
                  <span
                    className="font-bold tabular-nums font-num"
                    data-testid="settlement-remaining-fcy-amount"
                  >
                    {fmtAmt(view.remainingFcy, fcyCode)} {fcyCode}
                  </span>
                </span>
              </div>
              {view.weightedRate > 0 && (
                <p className="pl-5 text-[11px] text-amber-600/80 dark:text-amber-400/70 tabular-nums">
                  (≈ ${fmtAmt(view.remainingFcy / view.weightedRate, "USD")} USD ຕາມ weighted rate)
                </p>
              )}
              <p className="pl-5 text-[11px] leading-relaxed text-muted-foreground">
                ກະລຸນາ log ການຄືນເງິນ ຫຼື ການແລກຄືນ ໃນ "ລາຍການແລກປ່ຽນ" ເພື່ອປິດຍອດໃຫ້ຖືກຕ້ອງ
              </p>
            </div>
          )}
          {!view.isStored && (view.remainingUsd < 0 || view.remainingFcy < 0) && (
            <div
              className="mt-2 pt-2 border-t border-border/30 flex items-start gap-1.5 text-[11px] text-amber-400"
              data-testid="settlement-negative-warning"
            >
              <span className="shrink-0">⚠️</span>
              <span>
                ຍອດຄົງເຫຼືອຕິດລົບ — ທ່ານອາດຕ້ອງສົ່ງເງິນຄືນໃຫ້ບໍລິສັດ. ກວດສອບລາຍຈ່າຍກ່ອນປິດການເດີນທາງ.
              </span>
            </div>
          )}
          {view.isStored && (
            <div className="mt-2 pt-2 border-t border-border/30 flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-[11px] flex-wrap">
                <span className="text-muted-foreground/60">ສະສາງ:</span>
                <span className="text-foreground/80">
                  ໃຊ້ຈ່າຍສຸດທິ <span className="font-bold text-foreground" data-testid="settlement-net-expense-usd">{usdSym}{fmtAmt(view.netExpenseUsd ?? 0, "USD")}</span>
                </span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-foreground/80">
                  ສົ່ງຄືນ <span className="font-bold text-emerald-400" data-testid="settlement-returned-usd">{usdSym}{fmtAmt(view.returnedUsd ?? 0, "USD")}</span>
                </span>
                {view.closingRate != null && view.closingRate > 0 && (
                  <>
                    <span className="text-muted-foreground/40">·</span>
                    <span className="text-muted-foreground/60">
                      ອັດຕາປິດ: <span data-testid="settlement-closing-rate">{fmtAmt(view.closingRate, "USD")}</span>
                    </span>
                  </>
                )}
              </div>
              {(view.settlementDirection === "REIMBURSE" || view.settlementDirection === "RETURN") && (
                <div
                  className="text-[11px] font-semibold"
                  data-testid="settlement-direction"
                  data-direction={view.settlementDirection}
                >
                  {view.settlementDirection === "REIMBURSE" ? (
                    <span className="text-amber-400">ບໍລິສັດຈ່າຍຄືນໃຫ້</span>
                  ) : (
                    <span className="text-emerald-400">ສົ່ງເງິນຄືນບໍລິສັດ</span>
                  )}
                </div>
              )}
              {view.paymentMethod && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-muted-foreground/60">ວິທີຊຳລະ:</span>
                  <span
                    className="font-semibold text-foreground"
                    data-testid="settlement-payment-method"
                  >
                    {PAYMENT_METHOD_LABELS[view.paymentMethod] ?? view.paymentMethod}
                  </span>
                </div>
              )}
              {view.bankReference && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-muted-foreground/60">ເລກອ້າງອີງ:</span>
                  <span
                    className="font-medium text-foreground/80"
                    data-testid="settlement-bank-reference"
                  >
                    {view.bankReference}
                  </span>
                </div>
              )}
              {view.paymentNote && (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="text-muted-foreground/60">ໝາຍເຫດ:</span>
                  <span
                    className="font-medium text-foreground/80"
                    data-testid="settlement-payment-note"
                  >
                    {view.paymentNote}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Daily breakdown accordion */}
      {hasDailyData && (
        <div data-testid="daily-breakdown" className="px-4 py-3 border-t border-border/20">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            ລາຍຈ່າຍລາຍວັນ
          </p>
          {summaryData!.days!.filter(d => d.expenses.length > 0).map((day, idx) => {
            const n = idx + 1;
            const isExpanded = expandedDays.has(day.dayNumber);
            return (
              <div key={day.dayNumber} data-testid={`daily-row-${n}`} className="border-t border-border/10 first:border-t-0">
                <button
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedDays(prev => {
                      const next = new Set(prev);
                      if (next.has(day.dayNumber)) next.delete(day.dayNumber);
                      else next.add(day.dayNumber);
                      return next;
                    })
                  }
                  className="w-full flex items-center justify-between py-2 text-[11px] text-left"
                >
                  <span className="font-medium">ມື້ {day.dayNumber} · {day.date}</span>
                  <span className="flex items-center gap-1">
                    {day.dailyBudget > 0 && day.totalLak > day.dailyBudget && (
                      <span data-testid="over-budget-badge" className="text-[9px] font-bold text-destructive border border-destructive/30 rounded px-1 py-0.5">ເກີນ</span>
                    )}
                    <span className="font-num font-bold tabular-nums">
                      ₭{formatAmount(day.totalLak, "LAK")}
                    </span>
                  </span>
                </button>
                {isExpanded && (
                  <div data-testid={`daily-row-panel-${n}`} className="pl-3 pb-2 space-y-0.5">
                    {day.expenses.map(exp => (
                      <button
                        key={exp.id}
                        aria-label={`ແກ້ໄຂ: ${exp.description}`}
                        onClick={() => setEditingExpense(exp)}
                        className="w-full flex items-center justify-between py-0.5 px-1 text-[11px] text-left rounded hover:bg-muted/30 transition-colors"
                      >
                        <span className="text-foreground/80 truncate">{exp.description}</span>
                        <span className="font-num tabular-nums text-foreground/60 shrink-0 ml-2">
                          ₭{formatAmount(exp.amountLak, "LAK")}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editingExpense !== null && tripData && (
        <EditExpenseModal
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          trip={tripData as any}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          expense={editingExpense as any}
          open={editingExpense !== null}
          onOpenChange={(open) => {
            if (!open) {
              setEditingExpense(null);
              void queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(tripId) });
            }
          }}
        />
      )}
    </div>
  );
}

function CurrencySummary({
  summary,
  isFetching,
  secondsAgo,
}: {
  summary: ExchangeLogSummaryItem[];
  isFetching: boolean;
  secondsAgo: number;
}) {
  if (summary.length === 0) return null;

  return (
    <div className="px-4 py-3 border-b border-border/30 bg-muted/10">
      <div className="flex items-center gap-2 mb-2">
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          ສະຫຼຸບລວມຕາມສະກຸນເງິນ
        </p>
        <RefreshIndicator isFetching={isFetching} secondsAgo={secondsAgo} />
      </div>
      <div className="flex flex-wrap gap-2">
        {summary.map((item) => {
          const sym = getCurrencySymbol(item.toCurrency);
          return (
            <div
              key={item.toCurrency}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1.5"
            >
              <span className="text-[10px] font-bold text-muted-foreground/70">{item.toCurrency}</span>
              <span className="font-num font-bold tabular-nums text-sm text-emerald-400">
                {sym}{fmtAmt(item.totalToAmount, item.toCurrency)}
              </span>
              <span className="text-[10px] text-muted-foreground/50">
                ({item.transactionCount}x)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface ExchangeLogCardProps {
  tripId: number;
  isLocked: boolean;
  canBypassLock?: boolean;
  tripStatus?: string;
}

export default function ExchangeLogCard({ tripId, isLocked, canBypassLock = false, tripStatus }: ExchangeLogCardProps) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);

  const {
    data: logsData,
    isLoading,
    isFetching: isLogsFetching,
    dataUpdatedAt: logsUpdatedAt,
  } = useListExchangeLogs(tripId, {
    query: { enabled: !!tripId, queryKey: getListExchangeLogsQueryKey(tripId), refetchInterval: 30_000 },
  });
  const logs = logsData?.logs ?? [];
  const summary = logsData?.summary ?? [];

  const ledgerRefresh = useLastRefreshed(isLogsFetching, logsUpdatedAt ?? 0);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });
    queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(tripId) });
  };

  return (
    <>
      <div className="rounded-xl border border-border/50 bg-card overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/30">
          <div className="flex items-center gap-2">
            <div>
              <h3 className="text-sm font-bold">💱 ການແລກເງິນ</h3>
              <p className="text-[10px] text-muted-foreground mt-0.5">Advance Cash Exchange Log</p>
            </div>
            <RefreshIndicator {...ledgerRefresh} />
          </div>
          {(!isLocked || canBypassLock) && (
            <button
              type="button"
              data-testid="btn-add-exchange"
              onClick={() => setDialogOpen(true)}
              className="flex items-center gap-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary px-2.5 py-1.5 text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              ເພີ່ມ
            </button>
          )}
        </div>

        <BalanceSummaryCard tripId={tripId} tripStatus={tripStatus} hasExchangeLogs={logs.length > 0} />
        {!isLoading && summary.length > 0 && (
          <CurrencySummary
            summary={summary}
            isFetching={ledgerRefresh.isFetching}
            secondsAgo={ledgerRefresh.secondsAgo ?? 0}
          />
        )}

        {isLoading ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">ກຳລັງໂຫຼດ...</div>
        ) : logs.length === 0 ? (
          <div className="px-4 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              {isLocked && !canBypassLock ? "ບໍ່ມີການແລກປ່ຽນເງິນ" : "ຍັງບໍ່ມີ — ກົດ «ເພີ່ມການແລກ» ເພື່ອບັນທຶກ"}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/20">
            {logs.map((log) => (
              <ExchangeLogEntry
                key={log.id}
                log={log}
                tripId={tripId}
                isLocked={isLocked}
                canBypassLock={canBypassLock}
                onDeleted={invalidate}
                onEdited={invalidate}
              />
            ))}
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent data-testid="exchange-log-dialog" className="max-w-sm">
          <DialogHeader>
            <DialogTitle>ເພີ່ມການແລກປ່ຽນເງິນ</DialogTitle>
          </DialogHeader>
          <AddExchangeForm
            tripId={tripId}
            onSave={() => {
              setDialogOpen(false);
              invalidate();
            }}
            onCancel={() => setDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
