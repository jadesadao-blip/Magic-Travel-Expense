import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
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
  advanceCashRecordsTable,
} from "@workspace/db";
import { eq, asc, and, isNull, gte, lte, inArray } from "drizzle-orm";
import { spentByCategories } from "./tripData";
import { buildTripReportModel } from "./reportModel";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Noto Sans Lao supports both Latin and Lao Unicode characters, replacing
// Helvetica (Latin-1 only) for all regular-weight text rendering.
const NOTO_SANS_LAO_PATH = path.join(__dirname, "../fonts/NotoSansLao-VF.ttf");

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

function drawText(ctx: DrawCtx, text: string, x: number, opts: {
  size?: number;
  font?: PDFFont;
  color?: ReturnType<typeof rgb>;
} = {}): void {
  const size = opts.size ?? 10;
  const font = opts.font ?? ctx.font;
  const color = opts.color ?? rgb(0, 0, 0);
  ctx.page.drawText(text ?? "", { x, y: ctx.y, size, font, color });
}

function drawLine(ctx: DrawCtx, x1: number, y: number, x2: number, color = rgb(0.7, 0.7, 0.7)): void {
  ctx.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.5, color });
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
    font: ctx.font,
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

  const [categories, expenses, _exchangeLogs, statusHistory, settlementRows, advanceRows] =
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
      db.select({ rec: advanceCashRecordsTable, givenByName: usersTable.fullName })
        .from(advanceCashRecordsTable)
        .leftJoin(usersTable, eq(advanceCashRecordsTable.givenById, usersTable.id))
        .where(eq(advanceCashRecordsTable.tripId, tripId))
        .orderBy(asc(advanceCashRecordsTable.givenAt)),
    ]);

  const spentMap = await spentByCategories(tripId);
  // Shared report model — used for participants, per-currency advances, etc.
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
  // Helvetica Bold is used only for hardcoded English labels and section headers.
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  // Helvetica (and every @pdf-lib standard font) is WinAnsi-only and throws on
  // Lao code points. Any "bold" text that contains Lao must fall back to the
  // embedded Noto Sans Lao font (regular weight) so it renders instead of
  // crashing the whole export. Latin-only bold text keeps Helvetica Bold.
  const laoRe = /[\u0E80-\u0EFF]/;
  const boldFontFor = (t: string): PDFFont => (laoRe.test(t ?? "") ? regularFont : boldFont);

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
    font: regularFont,
    color: rgb(0.1, 0.1, 0.4),
  });
  ctx.y -= 22;
  drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH);
  ctx.y -= 14;

  // ── Section 1: Trip Summary ───────────────────────────────────────────────
  sectionHeader(ctx, "1. ສະຫຼຸບການເດີນທາງ");

  const totalBudget = categories.reduce((s, c) => s + c.allocatedAmount * (c.rateSnapshot ?? 1), 0);
  const totalSpent = expenses.reduce((s, e) => s + e.exp.amountLak, 0);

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

  const colW = COL_WIDTH / 4;
  const headers2 = ["Category", "Budget (LAK)", "Actual (LAK)", "Remaining"];
  ensureSpace(ctx, 16);
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.9, 0.92, 0.96) });
  headers2.forEach((h, i) => {
    ctx.page.drawText(h, { x: MARGIN + i * colW + 4, y: ctx.y - 11, size: 8, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
  });
  ctx.y -= 18;
  drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH);
  ctx.y -= 2;

  // FIX2: group duplicate category names into a single line so identical
  // categories (e.g. two "ອັດຕາກິນ" rows) are not listed separately.
  const catAgg = new Map<string, { budget: number; spent: number }>();
  for (const cat of categories) {
    const name = cat.categoryName ?? "";
    const budLak = cat.allocatedAmount * (cat.rateSnapshot ?? 1);
    const spent = spentMap.get(cat.id) ?? 0;
    const e = catAgg.get(name) ?? { budget: 0, spent: 0 };
    e.budget += budLak;
    e.spent += spent;
    catAgg.set(name, e);
  }
  for (const [name, agg] of catAgg) {
    ensureSpace(ctx, 13);
    const rem = agg.budget - agg.spent;
    const remColor = rem < 0 ? rgb(0.8, 0.1, 0.1) : rgb(0, 0, 0);
    const row2 = [name, fmt(agg.budget), fmt(agg.spent), fmt(rem)];
    row2.forEach((val, i) => {
      const color = i === 3 ? remColor : rgb(0, 0, 0);
      ctx.page.drawText(val, { x: MARGIN + i * colW + 4, y: ctx.y, size: 8, font: regularFont, color });
    });
    ctx.y -= 13;
    drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH, rgb(0.88, 0.88, 0.88));
    ctx.y -= 1;
  }

  // Totals row
  ensureSpace(ctx, 16);
  ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.9, 0.92, 0.96) });
  const totRow = ["TOTAL", fmt(totalBudget), fmt(totalSpent), fmt(totalBudget - totalSpent)];
  totRow.forEach((val, i) => {
    const color = i === 3 && totalBudget - totalSpent < 0 ? rgb(0.8, 0.1, 0.1) : rgb(0.1, 0.1, 0.1);
    ctx.page.drawText(val, { x: MARGIN + i * colW + 4, y: ctx.y - 11, size: 8, font: boldFont, color });
  });
  ctx.y -= 22;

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
      ensureSpace(ctx, 12);
      const showInDrawn =
        isAdvanceCashCat(catName) &&
        !!acDrawnCurrency &&
        acDrawnCurrency !== "LAK" &&
        exp.currency !== acDrawnCurrency &&
        acRate > 0;
      const dispAmount = showInDrawn ? exp.amountLak / acRate : exp.amountPaid;
      const dispCurrency = showInDrawn ? acDrawnCurrency : exp.currency;
      const dispRate = showInDrawn ? acRate : exp.exchangeRate;
      const vals = [
        (exp.description ?? "").substring(0, 20),
        (catName ?? "").substring(0, 14),
        fmtAmt(dispAmount, dispCurrency),
        dispCurrency,
        dispRate.toFixed(2),
        fmt(exp.amountLak),
      ];
      let xv = MARGIN + 2;
      vals.forEach((v, i) => {
        ctx.page.drawText(v, { x: xv, y: ctx.y, size: 7, font: regularFont, color: rgb(0, 0, 0) });
        xv += colW3[i];
      });
      ctx.y -= 12;
    }
    ctx.y -= 4;
  }

  if (expenses.length === 0) {
    ensureSpace(ctx, 14);
    drawText(ctx, "No expenses recorded.", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  }
  ctx.y -= 4;

  // ── Section 4: Advance & Settlement ──────────────────────────────────────
  sectionHeader(ctx, "4. ເງິນແຮ ແລະ ການສະສາງ");

  const totalAdvanceLak = advanceRows.reduce((s, r) => s + r.rec.amountLak, 0);
  const remainingAdvanceLak = totalAdvanceLak - totalSpent;

  ensureSpace(ctx, 14);
  labelValue(ctx, "Total Advance (LAK)", fmt(totalAdvanceLak), 0);
  labelValue(ctx, "Total Spent (LAK)", fmt(totalSpent), 1);
  ctx.y -= 14;

  ensureSpace(ctx, 14);
  labelValue(ctx, "Advance Remaining (LAK)", fmt(remainingAdvanceLak), 0);
  ctx.y -= 14;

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

  // FIX3: show advances grouped per currency (e.g. USD and CNY each with their
  // LAK equivalent) instead of one row per disbursement.
  if (model.advancesByCurrency.length > 0) {
    ctx.y -= 6;
    ensureSpace(ctx, 16);
    drawText(ctx, "ເງິນແຮ ຕາມສະກຸນເງິນ:", MARGIN + 4, { size: 9, font: ctx.font });
    ctx.y -= 14;

    const advColW = [120, 160, 160];   // currency, amount, LAK equiv
    const advHeaders = ["Currency", "Amount", "LAK Equiv."];
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.9, 0.92, 0.96) });
    let axh = MARGIN + 2;
    advHeaders.forEach((h, i) => {
      ctx.page.drawText(h, { x: axh, y: ctx.y - 11, size: 7, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
      axh += advColW[i];
    });
    ctx.y -= 18;
    drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH);
    ctx.y -= 2;

    for (const a of model.advancesByCurrency) {
      ensureSpace(ctx, 12);
      const vals = [
        a.currency,
        fmt(a.amount),
        a.currency !== "LAK" ? `${fmt(a.amountLak)} LAK` : "-",
      ];
      let axv = MARGIN + 2;
      vals.forEach((v, i) => {
        ctx.page.drawText(v, { x: axv, y: ctx.y, size: 7, font: regularFont, color: rgb(0, 0, 0) });
        axv += advColW[i];
      });
      ctx.y -= 12;
      drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH, rgb(0.88, 0.88, 0.88));
      ctx.y -= 1;
    }

    // Totals row
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.9, 0.92, 0.96) });
    ctx.page.drawText("TOTAL", { x: MARGIN + 2, y: ctx.y - 11, size: 7, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
    ctx.page.drawText(`${fmt(totalAdvanceLak)} LAK`, { x: MARGIN + 2 + advColW[0] + advColW[1], y: ctx.y - 11, size: 7, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
    ctx.y -= 22;
  }
  ctx.y -= 6;

  // ── Section VI: ສະສາງກຸ້ມແຮ (Multi-currency ledger) ──────────────────────────
  sectionHeader(ctx, "VI. ສະສາງກຸ້ມແຮ");

  if (model.multiCurrencyLedger.length === 0 || model.ledgerCurrencies.length === 0) {
    ensureSpace(ctx, 14);
    drawText(ctx, "ບໍ່ມີລາຍການ", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  } else {
    const nCurPdf = model.ledgerCurrencies.length;
    // Fixed columns: date + description take fixed widths; remaining split per currency (3 sub-cols each).
    const dateColW = 52;
    const descColW = 110;
    const fixedW = dateColW + descColW;
    const perCurW = Math.min(Math.floor((COL_WIDTH - fixedW) / nCurPdf), 130);
    const subColW = Math.floor(perCurW / 3);

    const fmtNum = (n: number, currency: string): string => {
      const noDecimals = ["LAK", "VND", "KRW", "JPY"].includes(currency);
      return n.toLocaleString("en-US", {
        minimumFractionDigits: noDecimals ? 0 : 2,
        maximumFractionDigits: noDecimals ? 0 : 2,
      });
    };

    // Single header row: ວັນທີ | ລາຍການ | [CCY ເຂົ້າ | CCY ອອກ | CCY ຍອດ] x N
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.18, 0.22, 0.35) });
    ctx.page.drawText("ວັນທີ", { x: MARGIN + 2, y: ctx.y - 11, size: 7, font: boldFontFor("ວັນທີ"), color: rgb(1, 1, 1) });
    ctx.page.drawText("ລາຍການ", { x: MARGIN + dateColW + 2, y: ctx.y - 11, size: 7, font: boldFontFor("ລາຍການ"), color: rgb(1, 1, 1) });
    model.ledgerCurrencies.forEach((c, i) => {
      const base = MARGIN + fixedW + i * perCurW;
      const labels = [`${c} ເຂົ້າ`, `${c} ອອກ`, `${c} ຍອດ`];
      labels.forEach((lbl, j) => {
        ctx.page.drawText(lbl, { x: base + j * subColW + 2, y: ctx.y - 11, size: 6, font: boldFontFor(lbl), color: rgb(1, 1, 1) });
      });
    });
    ctx.y -= 16;
    drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH);
    ctx.y -= 2;

    // Data rows
    for (const row of model.multiCurrencyLedger) {
      ensureSpace(ctx, 12);
      ctx.page.drawText(row.date, { x: MARGIN + 2, y: ctx.y, size: 6.5, font: regularFont, color: rgb(0, 0, 0) });
      const descTrunc = row.description.substring(0, 22);
      ctx.page.drawText(descTrunc, { x: MARGIN + dateColW + 2, y: ctx.y, size: 6.5, font: regularFont, color: rgb(0, 0, 0) });

      model.ledgerCurrencies.forEach((c, i) => {
        const delta = row.deltas[c] ?? 0;
        const inAmt = delta > 0 ? fmtNum(delta, c) : "";
        const outAmt = delta < 0 ? fmtNum(-delta, c) : "";
        const bal = fmtNum(row.snapshot[c] ?? 0, c);
        const base = MARGIN + fixedW + i * perCurW;
        if (inAmt) ctx.page.drawText(inAmt, { x: base + 2, y: ctx.y, size: 6, font: regularFont, color: rgb(0, 0.4, 0) });
        if (outAmt) ctx.page.drawText(outAmt, { x: base + subColW + 2, y: ctx.y, size: 6, font: regularFont, color: rgb(0.7, 0, 0) });
        ctx.page.drawText(bal, { x: base + subColW * 2 + 2, y: ctx.y, size: 6, font: regularFont, color: rgb(0, 0, 0) });
      });

      ctx.y -= 11;
      drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH, rgb(0.88, 0.88, 0.88));
      ctx.y -= 1;
    }

    // Summary row: ຍອດຄົງເຫຼືອ
    const lastRow = model.multiCurrencyLedger[model.multiCurrencyLedger.length - 1];
    ensureSpace(ctx, 14);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 12, width: COL_WIDTH, height: 13, color: rgb(0.9, 0.92, 0.96) });
    ctx.page.drawText("ຍອດຄົງເຫຼືອ", { x: MARGIN + dateColW + 2, y: ctx.y - 9, size: 7, font: boldFontFor("ຍອດຄົງເຫຼືອ"), color: rgb(0.1, 0.1, 0.1) });
    model.ledgerCurrencies.forEach((c, i) => {
      const bal = lastRow?.snapshot[c] ?? 0;
      const base = MARGIN + fixedW + i * perCurW + subColW * 2;
      ctx.page.drawText(fmtNum(bal, c), { x: base + 2, y: ctx.y - 9, size: 7, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
    });
    ctx.y -= 16;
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
      const line = `${ts}  ${h.fromStatus} -> ${h.toStatus}  by ${h.changedByName ?? ""}${h.note ? "  Note: " + (h.note ?? "").substring(0, 40) : ""}`;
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

  // ── Cover page ──────────────────────────────────────────────────────────────
  const cover = merged.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let cy = PAGE_HEIGHT - 220;
  cover.drawText("ລາຍງານການເດີນທາງ", {
    x: MARGIN,
    y: cy,
    size: 26,
    font: coverFont,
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
