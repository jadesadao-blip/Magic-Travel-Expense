import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  exchangeLogsTable,
  tripStatusHistoryTable,
  tripSettlementsTable,
} from "@workspace/db";
import { eq, asc, and, isNull, gte, lte, inArray } from "drizzle-orm";
import { buildTripReportModel, buildPlanTable, currencySlot } from "./reportModel";
import { fetchTripReceiptImages } from "./receiptImages";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Noto Sans Lao supports both Latin and Lao Unicode characters, replacing
// Helvetica (Latin-1 only) for all regular-weight text rendering.
const NOTO_SANS_LAO_PATH = path.join(__dirname, "../fonts/NotoSansLao-VF.ttf");
// Static bold weight — used for all bold text (headings, labels, totals) so
// Lao text renders truly bold instead of falling back to regular weight.
const NOTO_SANS_LAO_BOLD_PATH = path.join(__dirname, "../fonts/NotoSansLao-Bold.ttf");

function fmt(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "-";
  const s = typeof d === "string" ? d : d.toISOString().split("T")[0];
  return s;
}

// ── Drawing primitives ────────────────────────────────────────────────────────

const PAGE_WIDTH = 595.28;   // A4
const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const COL_WIDTH = PAGE_WIDTH - MARGIN * 2;

type DrawCtx = {
  page: PDFPage;
  font: PDFFont;
  bold: PDFFont;
  y: number;
  doc: PDFDocument;
  pages: PDFPage[];
};

function ensureSpace(ctx: DrawCtx, needed: number): void {
  if (ctx.y - needed < MARGIN) {
    const page = ctx.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    ctx.pages.push(page);
    ctx.page = page;
    ctx.y = PAGE_HEIGHT - MARGIN;
  }
}

// Both embedded fonts (Noto Sans Lao regular + bold) cover Basic Latin AND the
// Lao Unicode block, so bold Lao headings/labels render truly bold and no
// WinAnsi fallback is needed. (Previously bold text used HelveticaBold, which
// throws on Lao code points and forced a regular-weight fallback.)
function drawText(ctx: DrawCtx, text: string, x: number, opts: {
  size?: number;
  font?: PDFFont;
  color?: ReturnType<typeof rgb>;
} = {}): void {
  const size = opts.size ?? 10;
  const str = text ?? "";
  const font = opts.font ?? ctx.font;
  const color = opts.color ?? rgb(0, 0, 0);
  ctx.page.drawText(str, { x, y: ctx.y, size, font, color });
}

function drawLine(ctx: DrawCtx, x1: number, y: number, x2: number, color = rgb(0.7, 0.7, 0.7)): void {
  ctx.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.5, color });
}

/**
 * Wrap `text` into lines no wider than `maxWidth` at `size`. Prefers breaking
 * at spaces, but falls back to per-character breaks because Lao script has no
 * inter-word spaces — this replaces the old `.substring(0, N)` truncation that
 * cut Lao descriptions mid-word.
 */
