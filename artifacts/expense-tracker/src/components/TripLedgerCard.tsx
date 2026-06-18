import React, { useMemo } from "react";
import { format } from "date-fns";
import { Wallet, ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { useListExchangeLogs, getListExchangeLogsQueryKey } from "@workspace/api-client-react";
import type { TimelineDay } from "@workspace/api-client-react";
import { parseLocalDate } from "@/lib/date";

function getCurrencySymbol(currency: string): string {
  const map: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return map[currency] ?? currency;
}

function fmtCur(value: number, currency: string): string {
  const decimals = ["LAK", "VND", "KRW", "JPY"].includes(currency) ? 0 : 2;
  const num = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(value));
  const sym = getCurrencySymbol(currency);
  return sym !== currency ? `${sym}${num}` : `${num} ${currency}`;
}

interface LedgerEvent {
  date: string;
  label: string;
  kind: "advance" | "exchange" | "expense";
  deltas: Record<string, number>; // currency -> signed amount (in = +, out = -)
}

interface TripLedgerCardProps {
  tripId: number;
  advanceByCurrency: { currency: string; amount: number }[];
  timeline: TimelineDay[] | undefined;
  tripStartDate: string;
}

export default function TripLedgerCard({
  tripId,
  advanceByCurrency,
  timeline,
  tripStartDate,
}: TripLedgerCardProps) {
  const { data: exchangeData } = useListExchangeLogs(tripId, {
    query: { queryKey: getListExchangeLogsQueryKey(tripId), enabled: !!tripId },
  });
  const exchangeLogs = useMemo(() => exchangeData?.logs ?? [], [exchangeData]);

  const { events, currencies, balances } = useMemo(() => {
    const evts: LedgerEvent[] = [];

    // 1. Opening advances (IN) at trip start.
    advanceByCurrency.forEach((a) => {
      if (a.amount === 0) return;
      evts.push({
        date: tripStartDate,
        label: `ເງິນແຮທີ່ໄດ້ຮັບ (${a.currency})`,
        kind: "advance",
        deltas: { [a.currency]: a.amount },
      });
    });

    // 2. Exchange logs: from currency out, to currency in.
    //    Merge per-currency so a same-currency exchange nets correctly.
    exchangeLogs.forEach((log) => {
      const deltas: Record<string, number> = {};
      deltas[log.fromCurrency] = (deltas[log.fromCurrency] ?? 0) - log.fromAmount;
      deltas[log.toCurrency] = (deltas[log.toCurrency] ?? 0) + log.toAmount;
      evts.push({
        date: log.exchangeDate,
        label: log.notes?.trim()
          ? log.notes.trim()
          : `ແລກ ${log.fromCurrency} → ${log.toCurrency}`,
        kind: "exchange",
        deltas,
      });
    });

    // 3. Expenses (OUT) in their native currency.
    (timeline ?? []).forEach((day) => {
      day.expenses.forEach((exp) => {
        evts.push({
          date: exp.expenseDate,
          label: exp.description || "ຄ່າໃຊ້ຈ່າຍ",
          kind: "expense",
          deltas: { [exp.currency]: -exp.amountPaid },
        });
      });
    });

    // Stable chronological order (kind weight keeps advances first on the start date).
    const kindWeight = { advance: 0, exchange: 1, expense: 2 } as const;
    evts.sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      if (d !== 0) return d;
      return kindWeight[a.kind] - kindWeight[b.kind];
    });

    // Determine currencies that actually move.
    const curSet = new Set<string>();
    evts.forEach((e) => Object.keys(e.deltas).forEach((c) => {
      if (e.deltas[c] !== 0) curSet.add(c);
    }));
    const curs = Array.from(curSet).sort((a, b) => {
      // Non-LAK first, then alphabetical, LAK last.
      if (a === "LAK") return 1;
      if (b === "LAK") return -1;
      return a.localeCompare(b);
    });

    // Running balances per currency, attach a snapshot to each event.
    const running: Record<string, number> = {};
    curs.forEach((c) => { running[c] = 0; });
    const withBalances = evts.map((e) => {
      Object.entries(e.deltas).forEach(([c, v]) => {
        running[c] = (running[c] ?? 0) + v;
      });
      return { ...e, snapshot: { ...running } };
    });

    return { events: withBalances, currencies: curs, balances: { ...running } };
  }, [advanceByCurrency, exchangeLogs, timeline, tripStartDate]);

  if (events.length === 0 || currencies.length === 0) return null;

  return (
    <div className="rounded-xl border border-border/50 bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 pt-4 pb-2">
        <Wallet className="w-4 h-4 text-primary shrink-0" />
        <h3 className="text-sm font-bold">ສະສາງເງິນແຮ</h3>
      </div>

      {/* Current balances summary */}
      <div className="px-4 pb-3 flex flex-wrap gap-2">
        {currencies.map((c) => {
          const bal = balances[c] ?? 0;
          const negative = bal < -0.0001;
          return (
            <div
              key={c}
              className={`rounded-lg border px-3 py-1.5 ${
                negative
                  ? "border-destructive/30 bg-destructive/5"
                  : "border-emerald-500/25 bg-emerald-500/5"
              }`}
            >
              <p className="text-[9px] uppercase tracking-wide font-semibold text-muted-foreground">
                ຍອດ {c} ຄົງເຫຼືອ
              </p>
              <p
                className={`text-sm font-num font-extrabold tabular-nums ${
                  negative ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {negative ? "-" : ""}{fmtCur(bal, c)}
              </p>
            </div>
          );
        })}
      </div>

      {/* Ledger table */}
      <div className="overflow-x-auto border-t border-border/30">
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="bg-muted/30 text-muted-foreground">
              <th className="text-left font-semibold px-3 py-2 whitespace-nowrap">ວັນທີ</th>
              <th className="text-left font-semibold px-3 py-2 min-w-[140px]">ລາຍການ</th>
              {currencies.map((c) => (
                <th
                  key={c}
                  className="text-right font-semibold px-3 py-2 whitespace-nowrap border-l border-border/30"
                  colSpan={3}
                >
                  {c}
                </th>
              ))}
            </tr>
            <tr className="bg-muted/20 text-[9px] text-muted-foreground/80 uppercase tracking-wide">
              <th />
              <th />
              {currencies.map((c) => (
                <React.Fragment key={c}>
                  <th className="text-right font-medium px-2 py-1 border-l border-border/30">ເຂົ້າ</th>
                  <th className="text-right font-medium px-2 py-1">ອອກ</th>
                  <th className="text-right font-medium px-2 py-1">ຍອດ</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.map((e, idx) => {
              const dateStr = (() => {
                try { return format(parseLocalDate(e.date), "dd/MM"); } catch { return e.date; }
              })();
              const Icon =
                e.kind === "expense" ? ArrowUpRight
                : e.kind === "advance" ? ArrowDownLeft
                : null;
              return (
                <tr key={idx} className="border-t border-border/20">
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground tabular-nums">{dateStr}</td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5">
                      {Icon && (
                        <Icon
                          className={`w-3 h-3 shrink-0 ${
                            e.kind === "expense" ? "text-destructive" : "text-emerald-500"
                          }`}
                        />
                      )}
                      <span className="truncate max-w-[180px]" title={e.label}>{e.label}</span>
                    </span>
                  </td>
                  {currencies.map((c) => {
                    const delta = e.deltas[c] ?? 0;
                    const inAmt = delta > 0 ? delta : 0;
                    const outAmt = delta < 0 ? -delta : 0;
                    const bal = e.snapshot[c] ?? 0;
                    return (
                      <React.Fragment key={c}>
                        <td className="px-2 py-2 text-right tabular-nums font-num border-l border-border/20 text-emerald-600 dark:text-emerald-400">
                          {inAmt > 0 ? fmtCur(inAmt, c) : ""}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-num text-destructive">
                          {outAmt > 0 ? fmtCur(outAmt, c) : ""}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-num font-semibold text-foreground/80">
                          {fmtCur(bal, c)}
                        </td>
                      </React.Fragment>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
