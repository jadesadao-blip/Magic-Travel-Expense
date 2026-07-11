import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateExternalExchange,
  useUpdateExternalExchange,
  useDeleteExternalExchange,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  ApiError,
  type ExternalExchangeRecord,
  type ExternalExchangeRate,
  type ExternalCurrencyTotal,
  type ExternalCashAmount,
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import {
  DEFAULT_RATE_TABLE,
  getCurrencySymbol,
  getDestinationCurrency,
  formatAmountInput,
  parseAmountInput,
} from "@workspace/currency";
import { getCountryCodePreview } from "@/constants/destinations";
import { ArrowRight, Pencil, Plus, Trash2, X } from "lucide-react";

interface Props {
  tripId: number;
  canEdit: boolean;
  baseCurrency: string;
  destination: string | null | undefined;
  exchanges: ExternalExchangeRecord[];
  effectiveRates: ExternalExchangeRate[];
  cashAmounts: ExternalCashAmount[] | null;
  cashBalances: ExternalCurrencyTotal[];
}

function fmtAmount(n: number): string {
  return n.toLocaleString("en", { maximumFractionDigits: 2 });
}

/**
 * When a 422 means "this exchange is the only rate source for a currency that
 * still has expenses" (code EXCHANGE_RATE_IN_USE), return the affected
 * currencies as a display string; otherwise null.
 */
function rateInUseCurrencies(err: ApiError): string | null {
  const data = err.data as
    | { code?: string; currencies?: string[] }
    | null;
  if (data?.code !== "EXCHANGE_RATE_IN_USE") return null;
  return Array.isArray(data.currencies) && data.currencies.length > 0
    ? data.currencies.join(", ")
    : "?";
}

/** Derived rate shown as "1 FROM = X TO", rounded to a readable precision. */
function fmtRate(rate: number): string {
  if (!(rate > 0) || !Number.isFinite(rate)) return "—";
  return rate >= 100
    ? Math.round(rate).toLocaleString("en")
    : rate.toLocaleString("en", { maximumFractionDigits: 4 });
}

/**
 * Cash exchange card for external plans: per-currency cash balances, the list
 * of recorded exchanges, and a minimal add/edit form (from, given, to,
 * received — the rate is always derived, never typed).
 */
