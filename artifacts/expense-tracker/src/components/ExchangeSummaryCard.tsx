import { useMemo } from "react";
import { ArrowLeftRight } from "lucide-react";
import {
  useListExchangeLogs,
  getListExchangeLogsQueryKey,
} from "@workspace/api-client-react";
import type { TimelineDay } from "@workspace/api-client-react";
import { buildTripLedger, fmtLedgerCurrency } from "@/lib/tripLedger";
import { useI18n } from "@/i18n";

interface ExchangeSummaryCardProps {
  tripId: number;
  advanceByCurrency: { currency: string; amount: number }[];
  timeline: TimelineDay[] | undefined;
  tripStartDate: string;
}

/**
 * Compact, summary-level view of the trip's foreign-currency exchanges:
 * how much reserve (ເງິນແຮ) was exchanged into another currency, how much of
 * the original currency is left, and how much of the exchanged currency remains.
 *
 * Renders nothing until at least one exchange has been logged.
 */
export default function ExchangeSummaryCard({
  tripId,
  advanceByCurrency,
  timeline,
  tripStartDate,
}: ExchangeSummaryCardProps) {
  const { t, lang } = useI18n();
  const { data: exchangeData } = useListExchangeLogs(tripId, {
    query: { queryKey: getListExchangeLogsQueryKey(tripId), enabled: !!tripId },
  });
  const exchangeLogs = useMemo(() => exchangeData?.logs ?? [], [exchangeData]);

  const { exchanges, balances } = useMemo(
    () =>
      buildTripLedger({
        advanceByCurrency,
        exchangeLogs,
        timeline,
        tripStartDate,
        locale: lang,
      }),
    [advanceByCurrency, exchangeLogs, timeline, tripStartDate, lang],
  );

  if (exchanges.length === 0) return null;

  return (
    <div
      data-testid="exchange-summary-card"
      className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-4 space-y-3"
    >
      <div className="flex items-center gap-2">
        <ArrowLeftRight className="w-4 h-4 text-sky-500 shrink-0" />
        <h3 className="text-sm font-bold text-sky-500">{t.cards.exchangeSummary.title}</h3>
      </div>

      <div className="space-y-2.5">
        {exchanges.map((ex) => {
          const fromRemaining = balances[ex.fromCurrency] ?? 0;
          const toRemaining = balances[ex.toCurrency] ?? 0;
          const fromNeg = fromRemaining < -0.0001;
          const toNeg = toRemaining < -0.0001;
          return (
            <div
              key={`${ex.fromCurrency}-${ex.toCurrency}`}
              data-testid={`exchange-summary-pair-${ex.fromCurrency}-${ex.toCurrency}`}
              className="rounded-lg border border-sky-500/20 bg-sky-500/8 px-3.5 py-3 space-y-2"
            >
              {/* Amount taken from reserve and exchanged */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {t.cards.exchangeSummary.reserveExchanged}
                </span>
                <span
                  data-testid="exchange-summary-out"
                  className="text-sm font-num font-extrabold tabular-nums text-sky-600 dark:text-sky-300 text-right"
                >
                  {fmtLedgerCurrency(ex.fromAmount, ex.fromCurrency)}
                  <span className="px-1 text-muted-foreground font-normal">→</span>
                  {fmtLedgerCurrency(ex.toAmount, ex.toCurrency)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-sky-500/15">
                {/* Original currency remaining */}
                <div>
                  <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                    {t.cards.exchangeSummary.remaining(ex.fromCurrency)}
                  </p>
                  <p
                    data-testid="exchange-summary-from-remaining"
                    className={`text-sm font-num font-bold tabular-nums ${
                      fromNeg ? "text-destructive" : "text-foreground"
                    }`}
                  >
                    {fromNeg ? "-" : ""}
                    {fmtLedgerCurrency(fromRemaining, ex.fromCurrency)}
                  </p>
                </div>
                {/* Exchanged currency remaining */}
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
                    {t.cards.exchangeSummary.remaining(ex.toCurrency)}
                  </p>
                  <p
                    data-testid="exchange-summary-to-remaining"
                    className={`text-sm font-num font-bold tabular-nums ${
                      toNeg ? "text-destructive" : "text-foreground"
                    }`}
                  >
                    {toNeg ? "-" : ""}
                    {fmtLedgerCurrency(toRemaining, ex.toCurrency)}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