function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const str = (text ?? "").replace(/\s+/g, " ").trim();
  if (!str) return [""];
  const lines: string[] = [];
  let current = "";
  for (const ch of str) {
    const candidate = current + ch;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }
    // Overflow: try to break at the last space within the current line.
    const lastSpace = current.lastIndexOf(" ");
    if (lastSpace > 0) {
      lines.push(current.slice(0, lastSpace));
      current = current.slice(lastSpace + 1) + ch;
    } else {
      lines.push(current);
      current = ch;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function sectionHeader(ctx: DrawCtx, title: string): void {
  ensureSpace(ctx, 30);
  ctx.page.drawRectangle({
    x: MARGIN,
    y: ctx.y - 16,
    width: COL_WIDTH,
    height: 18,
    color: rgb(0.18, 0.22, 0.35),
  });
  ctx.page.drawText(title, {
    x: MARGIN + 6,
    y: ctx.y - 12,
    size: 10,
    font: ctx.bold,
    color: rgb(1, 1, 1),
  });
  ctx.y -= 26;
}

function labelValue(ctx: DrawCtx, label: string, value: string, col = 0): void {
  const x = MARGIN + col * (COL_WIDTH / 2);
  drawText(ctx, label + ":", x, { font: ctx.bold, size: 9 });
  drawText(ctx, value, x + 100, { size: 9 });
}

// ── Main export function ──────────────────────────────────────────────────────

export async function buildTripPdf(tripId: number): Promise<Uint8Array> {
  // ── Fetch all data ────────────────────────────────────────────────────────
  const [tripRow] = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(eq(tripsTable.id, tripId));

  if (!tripRow) throw new Error("Trip not found");
  const { trip, ownerName } = tripRow;

  const [categories, expenses, _exchangeLogs, statusHistory, settlementRows] =
    await Promise.all([
      db.select().from(budgetCategoriesTable).where(eq(budgetCategoriesTable.tripId, tripId)).orderBy(asc(budgetCategoriesTable.id)),
      db.select({ exp: dailyExpensesTable, catName: budgetCategoriesTable.categoryName })
        .from(dailyExpensesTable)
        .leftJoin(budgetCategoriesTable, eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id))
        .where(and(eq(dailyExpensesTable.tripId, tripId), isNull(dailyExpensesTable.deletedAt)))
        .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id)),
      db.select().from(exchangeLogsTable).where(eq(exchangeLogsTable.tripId, tripId)).orderBy(asc(exchangeLogsTable.exchangeDate)),
      db.select().from(tripStatusHistoryTable).where(eq(tripStatusHistoryTable.tripId, tripId)).orderBy(asc(tripStatusHistoryTable.createdAt)),
      db.select().from(tripSettlementsTable).where(eq(tripSettlementsTable.tripId, tripId)).limit(1),
    ]);

  // Shared report model — used for participants, reserve remaining, etc.
  const model = await buildTripReportModel(tripId);

  // ── Build PDF ─────────────────────────────────────────────────────────────
  const doc = await PDFDocument.create();
  // fontkit must be registered before embedding any custom (non-standard) font.
  doc.registerFontkit(fontkit);

  // Embed Noto Sans Lao (variable font) for all regular-weight text.
  // It covers Basic Latin + the Lao Unicode block so Lao trip names,
  // destinations, descriptions, category names and remarks all render correctly.
  const notoFontBytes = fs.readFileSync(NOTO_SANS_LAO_PATH);
  const regularFont = await doc.embedFont(notoFontBytes, { subset: true });
  // Noto Sans Lao Bold (static weight) covers Latin + Lao, so bold headings,
  // labels and totals render truly bold for both scripts (HelveticaBold is
  // WinAnsi-only and would throw on Lao code points).
  const notoBoldBytes = fs.readFileSync(NOTO_SANS_LAO_BOLD_PATH);
  const boldFont = await doc.embedFont(notoBoldBytes, { subset: true });

  const firstPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const pages: PDFPage[] = [firstPage];

  const ctx: DrawCtx = {
    page: firstPage,
    font: regularFont,
    bold: boldFont,
    y: PAGE_HEIGHT - MARGIN,
    doc,
    pages,
  };

  // ── Title ─────────────────────────────────────────────────────────────────
  ctx.page.drawText("ບົດລາຍງານຄ່າໃຊ້ຈ່າຍການເດີນທາງ", {
    x: MARGIN,
    y: ctx.y,
    size: 16,
    font: boldFont,
    color: rgb(0.1, 0.1, 0.4),
  });
  ctx.y -= 22;
  drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH);
  ctx.y -= 14;

  // ── Section 1: Trip Summary ───────────────────────────────────────────────
  sectionHeader(ctx, "1. ສະຫຼຸບການເດີນທາງ");

  // Same figures the Excel report shows (shared report model) — the PDF must
  // never recompute totals from its own queries or the two exports diverge.
  const totalBudget = model.totals.budgetLak;
  const totalSpent = model.totals.actualLak;

  const summaryRows: [string, string, string, string][] = [
    ["Trip Name", trip.tripName ?? "", "Status", trip.status],
    ["Owner", ownerName ?? "", "Destination", trip.destination ?? ""],
    ["Project Code", trip.projectCode ?? "-", "Base Currency", trip.baseCurrency],
    ["Start Date", fmtDate(trip.startDate), "End Date", fmtDate(trip.endDate)],
    ["Total Budget (LAK)", fmt(totalBudget), "Total Spent (LAK)", fmt(totalSpent)],
    ["Balance (LAK)", fmt(totalBudget - totalSpent), "", ""],
  ];

  for (const [l1, v1, l2, v2] of summaryRows) {
    ensureSpace(ctx, 14);
    labelValue(ctx, l1, v1, 0);
    labelValue(ctx, l2, v2, 1);
    ctx.y -= 14;
  }
  ctx.y -= 6;

  // ── Section 2: Budget vs Actual ───────────────────────────────────────────
  sectionHeader(ctx, "2. ງົບປະມານ ທຽບ ຄ່າໃຊ້ຈ່າຍຕົວຈິງ");

  // The PDF renders the exact same plan table (sections I–V, per-row currency
  // placement, per-currency grand totals) as the Excel plan sheet, built once
  // in reportModel.buildPlanTable — single source of truth for both exports.
  const planTable = buildPlanTable(model);
  const fcy = model.fcy;

  const fmtAmt2 = (n: number, currency: string): string =>
    ["LAK", "VND", "KRW", "JPY"].includes(currency)
      ? Math.round(n).toLocaleString("en-US")
      : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Columns: idx | content | budget | actual | remaining
  const colX2 = [MARGIN, MARGIN + 22, MARGIN + 275, MARGIN + 355, MARGIN + 435];
  const contentW = colX2[2] - colX2[1] - 6;
  const headers2 = ["#", "ເນື້ອໃນ", "ງົບປະມານ", "ຕົວຈິງ", "ຍັງເຫຼືອ"];
  ensureSpace(ctx, 16);
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.9, 0.92, 0.96) });
  headers2.forEach((h, i) => {
    ctx.page.drawText(h, { x: colX2[i] + 4, y: ctx.y - 11, size: 8, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
  });
  ctx.y -= 18;
  drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH);
  ctx.y -= 2;

  for (const section of planTable.sections) {
    // Section header band (I. …, II. …)
    ensureSpace(ctx, 15);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 11, width: COL_WIDTH, height: 14, color: rgb(0.91, 0.92, 0.96) });
    ctx.page.drawText(`${section.roman}. ${section.title}`, {
      x: MARGIN + 4, y: ctx.y - 8, size: 8, font: boldFont, color: rgb(0.1, 0.1, 0.35),
    });
    ctx.y -= 16;

    for (const r of section.rows) {
      const lines = wrapText(regularFont, r.content, 7, contentW);
      const rowH = Math.max(lines.length * 9, 11);
      ensureSpace(ctx, rowH + 2);
      ctx.page.drawText(String(r.idx), { x: colX2[0] + 4, y: ctx.y, size: 7, font: regularFont, color: rgb(0, 0, 0) });
      lines.forEach((ln, li) => {
        ctx.page.drawText(ln, { x: colX2[1] + 4, y: ctx.y - li * 9, size: 7, font: regularFont, color: rgb(0, 0, 0) });
      });
      // Mirror the Excel plan sheet exactly: currencySlot decides both the
      // displayed value and its currency (third currencies fall back to their
      // LAK equivalent) so row-level figures never diverge between formats.
      const bSlot = currencySlot(fcy, r.currency, r.budgetNative, r.budgetLak);
      const aSlot = currencySlot(fcy, r.currency, r.actualNative, r.actualLak);
      const rSlot = currencySlot(
        fcy,
        r.currency,
        r.budgetNative - r.actualNative,
        r.budgetLak - r.actualLak,
      );
      const slotLabel = (s: { offset: 0 | 1 | 2 }) => (s.offset === 0 ? "LAK" : s.offset === 1 ? fcy : "USD");
      const remaining = rSlot.value;
      const cells = [
        `${fmtAmt2(bSlot.value, slotLabel(bSlot))} ${slotLabel(bSlot)}`,
        `${fmtAmt2(aSlot.value, slotLabel(aSlot))} ${slotLabel(aSlot)}`,
        `${fmtAmt2(remaining, slotLabel(rSlot))} ${slotLabel(rSlot)}`,
      ];
      cells.forEach((val, i) => {
        const color = i === 2 && remaining < 0 ? rgb(0.8, 0.1, 0.1) : rgb(0, 0, 0);
        ctx.page.drawText(val, { x: colX2[2 + i] + 4, y: ctx.y, size: 7, font: regularFont, color });
      });
      ctx.y -= rowH;
      drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH, rgb(0.9, 0.9, 0.9));
      ctx.y -= 2;
    }
  }

  // Per-currency grand totals — identical to the Excel plan sheet's total row.
  const tot = planTable.totals;
  const totalCurrencies: { label: string; b: number; a: number; r: number }[] = [
    { label: "LAK", b: tot[0], a: tot[3], r: tot[6] },
    { label: fcy && fcy !== "LAK" && fcy !== "USD" ? fcy : "", b: tot[1], a: tot[4], r: tot[7] },
    { label: "USD", b: tot[2], a: tot[5], r: tot[8] },
  ];
  for (const t of totalCurrencies) {
    if (!t.label || (t.b === 0 && t.a === 0 && t.r === 0 && t.label !== "LAK")) continue;
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.9, 0.92, 0.96) });
    ctx.page.drawText(`ລວມ (${t.label})`, { x: colX2[1] + 4, y: ctx.y - 11, size: 8, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
    const vals = [t.b, t.a, t.r];
    vals.forEach((v, i) => {
      const color = i === 2 && v < 0 ? rgb(0.8, 0.1, 0.1) : rgb(0.1, 0.1, 0.1);
      ctx.page.drawText(fmtAmt2(v, t.label), { x: colX2[2 + i] + 4, y: ctx.y - 11, size: 8, font: boldFont, color });
    });
    ctx.y -= 18;
  }
  ctx.y -= 4;

  // ── Section 3: Expense Timeline ───────────────────────────────────────────
  sectionHeader(ctx, "3. ລາຍການຄ່າໃຊ້ຈ່າຍ");

  // Advance-cash ("ເງິນແຮ") is drawn in one currency (e.g. USD) and then
  // exchanged into the local currency (e.g. VND) before being spent. The user
  // wants those expenses expressed in the DRAWN currency, not the spent one.
  // Derive the drawn currency from the advance-cash budget category and convert
  // each such foreign-currency expense back via its LAK value.
  const isAdvanceCashCat = (name: string | null | undefined): boolean =>
    !!name && (name === "ເງິນແຮ" || /^V[.\s]/.test(name) || name.includes("ເງິນແຮ"));
  const acDrawnCurrency = categories.find((c) => isAdvanceCashCat(c.categoryName))?.currency ?? "";
  const acRate = acDrawnCurrency ? model.convert.rateOf(acDrawnCurrency) : 0;
  const fmtAmt = (n: number, currency: string): string =>
    ["LAK", "VND", "KRW", "JPY"].includes(currency)
      ? n.toLocaleString("en-US", { maximumFractionDigits: 0 })
      : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Group by date
  const byDate = new Map<string, typeof expenses>();
  for (const e of expenses) {
    const d = e.exp.expenseDate;
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d)!.push(e);
  }

  const colW3 = [120, 100, 70, 70, 60, 90];  // desc, category, amount, currency, rate, lak
  const headers3 = ["Description", "Category", "Amount", "Currency", "Rate", "LAK"];

  for (const [date, dayExps] of Array.from(byDate.entries()).sort()) {
    ensureSpace(ctx, 18);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.95, 0.95, 0.98) });
    const dayTotal = dayExps.reduce((s, e) => s + e.exp.amountLak, 0);
    ctx.page.drawText(`Date: ${date}    Daily Total: ${fmt(dayTotal)} LAK`, {
      x: MARGIN + 4, y: ctx.y - 11, size: 8, font: boldFont, color: rgb(0.1, 0.1, 0.4),
    });
    ctx.y -= 18;

    // Column headers
    ensureSpace(ctx, 14);
    let x3 = MARGIN + 2;
    headers3.forEach((h, i) => {
      ctx.page.drawText(h, { x: x3, y: ctx.y, size: 7, font: boldFont, color: rgb(0.3, 0.3, 0.3) });
      x3 += colW3[i];
    });
    ctx.y -= 12;

    for (const { exp, catName } of dayExps) {
      const showInDrawn =
        isAdvanceCashCat(catName) &&
        !!acDrawnCurrency &&
        acDrawnCurrency !== "LAK" &&
        exp.currency !== acDrawnCurrency &&
        acRate > 0;
      const dispAmount = showInDrawn ? exp.amountLak / acRate : exp.amountPaid;
      const dispCurrency = showInDrawn ? acDrawnCurrency : exp.currency;
      const dispRate = showInDrawn ? acRate : exp.exchangeRate;
      // Wrap the description and category instead of truncating them —
      // substring cuts destroyed Lao text mid-syllable.
      const descLines = wrapText(regularFont, exp.description ?? "", 7, colW3[0] - 6);
      const catLines = wrapText(regularFont, catName ?? "", 7, colW3[1] - 6);
      const rowH = Math.max(descLines.length, catLines.length) * 10 + 2;
      ensureSpace(ctx, rowH);
      const cols: string[][] = [
        descLines,
        catLines,
        [fmtAmt(dispAmount, dispCurrency)],
        [dispCurrency],
        [dispRate.toFixed(2)],
        [fmt(exp.amountLak)],
      ];
      let xv = MARGIN + 2;
      cols.forEach((cellLines, i) => {
        cellLines.forEach((v, li) => {
          ctx.page.drawText(v, { x: xv, y: ctx.y - li * 10, size: 7, font: regularFont, color: rgb(0, 0, 0) });
        });
        xv += colW3[i];
      });
      ctx.y -= rowH;
    }
    ctx.y -= 4;
  }

  if (expenses.length === 0) {
    ensureSpace(ctx, 14);
    drawText(ctx, "No expenses recorded.", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  }
  ctx.y -= 4;

  // ── Section 4: Reserve Remaining & Settlement ────────────────────────────
  sectionHeader(ctx, "4. ເງິນແຮ ແລະ ການສະສາງ");

  const reserve = model.reserveRemaining;
  if (reserve) {
    // One advance/spent/return block per currency the reserve was actually
    // disbursed in (mirrors the Excel plan sheet).
    const lines =
      reserve.byCurrency.length > 0
        ? reserve.byCurrency
        : [
            {
              currency: "LAK",
              budget: reserve.budgetLak,
              spent: reserve.spentLak,
              remaining: reserve.remainingLak,
              budgetLak: reserve.budgetLak,
              spentLak: reserve.spentLak,
              remainingLak: reserve.remainingLak,
            },
          ];
    for (const line of lines) {
      ensureSpace(ctx, 14);
      labelValue(ctx, `Reserve Budget (${line.currency})`, fmt(line.budget), 0);
      labelValue(ctx, `Reserve Spent (${line.currency})`, fmt(line.spent), 1);
      ctx.y -= 14;

      // Positive remaining = cash to return (ສົ່ງຄືນ); negative = shortfall (ເງິນບໍ່ພໍ).
      const isShortfall = line.remaining < 0;
      ensureSpace(ctx, 14);
      labelValue(
        ctx,
        isShortfall
          ? `ເງິນບໍ່ພໍ (${line.currency})`
          : `ສົ່ງຄືນ (${line.currency})`,
        fmt(Math.abs(line.remaining)),
        0,
      );
      ctx.y -= 14;
    }
  } else {
    ensureSpace(ctx, 14);
    drawText(ctx, "No reserve category.", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  }

  const settlement = settlementRows[0] ?? null;
  if (settlement) {
    ensureSpace(ctx, 14);
    labelValue(ctx, "Settlement Amount (LAK)", fmt(settlement.settlementAmount), 0);
    labelValue(ctx, "Payment Method", settlement.paymentMethod, 1);
    ctx.y -= 14;
    if (settlement.bankReference) {
      ensureSpace(ctx, 14);
      labelValue(ctx, "Bank Reference", settlement.bankReference, 0);
      ctx.y -= 14;
    }
    if (settlement.paymentNote) {
      ensureSpace(ctx, 14);
      labelValue(ctx, "Payment Note", settlement.paymentNote ?? "", 0);
      ctx.y -= 14;
    }
  } else {
    ensureSpace(ctx, 14);
    drawText(ctx, "No settlement record yet.", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  }
  ctx.y -= 6;

  // ── Section 5: Status History ─────────────────────────────────────────────
  sectionHeader(ctx, "5. ປະຫວັດສະຖານະ");

  if (statusHistory.length === 0) {
    ensureSpace(ctx, 14);
    drawText(ctx, "No status history available.", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  } else {
    for (const h of statusHistory) {
      ensureSpace(ctx, 13);
      const ts = h.createdAt instanceof Date
        ? h.createdAt.toISOString().replace("T", " ").substring(0, 16)
        : String(h.createdAt).substring(0, 16);
      const line = `${ts}  ${h.fromStatus} -> ${h.toStatus}  by ${h.changedByName ?? ""}${h.note ? "  Note: " + h.note : ""}`;
      drawText(ctx, line, MARGIN + 4, { size: 8 });
      ctx.y -= 13;
    }
  }

  // ── Section 6: Participants ───────────────────────────────────────────────
  // FIX4: list trip participants with their level, role and per-diem meal rate.
  sectionHeader(ctx, "6. ຜູ້ຮ່ວມເດີນທາງ");
  if (model.participants.length === 0) {
    ensureSpace(ctx, 14);
    drawText(ctx, "ບໍ່ມີຜູ້ຮ່ວມເດີນທາງ", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  } else {
    for (const p of model.participants) {
      ensureSpace(ctx, 13);
      const lvl = p.levelNumber > 0 ? `L${p.levelNumber}` : p.levelName || "-";
      const pres = p.levelNumber === 8 ? " (ປະທານ)" : "";
      const roleStr = p.role ? ` (${p.role})` : "";
      const rate = p.mealRateUsd > 0 ? `${p.mealRateUsd}$/ມື້` : "-";
      const line = `${p.fullName} — ${lvl}${pres}${roleStr} — ອັດຕາກິນ ${rate}`;
      drawText(ctx, line, MARGIN + 4, { size: 8 });
      ctx.y -= 13;
    }
  }
  ctx.y -= 6;

  // ── Section 7: Attached receipt images (appendix) ─────────────────────────
  // Best-effort: a storage outage or a single bad file must never block the
  // report download; failures are listed as skipped items instead.
  let receipts: Awaited<ReturnType<typeof fetchTripReceiptImages>> = { images: [], skipped: [] };
  try {
    receipts = await fetchTripReceiptImages(tripId);
  } catch {
    // Wholesale failure (e.g. storage unreachable) → appendix simply omitted.
  }

  if (receipts.images.length > 0 || receipts.skipped.length > 0) {
    sectionHeader(ctx, "7. ໃບບິນຄັດຕິດ");

    const MAX_IMG_W = COL_WIDTH;
    const MAX_IMG_H = 480;

    for (const [i, img] of receipts.images.entries()) {
      let embedded;
      try {
        embedded =
          img.extension === "png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
      } catch {
        receipts.skipped.push({
          attachmentId: img.attachmentId,
          expenseId: img.expenseId,
          description: img.description,
          reason: "ບໍ່ສາມາດຝັງຮູບໄດ້",
        });
        continue;
      }
      const scale = Math.min(MAX_IMG_W / embedded.width, MAX_IMG_H / embedded.height, 1);
      const w = embedded.width * scale;
      const h = embedded.height * scale;

      const amountStr =
        img.currency === "LAK"
          ? `${Math.round(img.amountLak).toLocaleString("en-US")} LAK`
          : `${img.amountPaid.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${img.currency}`;
      const labelLines = wrapText(boldFont, `${i + 1}. ${img.expenseDate} — ${img.description} — ${amountStr}`, 8, COL_WIDTH);
      // Label + image must fit together; break page if needed. Account for the
      // real wrapped-label height so long Lao labels never push the image
      // below the bottom margin.
      ensureSpace(ctx, labelLines.length * 11 + h + 15);
      for (const ln of labelLines) {
        ctx.page.drawText(ln, { x: MARGIN, y: ctx.y, size: 8, font: boldFont, color: rgb(0.1, 0.1, 0.35) });
        ctx.y -= 11;
      }
      ctx.y -= h + 2;
      ctx.page.drawImage(embedded, { x: MARGIN, y: ctx.y, width: w, height: h });
      ctx.y -= 12;
    }

    if (receipts.skipped.length > 0) {
      ensureSpace(ctx, 16);
      drawText(ctx, "ເອກະສານທີ່ບໍ່ສາມາດສະແດງໄດ້:", MARGIN, { size: 8, font: boldFont });
      ctx.y -= 12;
      for (const s of receipts.skipped) {
        const lines = wrapText(regularFont, `- ${s.description || `ລາຍການ #${s.expenseId}`}: ${s.reason}`, 8, COL_WIDTH);
        for (const ln of lines) {
          ensureSpace(ctx, 11);
          ctx.page.drawText(ln, { x: MARGIN + 4, y: ctx.y, size: 8, font: regularFont, color: rgb(0.4, 0.4, 0.4) });
          ctx.y -= 11;
        }
      }
      ctx.y -= 6;
    }
  }

  // ── Footer on all pages ───────────────────────────────────────────────────
  const allPages = doc.getPages();
  allPages.forEach((p, idx) => {
    p.drawText(`Page ${idx + 1} of ${allPages.length}  |  Generated ${new Date().toISOString().split("T")[0]}`, {
      x: MARGIN,
      y: 20,
      size: 7,
      font: regularFont,
      color: rgb(0.5, 0.5, 0.5),
    });
  });

  return doc.save();
}

export interface BatchPdfFilters {
  status?: string | string[];
  from?: string;
  to?: string;
}

export interface BatchPdfResult {
  bytes: Uint8Array;
  tripCount: number;
  tripIds: number[];
}

/**
 * Batch PDF export — merges each matching trip's single-trip PDF (built by
 * buildTripPdf) into one document. A cover page (Lao title, selected date range
 * and total trip count) is prepended, and each trip's report starts on a new
 * page because every single-trip PDF begins on its own first page.
 */
export async function buildBatchPdf(
  filters: BatchPdfFilters = {},
): Promise<BatchPdfResult> {
  const { status, from, to } = filters;

  const conditions = [];
  if (status) {
    const statuses = Array.isArray(status) ? status : [status];
    conditions.push(inArray(tripsTable.status, statuses));
  }
  if (from) conditions.push(gte(tripsTable.startDate, from));
  if (to) conditions.push(lte(tripsTable.endDate, to));

  // Same ordering as the batch Excel builder (start date, then id).
  const tripRows = await db
    .select({ id: tripsTable.id })
    .from(tripsTable)
    .where(conditions.length ? and(...(conditions as [ReturnType<typeof eq>, ...ReturnType<typeof eq>[]])) : undefined)
    .orderBy(asc(tripsTable.startDate), asc(tripsTable.id));

  const tripIds = tripRows.map((t) => t.id);

  const merged = await PDFDocument.create();
  merged.registerFontkit(fontkit);
  const notoFontBytes = fs.readFileSync(NOTO_SANS_LAO_PATH);
  const coverFont = await merged.embedFont(notoFontBytes, { subset: true });
  const coverBoldBytes = fs.readFileSync(NOTO_SANS_LAO_BOLD_PATH);
  const coverBoldFont = await merged.embedFont(coverBoldBytes, { subset: true });

  // ── Cover page ──────────────────────────────────────────────────────────────
  const cover = merged.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let cy = PAGE_HEIGHT - 220;
  cover.drawText("ລາຍງານການເດີນທາງ", {
    x: MARGIN,
    y: cy,
    size: 26,
    font: coverBoldFont,
    color: rgb(0.1, 0.1, 0.4),
  });
  cy -= 16;
  cover.drawLine({
    start: { x: MARGIN, y: cy },
    end: { x: MARGIN + COL_WIDTH, y: cy },
    thickness: 1,
    color: rgb(0.7, 0.7, 0.7),
  });
  cy -= 36;
  const rangeText = `ຊ່ວງວັນທີ: ${from ?? "ເລີ່ມຕົ້ນ"} – ${to ?? "ປັດຈຸບັນ"}`;
  cover.drawText(rangeText, { x: MARGIN, y: cy, size: 13, font: coverFont, color: rgb(0.2, 0.2, 0.2) });
  cy -= 24;
  cover.drawText(`ຈຳນວນການເດີນທາງ: ${tripIds.length}`, {
    x: MARGIN,
    y: cy,
    size: 13,
    font: coverFont,
    color: rgb(0.2, 0.2, 0.2),
  });
  cy -= 24;
  cover.drawText(`Generated ${new Date().toISOString().split("T")[0]}`, {
    x: MARGIN,
    y: cy,
    size: 10,
    font: coverFont,
    color: rgb(0.5, 0.5, 0.5),
  });

  // ── Append each trip's single-trip PDF (page break between trips) ────────────
  for (const id of tripIds) {
    const tripBytes = await buildTripPdf(id);
    const tripDoc = await PDFDocument.load(tripBytes);
    const copied = await merged.copyPages(tripDoc, tripDoc.getPageIndices());
    copied.forEach((p) => merged.addPage(p));
  }

  const bytes = await merged.save();
  return { bytes, tripCount: tripIds.length, tripIds };
}