export default function ExternalExchangeCard({
  tripId,
  canEdit,
  baseCurrency,
  destination,
  exchanges,
  effectiveRates,
  cashAmounts,
  cashBalances,
}: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();

  const createExchange = useCreateExternalExchange();
  const updateExchange = useUpdateExternalExchange();
  const deleteExchange = useDeleteExternalExchange();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ExternalExchangeRecord | null>(null);
  const [fromCurrency, setFromCurrency] = useState(baseCurrency || "LAK");
  const [toCurrency, setToCurrency] = useState("LAK");
  const [amountGiven, setAmountGiven] = useState("");
  const [amountReceived, setAmountReceived] = useState("");

  const givenInputRef = useRef<HTMLInputElement>(null);

  // Currencies the user can exchange FROM: whatever they actually hold —
  // cash balances first (dominant bucket first), then the base currency and
  // any currency with a usable effective rate.
  const fromOptions = useMemo(() => {
    const opts: string[] = [];
    const push = (c: string) => {
      if (c && !opts.includes(c)) opts.push(c);
    };
    for (const b of [...cashBalances].sort((x, y) => y.amount - x.amount)) {
      if (b.amount > 0) push(b.currency);
    }
    for (const c of cashAmounts ?? []) push(c.currency);
    push(baseCurrency || "LAK");
    push("LAK");
    for (const r of effectiveRates) if (r.rate > 0) push(r.currency);
    return opts;
  }, [cashBalances, cashAmounts, baseCurrency, effectiveRates]);

  // Currencies the user can exchange INTO: destination currency first, then
  // everything already in play, then the built-in table's currencies.
  const destCurrency = useMemo(
    () => getDestinationCurrency(getCountryCodePreview(destination ?? "")),
    [destination],
  );
  const toOptions = useMemo(() => {
    const opts: string[] = [];
    const push = (c: string) => {
      if (c && !opts.includes(c)) opts.push(c);
    };
    push(destCurrency);
    for (const c of fromOptions) push(c);
    for (const c of Object.keys(DEFAULT_RATE_TABLE)) push(c);
    return opts;
  }, [destCurrency, fromOptions]);

  /** Dominant cash currency = largest positive cash balance, else base. */
  function defaultFromCurrency(): string {
    const positive = cashBalances.filter((b) => b.amount > 0);
    if (positive.length > 0) {
      return positive.reduce((a, b) => (b.amount > a.amount ? b : a)).currency;
    }
    if (cashAmounts && cashAmounts.length > 0) {
      return cashAmounts.reduce((a, b) => (b.amount > a.amount ? b : a))
        .currency;
    }
    return baseCurrency || "LAK";
  }

  function openAddForm() {
    const from = defaultFromCurrency();
    const to =
      destCurrency !== from
        ? destCurrency
        : (toOptions.find((c) => c !== from) ?? "LAK");
    setEditing(null);
    setFromCurrency(from);
    setToCurrency(to);
    setAmountGiven("");
    setAmountReceived("");
    setFormOpen(true);
  }

  function openEditForm(x: ExternalExchangeRecord) {
    setEditing(x);
    setFromCurrency(x.fromCurrency);
    setToCurrency(x.toCurrency);
    setAmountGiven(String(x.amountGiven));
    setAmountReceived(String(x.amountReceived));
    setFormOpen(true);
  }

  // Minimal-taps UX: focus the amount field as soon as the form opens.
  useEffect(() => {
    if (!formOpen) return undefined;
    const id = window.setTimeout(() => givenInputRef.current?.focus(), 50);
    return () => window.clearTimeout(id);
  }, [formOpen]);

  const given = parseFloat(amountGiven);
  const received = parseFloat(amountReceived);
  const derivedRate =
    given > 0 && received > 0 && fromCurrency !== toCurrency
      ? received / given
      : null;

  async function refresh() {
    await qc.invalidateQueries({ queryKey: getGetExternalTripQueryKey(tripId) });
    await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
  }

  async function handleSave() {
    if (fromCurrency === toCurrency) {
      toast({ variant: "destructive", title: t.external.exchangeSameCurrency });
      return;
    }
    if (!(given > 0) || !(received > 0)) {
      toast({
        variant: "destructive",
        title: t.external.exchangeInvalidAmounts,
      });
      return;
    }
    const body = {
      fromCurrency,
      amountGiven: given,
      toCurrency,
      amountReceived: received,
    };
    try {
      if (editing) {
        await updateExchange.mutateAsync({ exchangeId: editing.id, data: body });
      } else {
        await createExchange.mutateAsync({ tripId, data: body });
      }
      await refresh();
      toast({ title: t.external.exchangeSaveSuccess });
      setFormOpen(false);
      setEditing(null);
    } catch (err) {
      // 422 with EXCHANGE_RATE_IN_USE = the edit would strand expenses in a
      // currency whose only rate source is this exchange; other 422s = the
      // from-currency has no usable LAK rate, so the exchange's kip value
      // (and the derived rate chain) cannot be computed.
      if (err instanceof ApiError && err.status === 422) {
        const strand = rateInUseCurrencies(err);
        toast({
          variant: "destructive",
          title: strand
            ? t.external.exchangeRateInUse(strand)
            : t.external.exchangeNoRateFrom(fromCurrency),
        });
      } else {
        toast({ variant: "destructive", title: t.external.exchangeSaveFail });
      }
    }
  }

  async function handleDelete(id: number) {
    if (!window.confirm(t.external.exchangeDeleteConfirm)) return;
    try {
      await deleteExchange.mutateAsync({ exchangeId: id });
      await refresh();
    } catch (err) {
      // 422 = deleting would strand expenses recorded in a currency whose
      // only rate source is this exchange.
      const strand =
        err instanceof ApiError && err.status === 422
          ? rateInUseCurrencies(err)
          : null;
      toast({
        variant: "destructive",
        title: strand
          ? t.external.exchangeRateInUse(strand)
          : t.external.exchangeDeleteFail,
      });
    }
  }

  const busy = createExchange.isPending || updateExchange.isPending;

  // Nothing to show for read-only viewers of a plan with no exchange activity.
  if (!canEdit && exchanges.length === 0 && cashBalances.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="card-exchange"
      className="rounded-2xl border border-border bg-card p-5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold">{t.external.exchangeCardTitle}</h2>
        {canEdit && !formOpen && (
          <button
            type="button"
            onClick={openAddForm}
            data-testid="button-add-exchange"
            className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted transition-all active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            {t.external.exchangeAddBtn}
          </button>
        )}
      </div>

      {/* Per-currency cash on hand (brought − exchanged away + received − spent) */}
      {cashBalances.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            {t.external.cashBalancesTitle}
          </p>
          <div
            data-testid="text-cash-balances"
            className="flex flex-wrap gap-1.5"
          >
            {cashBalances.map((b) => (
              <span
                key={b.currency}
                data-testid={`balance-${b.currency}`}
                className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                  b.amount < 0
                    ? "bg-destructive/10 text-destructive"
                    : "bg-muted text-foreground"
                }`}
              >
                {getCurrencySymbol(b.currency)} {fmtAmount(b.amount)}{" "}
                {b.currency}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Recorded exchanges */}
      {exchanges.length === 0 ? (
        !formOpen && (
          <p className="text-xs text-muted-foreground">
            {t.external.exchangeNoExchanges}
          </p>
        )
      ) : (
        <div className="space-y-1">
          {exchanges.map((x) => (
            <div
              key={x.id}
              data-testid={`row-exchange-${x.id}`}
              className="flex items-center gap-2 border-b border-border/60 py-2 last:border-0 last:pb-0"
            >
              <div className="flex-1 min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  <span>
                    {fmtAmount(x.amountGiven)} {x.fromCurrency}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span>
                    {fmtAmount(x.amountReceived)} {x.toCurrency}
                  </span>
                </p>
                <p
                  data-testid={`exchange-rate-${x.id}`}
                  className="text-[11px] text-muted-foreground"
                >
                  {t.external.exchangeDerivedRate(
                    x.fromCurrency,
                    x.toCurrency,
                    fmtRate(x.rate),
                  )}
                </p>
              </div>
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditForm(x)}
                    data-testid={`button-edit-exchange-${x.id}`}
                    className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(x.id)}
                    data-testid={`button-delete-exchange-${x.id}`}
                    className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Minimal add/edit form — from, given, to, received; rate derived */}
      {canEdit && formOpen && (
        <div
          data-testid="form-exchange"
          className="rounded-xl border border-border p-3 space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t.external.exchangeFromLabel}</Label>
              <Select value={fromCurrency} onValueChange={setFromCurrency}>
                <SelectTrigger data-testid="select-exchange-from">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([...fromOptions, fromCurrency])].map((c) => (
                    <SelectItem key={c} value={c}>
                      {getCurrencySymbol(c)} {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="exchange-given">
                {t.external.exchangeGivenLabel}
              </Label>
              <Input
                id="exchange-given"
                ref={givenInputRef}
                data-testid="input-exchange-given"
                value={formatAmountInput(amountGiven)}
                onChange={(e) => setAmountGiven(parseAmountInput(e.target.value))}
                inputMode="decimal"
                placeholder="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t.external.exchangeToLabel}</Label>
              <Select value={toCurrency} onValueChange={setToCurrency}>
                <SelectTrigger data-testid="select-exchange-to">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([...toOptions, toCurrency])].map((c) => (
                    <SelectItem key={c} value={c}>
                      {getCurrencySymbol(c)} {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="exchange-received">
                {t.external.exchangeReceivedLabel}
              </Label>
              <Input
                id="exchange-received"
                data-testid="input-exchange-received"
                value={formatAmountInput(amountReceived)}
                onChange={(e) =>
                  setAmountReceived(parseAmountInput(e.target.value))
                }
                inputMode="decimal"
                placeholder="0"
              />
            </div>
          </div>

          {derivedRate != null && (
            <p
              data-testid="text-exchange-derived-rate"
              className="text-xs font-medium text-muted-foreground"
            >
              {t.external.exchangeDerivedRate(
                fromCurrency,
                toCurrency,
                fmtRate(derivedRate),
              )}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={busy}
              data-testid="button-save-exchange"
              className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50"
            >
              {busy && (
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              )}
              {t.external.save}
            </button>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                setEditing(null);
              }}
              data-testid="button-cancel-exchange"
              className="h-10 px-4 rounded-xl border border-border text-sm font-medium hover:bg-muted flex items-center gap-1.5"
            >
              <X className="h-4 w-4" />
              {t.external.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
