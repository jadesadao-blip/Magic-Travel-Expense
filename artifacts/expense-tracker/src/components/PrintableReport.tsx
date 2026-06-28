import React from "react";
import { differenceInCalendarDays, format } from "date-fns";
import { parseLocalDate } from "@/lib/date";
import { Receipt } from "lucide-react";
import type { TripSummary } from "@workspace/api-client-react";
import { categoryLabel, displayNote } from "@/lib/utils";
import { useI18n } from "@/i18n";
import { localizeDestination } from "@/constants/destinations";

const STORAGE_PREFIX = `${import.meta.env.BASE_URL}api/storage`.replace(/\/{2,}/g, "/");

function storageUrl(fileUrl: string): string {
  return `${STORAGE_PREFIX}${fileUrl}`;
}

const fmtNum = (val: number) =>
  new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val);

const fmtMoney = (val: number) => fmtNum(val) + " ₭";

const fmtOrig = (val: number, currency: string, sym: string) => {
  const decimals = ["LAK", "VND", "KRW", "JPY"].includes(currency) ? 0 : 2;
  return sym + new Intl.NumberFormat("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: 0 }).format(val);
};

function getCurrencySymbol(c: string): string {
  const m: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return m[c] ?? c;
}

type ParticipantWithLevel = {
  userId?: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
  levelNumber?: number | null;
};

type TripProp = {
  destination?: string | null;
  startDate?: string | Date;
  endDate?: string | Date;
  participants?: ParticipantWithLevel[];
  exchangeRates?: { currency: string; rate: number }[];
} | null;

export default function PrintableReport({
  summary,
  trip,
}: {
  summary: TripSummary;
  trip?: TripProp;
}) {
  const { t, lang } = useI18n();
  const startDate = trip?.startDate ? parseLocalDate(trip.startDate) : null;
  const endDate = trip?.endDate ? parseLocalDate(trip.endDate) : null;
  const totalDays =
    startDate && endDate
      ? differenceInCalendarDays(endDate, startDate) + 1
      : null;
  const participants = (trip?.participants ?? []) as ParticipantWithLevel[];
  const exchangeRates = trip?.exchangeRates ?? [];

  const grandBudget = summary.categories.reduce((s, c) => s + c.allocatedAmountLak, 0);
  const grandSpent = summary.categories.reduce((s, c) => s + c.spentAmount, 0);
  const grandRemaining = summary.categories.reduce((s, c) => s + c.remaining, 0);

  const categoryCurrencySubtotals = (() => {
    const map = new Map<string, {
      currency: string;
      budgetOrig: number; spentOrig: number; remainingOrig: number;
      budgetLak: number; spentLak: number; remainingLak: number;
    }>();
    for (const c of summary.categories) {
      const rate = c.allocatedAmount > 0 ? c.allocatedAmountLak / c.allocatedAmount : 0;
      let e = map.get(c.currency);
      if (!e) {
        e = { currency: c.currency, budgetOrig: 0, spentOrig: 0, remainingOrig: 0, budgetLak: 0, spentLak: 0, remainingLak: 0 };
        map.set(c.currency, e);
      }
      e.budgetOrig += c.allocatedAmount;
      e.spentOrig += rate > 0 ? c.spentAmount / rate : 0;
      e.remainingOrig += rate > 0 ? c.remaining / rate : 0;
      e.budgetLak += c.allocatedAmountLak;
      e.spentLak += c.spentAmount;
      e.remainingLak += c.remaining;
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.currency === "LAK") return 1;
      if (b.currency === "LAK") return -1;
      return a.currency.localeCompare(b.currency);
    });
  })();
  const categoryMultiCurrency = categoryCurrencySubtotals.length > 1;

  const printDate = format(new Date(), "dd/MM/yyyy HH:mm");

  return (
    <div
      className="print-report hidden print:block"
      style={{ fontFamily: "'Noto Sans Lao', 'Phetsarath OT', sans-serif", fontSize: "11pt", color: "#111", background: "#fff" }}
    >
      {/* ── Document Header ── */}
      <div style={{ borderBottom: "2.5px solid #111", paddingBottom: "12px", marginBottom: "16px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontSize: "8pt", color: "#555", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "4px" }}>
              Magic Travel Expense Manager
            </div>
            <h1 style={{ fontSize: "16pt", fontWeight: 700, margin: 0, lineHeight: 1.2 }}>
              {t.cardPrintableReport.headerTitle}
            </h1>
            <div style={{ fontSize: "10pt", color: "#444", marginTop: "2px" }}>
              Trip Approval Request
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: "8pt", color: "#666" }}>
            <div style={{ fontWeight: 600, fontSize: "10pt", color: "#111" }}>{summary.tripName}</div>
            <div style={{ marginTop: "4px" }}>{t.cardPrintableReport.printDateLabel} {printDate}</div>
            <div>{t.cardPrintableReport.creatorLabel} {summary.ownerName}</div>
          </div>
        </div>
      </div>

      {/* ── Trip Context ── */}
      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "16px", fontSize: "10pt" }}>
        <tbody>
          {trip?.destination && (
            <tr>
              <td style={{ width: "120px", padding: "3px 8px 3px 0", color: "#555", fontWeight: 600, verticalAlign: "top" }}>{t.cardPrintableReport.destinationLabel}</td>
              <td style={{ padding: "3px 0", verticalAlign: "top" }}>{localizeDestination(trip.destination, lang)}</td>
            </tr>
          )}
          {startDate && endDate && (
            <tr>
              <td style={{ padding: "3px 8px 3px 0", color: "#555", fontWeight: 600, verticalAlign: "top" }}>{t.cardPrintableReport.dateLabel}</td>
              <td style={{ padding: "3px 0", verticalAlign: "top" }}>
                {format(startDate, "dd/MM/yyyy")} – {format(endDate, "dd/MM/yyyy")}
                {totalDays != null && ` (${totalDays} ${t.common.days})`}
              </td>
            </tr>
          )}
          {participants.length > 0 && (
            <tr>
              <td style={{ padding: "3px 8px 3px 0", color: "#555", fontWeight: 600, verticalAlign: "top" }}>{t.cardPrintableReport.travelersLabel}</td>
              <td style={{ padding: "3px 0", verticalAlign: "top" }}>
                {participants.map((p, i) => (
                  <span key={i}>
                    {p.userName}
                    {p.levelNumber != null && (
                      <span style={{ marginLeft: "4px", fontSize: "8pt", background: "#eee", borderRadius: "3px", padding: "1px 5px", fontWeight: 700 }}>
                        P{p.levelNumber}
                      </span>
                    )}
                    {i < participants.length - 1 && ", "}
                  </span>
                ))}
              </td>
            </tr>
          )}
          {exchangeRates.length > 0 && (
            <tr>
              <td style={{ padding: "3px 8px 3px 0", color: "#555", fontWeight: 600, verticalAlign: "top" }}>{t.cardPrintableReport.exchangeRateLabel}</td>
              <td style={{ padding: "3px 0", verticalAlign: "top" }}>
                {exchangeRates.map((r, i) => (
                  <span key={r.currency}>
                    {r.currency}: {getCurrencySymbol(r.currency)}1 = ₭{fmtNum(r.rate)}
                    {i < exchangeRates.length - 1 && " · "}
                  </span>
                ))}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* ── Balance Summary Cards ── */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", marginBottom: "12px" }}>
        <div style={{ border: "1px solid #ccc", borderRadius: "4px", padding: "10px 12px" }}>
          <div style={{ fontSize: "8pt", color: "#666", marginBottom: "4px" }}>{t.cardPrintableReport.totalBudgetCard}</div>
          <div style={{ fontSize: "13pt", fontWeight: 700 }}>{fmtMoney(summary.totalBudget)}</div>
        </div>
        <div style={{ border: "1px solid #ccc", borderRadius: "4px", padding: "10px 12px" }}>
          <div style={{ fontSize: "8pt", color: "#666", marginBottom: "4px" }}>{t.cardPrintableReport.totalSpentCard}</div>
          <div style={{ fontSize: "13pt", fontWeight: 700 }}>{fmtMoney(summary.totalSpent)}</div>
        </div>
        <div style={{ border: "1px solid #333", borderRadius: "4px", padding: "10px 12px", background: "#f9f9f9" }}>
          <div style={{ fontSize: "8pt", color: "#666", marginBottom: "4px" }}>{t.status.balanceType[summary.balanceType] ?? t.status.balanceType.EVEN}</div>
          <div style={{ fontSize: "13pt", fontWeight: 700 }}>{fmtMoney(Math.abs(summary.balance))}</div>
        </div>
      </div>

      {/* ── Advance Cash Summary ── */}
      {(summary.totalAdvanceLak != null || summary.advanceAmountLak != null) && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px", marginBottom: "20px" }}>
          <div style={{ border: "1px solid #ccc", borderRadius: "4px", padding: "10px 12px" }}>
            <div style={{ fontSize: "8pt", color: "#666", marginBottom: "4px" }}>{t.cardPrintableReport.totalAdvanceCard}</div>
            <div style={{ fontSize: "13pt", fontWeight: 700 }}>
              {fmtMoney(summary.totalAdvanceLak ?? summary.advanceAmountLak ?? 0)}
            </div>
          </div>
          <div style={{ border: "1px solid #ccc", borderRadius: "4px", padding: "10px 12px" }}>
            <div style={{ fontSize: "8pt", color: "#666", marginBottom: "4px" }}>{t.cardPrintableReport.spentVsAdvanceCard}</div>
            <div style={{ fontSize: "13pt", fontWeight: 700 }}>{fmtMoney(summary.totalSpent)}</div>
          </div>
          <div style={{ border: "1px solid #333", borderRadius: "4px", padding: "10px 12px", background: "#f9f9f9" }}>
            <div style={{ fontSize: "8pt", color: "#666", marginBottom: "4px" }}>{t.cardPrintableReport.advanceRemainingCard}</div>
            {(() => {
              const advanceRemaining =
                summary.remainingAdvanceLak ??
                ((summary.totalAdvanceLak ?? summary.advanceAmountLak ?? 0) - summary.totalSpent);
              return (
                <div style={{
                  fontSize: "13pt",
                  fontWeight: 700,
                  color: advanceRemaining < 0 ? "#c00" : "#111",
                }}>
                  {fmtMoney(advanceRemaining)}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Advance Cash Disbursement Detail ── */}
      {(summary.advanceCashRecords ?? []).length > 0 && (() => {
        const records = summary.advanceCashRecords ?? [];
        const showBreakdown = records.length >= 2;

        const currencyGroups = records.reduce<Record<string, { amount: number; amountLak: number }>>((acc, rec) => {
          if (!acc[rec.currency]) acc[rec.currency] = { amount: 0, amountLak: 0 };
          acc[rec.currency].amount += rec.amount;
          acc[rec.currency].amountLak += rec.amountLak;
          return acc;
        }, {});
        const currencyEntries = Object.entries(currencyGroups).sort(([a], [b]) => {
          if (a === "LAK") return 1;
          if (b === "LAK") return -1;
          return a.localeCompare(b);
        });
        const hasCurrencyBreakdown = showBreakdown && currencyEntries.length >= 2;

        return (
          <>
            <h2 style={{ fontSize: "12pt", fontWeight: 700, margin: "0 0 6px 0", borderBottom: "1px solid #ccc", paddingBottom: "4px" }}>
              {t.cardPrintableReport.advanceDisbHeading}
            </h2>
            <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "20px", fontSize: "10pt" }}>
              <thead>
                <tr style={{ background: "#f0f0f0" }}>
                  <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "left", fontWeight: 700 }}>{t.cardPrintableReport.dateLabel}</th>
                  <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "left", fontWeight: 700 }}>{t.cardPrintableReport.giverCol}</th>
                  <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>{t.cardPrintableReport.amountCol}</th>
                  <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>{t.cardPrintableReport.equalsCol}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec, i) => (
                  <tr key={rec.id} style={{ background: i % 2 === 0 ? "#fff" : "#fafafa" }}>
                    <td style={{ border: "1px solid #ccc", padding: "5px 10px", whiteSpace: "nowrap" }}>
                      {format(parseLocalDate(rec.givenAt), "dd/MM/yyyy")}
                    </td>
                    <td style={{ border: "1px solid #ccc", padding: "5px 10px" }}>
                      <div>{rec.givenByName ?? "—"}</div>
                      {rec.note && <div style={{ fontSize: "8pt", color: "#777" }}>{rec.note}</div>}
                    </td>
                    <td style={{ border: "1px solid #ccc", padding: "5px 10px", textAlign: "right", fontWeight: 700 }}>
                      {fmtOrig(rec.amount, rec.currency, getCurrencySymbol(rec.currency))}
                    </td>
                    <td style={{ border: "1px solid #ccc", padding: "5px 10px", textAlign: "right" }}>
                      {rec.currency !== "LAK" ? fmtMoney(rec.amountLak) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {hasCurrencyBreakdown && currencyEntries.map(([cur, totals]) => (
                  <tr key={cur} style={{ background: "#f5f5f5", fontStyle: "italic" }}>
                    <td colSpan={2} style={{ border: "1px solid #bbb", padding: "5px 10px", color: "#555" }}>
                      {t.cardPrintableReport.currencyTotal(cur)}
                    </td>
                    <td style={{ border: "1px solid #bbb", padding: "5px 10px", textAlign: "right", fontWeight: 600 }}>
                      {fmtOrig(totals.amount, cur, getCurrencySymbol(cur))}
                    </td>
                    <td style={{ border: "1px solid #bbb", padding: "5px 10px", textAlign: "right", color: "#555" }}>
                      {cur !== "LAK" ? fmtMoney(totals.amountLak) : "—"}
                    </td>
                  </tr>
                ))}
                <tr style={{ background: "#e8e8e8", fontWeight: 700 }}>
                  <td colSpan={3} style={{ border: "1px solid #bbb", padding: "6px 10px" }}>{t.cardPrintableReport.totalAdvanceFooter}</td>
                  <td style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right" }}>
                    {fmtMoney(summary.totalAdvanceLak ?? summary.advanceAmountLak ?? 0)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </>
        );
      })()}

      {/* ── Category Table ── */}
      <h2 style={{ fontSize: "12pt", fontWeight: 700, margin: "0 0 6px 0", borderBottom: "1px solid #ccc", paddingBottom: "4px" }}>
        {t.cardPrintableReport.categoryHeading}
      </h2>
      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "20px", fontSize: "10pt" }}>
        <thead>
          <tr style={{ background: "#f0f0f0" }}>
            <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "left", fontWeight: 700 }}>{t.cardPrintableReport.categoryCol}</th>
            <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>{t.cardPrintableReport.budgetCol}</th>
            <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>{t.cardPrintableReport.spentCol}</th>
            <th style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right", fontWeight: 700 }}>{t.cardPrintableReport.remainingCol}</th>
          </tr>
        </thead>
        <tbody>
          {summary.categories.map((c, i) => {
            const sym = getCurrencySymbol(c.currency);
            const hasFx = c.currency !== "LAK";
            return (
              <tr key={c.id} style={{ background: i % 2 === 0 ? "#fff" : "#fafafa" }}>
                <td style={{ border: "1px solid #ccc", padding: "5px 10px" }}>{c.categoryName}</td>
                <td style={{ border: "1px solid #ccc", padding: "5px 10px", textAlign: "right" }}>
                  {hasFx ? (
                    <>
                      <div style={{ fontWeight: 700 }}>{fmtOrig(c.allocatedAmount, c.currency, sym)}</div>
                      <div style={{ fontSize: "8pt", color: "#777" }}>= {fmtMoney(c.allocatedAmountLak)}</div>
                    </>
                  ) : fmtMoney(c.allocatedAmountLak)}
                </td>
                <td style={{ border: "1px solid #ccc", padding: "5px 10px", textAlign: "right" }}>{fmtMoney(c.spentAmount)}</td>
                <td style={{ border: "1px solid #ccc", padding: "5px 10px", textAlign: "right" }}>{fmtMoney(c.remaining)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {categoryMultiCurrency && categoryCurrencySubtotals.map((sub) => {
            const isLak = sub.currency === "LAK";
            const sym = getCurrencySymbol(sub.currency);
            const cell = (orig: number, lak: number) =>
              isLak ? fmtMoney(lak) : (
                <>
                  <div style={{ fontWeight: 700 }}>{fmtOrig(orig, sub.currency, sym)}</div>
                  <div style={{ fontSize: "8pt", color: "#777" }}>= {fmtMoney(lak)}</div>
                </>
              );
            return (
              <tr key={sub.currency} style={{ background: "#f5f5f5", fontStyle: "italic" }}>
                <td style={{ border: "1px solid #bbb", padding: "5px 10px", color: "#555" }}>{t.cardPrintableReport.currencyTotal(sub.currency)}</td>
                <td style={{ border: "1px solid #bbb", padding: "5px 10px", textAlign: "right" }}>{cell(sub.budgetOrig, sub.budgetLak)}</td>
                <td style={{ border: "1px solid #bbb", padding: "5px 10px", textAlign: "right" }}>{cell(sub.spentOrig, sub.spentLak)}</td>
                <td style={{ border: "1px solid #bbb", padding: "5px 10px", textAlign: "right" }}>{cell(sub.remainingOrig, sub.remainingLak)}</td>
              </tr>
            );
          })}
          <tr style={{ background: "#e8e8e8", fontWeight: 700 }}>
            <td style={{ border: "1px solid #bbb", padding: "6px 10px" }}>{t.cardPrintableReport.grandTotal}</td>
            <td style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right" }}>{fmtMoney(grandBudget)}</td>
            <td style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right" }}>{fmtMoney(grandSpent)}</td>
            <td style={{ border: "1px solid #bbb", padding: "6px 10px", textAlign: "right" }}>{fmtMoney(grandRemaining)}</td>
          </tr>
        </tfoot>
      </table>

      {/* ── Expense Detail by Day ── */}
      {summary.days.length > 0 && (
        <>
          <h2 style={{ fontSize: "12pt", fontWeight: 700, margin: "0 0 6px 0", borderBottom: "1px solid #ccc", paddingBottom: "4px" }}>
            {t.cardPrintableReport.expenseDetailHeading}
          </h2>
          {summary.days.map((day) => (
            <div key={day.dayNumber} style={{ marginBottom: "14px", pageBreakInside: "avoid" }}>
              <div style={{ fontWeight: 700, fontSize: "10pt", borderBottom: "1px solid #ddd", paddingBottom: "3px", marginBottom: "4px", color: "#333" }}>
                {t.cardPrintableReport.dayLabel} {day.dayNumber} — {format(parseLocalDate(day.date), "dd/MM/yyyy")} &nbsp;·&nbsp; {t.cardPrintableReport.totalWord} {fmtMoney(day.totalLak)}
              </div>
              {day.expenses.map((exp) => (
                <div
                  key={exp.id}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", padding: "4px 0", borderBottom: "1px dashed #e0e0e0", pageBreakInside: "avoid" }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 500 }}>
                      {exp.description || "—"}
                      {exp.isNoBill && <span style={{ marginLeft: "6px", fontSize: "8pt", color: "#888" }}>{t.cardPrintableReport.noBill}</span>}
                    </div>
                    <div style={{ fontSize: "9pt", color: "#666" }}>
                      {categoryLabel(exp.categoryId, exp.categoryName, lang)} · {exp.amountPaid} {exp.currency}
                      {exp.currency !== "LAK" && ` (${t.cardPrintableReport.rate} ${exp.exchangeRate})`}
                    </div>
                    {displayNote(exp.remark) && (
                      <div style={{ fontSize: "9pt", fontStyle: "italic", color: "#777" }}>
                        {t.cardPrintableReport.noteLabel} {displayNote(exp.remark)}
                      </div>
                    )}
                    {exp.attachments?.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "4px" }}>
                        {exp.attachments.map((a) =>
                          a.fileType?.startsWith("image/") ? (
                            <div key={a.id} style={{ width: "32px", height: "32px", border: "1px solid #ccc", overflow: "hidden", flexShrink: 0 }}>
                              <img
                                src={storageUrl(a.fileUrl)}
                                alt={t.cardPrintableReport.receiptAlt}
                                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                              />
                            </div>
                          ) : (
                            <div
                              key={a.id}
                              style={{ width: "32px", height: "32px", border: "1px solid #ccc", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                            >
                              <Receipt style={{ width: "16px", height: "16px", color: "#999" }} />
                            </div>
                          ),
                        )}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: "right", whiteSpace: "nowrap", flexShrink: 0 }}>
                    {exp.currency !== "LAK" ? (
                      <>
                        <div style={{ fontWeight: 700, fontSize: "10pt" }}>
                          {fmtOrig(exp.amountPaid, exp.currency, getCurrencySymbol(exp.currency))}
                        </div>
                        <div style={{ fontSize: "8pt", color: "#777" }}>= {fmtMoney(exp.amountLak)}</div>
                      </>
                    ) : (
                      <div style={{ fontWeight: 700, fontSize: "10pt" }}>{fmtMoney(exp.amountLak)}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </>
      )}

      {/* ── Signature Block ── */}
      <div style={{ marginTop: "40px", paddingTop: "16px", borderTop: "1px solid #ccc" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "24px", fontSize: "10pt" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderTop: "1.5px solid #111", paddingTop: "6px", marginTop: "48px" }}>
              <div style={{ fontWeight: 600 }}>{t.cardPrintableReport.signRequested}</div>
              <div style={{ fontSize: "8pt", color: "#666" }}>Requested By</div>
            </div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderTop: "1.5px solid #111", paddingTop: "6px", marginTop: "48px" }}>
              <div style={{ fontWeight: 600 }}>{t.cardPrintableReport.signChecked}</div>
              <div style={{ fontSize: "8pt", color: "#666" }}>Checked By</div>
            </div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ borderTop: "1.5px solid #111", paddingTop: "6px", marginTop: "48px" }}>
              <div style={{ fontWeight: 600 }}>{t.cardPrintableReport.signApproved}</div>
              <div style={{ fontSize: "8pt", color: "#666" }}>Approved By</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
