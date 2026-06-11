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
import { eq, asc, and, isNull } from "drizzle-orm";
import { spentByCategories } from "./tripData";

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
  ctx.page.drawText("TRIP EXPENSE REPORT", {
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
  sectionHeader(ctx, "1. Trip Summary");

  const totalBudget = categories.reduce((s, c) => s + c.allocatedAmount * (c.rateSnapshot ?? 1), 0);
  const totalSpent = expenses.reduce((s, e) => s + e.exp.amountLak, 0);

  const summaryRows: [string, string, string, string][] = [
    ["Trip Name", trip.tripName ?? "", "Status", trip.status],
    ["Owner", ownerName ?? "", "Destination", trip.destination ?? ""],
    ["Project Code", trip.projectCode ?? "AIDC", "Base Currency", trip.baseCurrency],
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
  sectionHeader(ctx, "2. Budget vs Actual");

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

  for (const cat of categories) {
    ensureSpace(ctx, 13);
    const budLak = cat.allocatedAmount * (cat.rateSnapshot ?? 1);
    const spent = spentMap.get(cat.id) ?? 0;
    const rem = budLak - spent;
    const remColor = rem < 0 ? rgb(0.8, 0.1, 0.1) : rgb(0, 0, 0);
    const row2 = [cat.categoryName ?? "", fmt(budLak), fmt(spent), fmt(rem)];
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
  sectionHeader(ctx, "3. Expense Timeline");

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
      const vals = [
        (exp.description ?? "").substring(0, 20),
        (catName ?? "").substring(0, 14),
        fmt(exp.amountPaid),
        exp.currency,
        exp.exchangeRate.toFixed(2),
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
  sectionHeader(ctx, "4. Advance & Settlement");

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

  if (advanceRows.length > 0) {
    ctx.y -= 6;
    ensureSpace(ctx, 16);
    drawText(ctx, "Advance Cash Disbursements:", MARGIN + 4, { size: 9, font: ctx.bold });
    ctx.y -= 14;

    // Table header
    const advColW = [80, 120, 90, 90, 80];   // date, given-by, amount, LAK equiv, note
    const advHeaders = ["Date", "Given By", "Amount", "LAK Equiv.", "Note"];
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

    for (const { rec, givenByName } of advanceRows) {
      ensureSpace(ctx, 12);
      const origAmt = `${fmt(rec.amount)} ${rec.currency}`;
      const lakEquiv = rec.currency !== "LAK" ? `${fmt(rec.amountLak)} LAK` : "-";
      const vals = [
        fmtDate(rec.givenAt),
        (givenByName ?? "").substring(0, 18),
        origAmt,
        lakEquiv,
        (rec.note ?? "").substring(0, 20),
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
    ctx.page.drawText(`${fmt(totalAdvanceLak)} LAK`, { x: MARGIN + 2 + advColW[0] + advColW[1] + advColW[2], y: ctx.y - 11, size: 7, font: boldFont, color: rgb(0.1, 0.1, 0.1) });
    ctx.y -= 22;
  }
  ctx.y -= 6;

  // ── Section 5: Status History ─────────────────────────────────────────────
  sectionHeader(ctx, "5. Status History");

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
