import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  db,
  tripsTable,
  tripStatusHistoryTable,
  tripSettlementsTable,
} from "@workspace/db";
import { eq, asc, and, gte, lte, inArray } from "drizzle-orm";
import { buildTripReportModel, buildPlanTable, buildCurrencySummary, currencySlot } from "./reportModel";
import { groupExpensesByDay } from "./expenseGrouping";
import { fetchTripReceiptImages } from "./receiptImages";
import { lakInWords } from "./laoNumber";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Phetsarath OT (official Lao government font) merged with the Latin glyph set
// of Noto Sans so it covers both Basic Latin AND the full Lao Unicode block —
// reports mix Lao text with English labels, digits and dashes, and the stock
// Phetsarath OT ships with NO Latin letters (tofu). Never swap in a raw
// Phetsarath file without verifying Latin coverage first.
const LAO_FONT_PATH = path.join(__dirname, "../fonts/PhetsarathOT-Regular.ttf");
// Static bold weight — used for all bold text (headings, labels, totals) so
// Lao text renders truly bold instead of falling back to regular weight.
const LAO_FONT_BOLD_PATH = path.join(__dirname, "../fonts/PhetsarathOT-Bold.ttf");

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

// ── Table cell metrics (7pt body text) ───────────────────────────────────────
// Lao stacked diacritics extend well above the ascender and below the baseline,
// so table rows need a real line pitch + baseline drop from the row top or the
// glyphs cross the horizontal separator lines. All three tables (budget plan,
// expense list, no-bill certificate) must share these metrics so borders always
// enclose their text.
const CELL_LINE_H = 11;  // vertical pitch between wrapped lines (was 9 → overlap)
const CELL_ASC = 9;      // first baseline sits this far below the row top
const CELL_DESC = 4;     // padding below the last baseline (descenders/low vowels)
const WRAP_SAFETY = 3;   // wrap early so measured Lao widths never exceed the column

/** Row height that fully encloses `lineCount` wrapped lines of 7pt Lao text. */
function cellRowHeight(lineCount: number): number {
  return CELL_ASC + Math.max(lineCount - 1, 0) * CELL_LINE_H + CELL_DESC;
}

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

// Both embedded fonts (Phetsarath OT regular + bold) cover Basic Latin AND the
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
  // Safety margin: widthOfTextAtSize slightly under-measures some Lao cluster
  // shapes (mark advances/kerning applied at render time), so wrap a touch
  // early or long Lao lines can spill past the column's right edge.
  const limit = Math.max(maxWidth - WRAP_SAFETY, 10);
  const lines: string[] = [];
  let current = "";
  for (const ch of str) {
    const candidate = current + ch;
    if (font.widthOfTextAtSize(candidate, size) <= limit) {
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

// Lao labels for trip status codes — mirrors the web app's TRIP_STATUS_CONFIG
// (artifacts/expense-tracker/src/lib/tripStatus.ts). Unknown codes fall back
// to the raw code so nothing is silently dropped.
const STATUS_LAO: Record<string, string> = {
  DRAFT: "ຮ່າງ",
  ACTIVE: "ກຳລັງເດີນທາງ",
  SUBMITTED: "ລໍຖ້າອະນຸມັດ",
  APPROVED: "ລໍຖ້າສະສາງ",
  CLEARED: "ສະສາງສຳເລັດ",
  REJECTED: "ຕ້ອງແກ້ໄຂ",
};

function statusLao(status: string | null | undefined): string {
  if (!status) return "";
  return STATUS_LAO[status] ?? status;
}

function formatHistoryTimestamp(value: Date | string | null | undefined): string {
  if (value == null) return "";
  return value instanceof Date
    ? value.toISOString().replace("T", " ").substring(0, 16)
    : String(value).substring(0, 16);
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
  const [statusHistory, settlementRows] = await Promise.all([
    db.select().from(tripStatusHistoryTable).where(eq(tripStatusHistoryTable.tripId, tripId)).orderBy(asc(tripStatusHistoryTable.createdAt)),
    db.select().from(tripSettlementsTable).where(eq(tripSettlementsTable.tripId, tripId)).limit(1),
  ]);

  // Shared report model — single source of truth for trip data, participants,
  // plan table, expense rows, no-bill rows and reserve remaining. The PDF must
  // render from the same model as the Excel export so the two never diverge.
  const model = await buildTripReportModel(tripId);
  const { trip, ownerName, company } = model;

  // ── Build PDF ─────────────────────────────────────────────────────────────
  const doc = await PDFDocument.create();
  // fontkit must be registered before embedding any custom (non-standard) font.
  doc.registerFontkit(fontkit);

  // Embed Phetsarath OT for all regular-weight text. It covers Basic Latin +
  // the Lao Unicode block so Lao trip names, destinations, descriptions,
  // category names and remarks all render correctly.
  const laoFontBytes = fs.readFileSync(LAO_FONT_PATH);
  const regularFont = await doc.embedFont(laoFontBytes, { subset: true });
  // Phetsarath OT Bold covers Latin + Lao, so bold headings, labels and totals
  // render truly bold for both scripts (HelveticaBold is WinAnsi-only and
  // would throw on Lao code points).
  const laoBoldBytes = fs.readFileSync(LAO_FONT_BOLD_PATH);
  const boldFont = await doc.embedFont(laoBoldBytes, { subset: true });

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

  // ── Company / government header (mirrors the Excel addCompanyHeader) ─────
  const centered = (text: string, size: number, font: PDFFont): void => {
    const w = font.widthOfTextAtSize(text, size);
    ctx.page.drawText(text, { x: MARGIN + (COL_WIDTH - w) / 2, y: ctx.y, size, font });
    ctx.y -= size + 4;
  };
  const rightAligned = (text: string, size: number, font: PDFFont): void => {
    const w = font.widthOfTextAtSize(text, size);
    ctx.page.drawText(text, { x: MARGIN + COL_WIDTH - w, y: ctx.y, size, font });
    ctx.y -= size + 3;
  };
  centered("ສາທາລະນະລັດ ປະຊາທິປະໄຕ ປະຊາຊົນລາວ", 11, boldFont);
  centered("ສັນຕິພາບ ເອກະລາດ ປະຊາທິປະໄຕ ເອກະພາບ ວັດທະນະຖາວອນ", 9, regularFont);
  centered("--------==== oOo ====--------", 9, regularFont);
  ctx.y -= 4;
  rightAligned(company.companyName, 9, boldFont);
  rightAligned(company.companyAddress, 8, regularFont);
  rightAligned(`ໂທ: ${company.companyPhone}   ແຟັກ: ${company.companyFax}`, 8, regularFont);
  ctx.y -= 6;

  // Project / task lines — same as the Excel plan sheet.
  drawText(ctx, `ໂຄງການ: ${model.projectCode || "-"}`, MARGIN, { font: boldFont, size: 9 });
  ctx.y -= 13;
  drawText(
    ctx,
    `ໜ້າວຽກ: ເດີນທາງ${model.destination || "-"} ໃນວັນທີ ${fmtDate(trip.startDate)} – ${fmtDate(trip.endDate)}`,
    MARGIN,
    { size: 9 },
  );
  ctx.y -= 16;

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

  // Plan table is built early because Section 1 reuses its per-currency grand
  // totals (single source of truth shared with the Excel plan sheet).
  const planTable = buildPlanTable(model);
  const fcy = model.fcy;

  const fmtAmt2 = (n: number, currency: string): string =>
    ["LAK", "VND", "KRW", "JPY"].includes(currency)
      ? Math.round(n).toLocaleString("en-US")
      : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const summaryRows: [string, string, string, string][] = [
    ["ຊື່ການເດີນທາງ", trip.tripName ?? "", "ສະຖານະ", trip.status],
    ["ເຈົ້າຂອງ", ownerName ?? "", "ຈຸດໝາຍປາຍທາງ", trip.destination ?? ""],
    ["ລະຫັດໂຄງການ", trip.projectCode ?? "-", "ສະກຸນເງິນຫຼັກ", trip.baseCurrency],
    ["ວັນທີເລີ່ມ", fmtDate(trip.startDate), "ວັນທີສິ້ນສຸດ", fmtDate(trip.endDate)],
  ];

  for (const [l1, v1, l2, v2] of summaryRows) {
    ensureSpace(ctx, 14);
    labelValue(ctx, l1, v1, 0);
    if (l2) labelValue(ctx, l2, v2, 1);
    ctx.y -= 14;
  }

  // Per-currency budget/spent/remaining — one block per currency the trip was
  // actually disbursed in (from the shared plan-table totals). Non-LAK blocks
  // carry a kip-equivalent line; kip-only trips keep the plain LAK layout.
  {
    // Which currencies to show + kip equivalents come from the shared
    // buildCurrencySummary helper (single source of truth with the Excel
    // plan sheet's summary block).
    const summary = buildCurrencySummary(model, planTable);
    if (summary.kipOnly) {
      // Kip-only trip: plain LAK summary, no redundant equivalence lines.
      const [c] = summary.blocks;
      ensureSpace(ctx, 14);
      labelValue(ctx, "ງົບປະມານລວມ (ກີບ)", fmt(c.budget), 0);
      labelValue(ctx, "ໃຊ້ຈ່າຍລວມ (ກີບ)", fmt(c.spent), 1);
      ctx.y -= 14;
      ensureSpace(ctx, 14);
      labelValue(ctx, "ຍັງເຫຼືອ (ກີບ)", fmt(c.remaining), 0);
      ctx.y -= 14;
    } else {
      for (const c of summary.blocks) {
        ensureSpace(ctx, 14);
        labelValue(ctx, `ງົບປະມານລວມ (${c.cur})`, fmtAmt2(c.budget, c.cur), 0);
        labelValue(ctx, `ໃຊ້ຈ່າຍລວມ (${c.cur})`, fmtAmt2(c.spent, c.cur), 1);
        ctx.y -= 14;
        ensureSpace(ctx, 14);
        labelValue(ctx, `ຍັງເຫຼືອ (${c.cur})`, fmtAmt2(c.remaining, c.cur), 0);
        ctx.y -= 14;
        if (c.kipEquivalent) {
          // Kip equivalent using the trip's configured rate for this currency.
          const eq = `ງົບປະມານ ${fmt(c.kipEquivalent.budget)} ກີບ  |  ໃຊ້ຈ່າຍ ${fmt(c.kipEquivalent.spent)} ກີບ  |  ຍັງເຫຼືອ ${fmt(c.kipEquivalent.remaining)} ກີບ`;
          ensureSpace(ctx, 13);
          drawText(ctx, `ທຽບເທົ່າກີບ (${c.cur}):`, MARGIN + 12, { font: ctx.bold, size: 8, color: rgb(0.3, 0.3, 0.3) });
          drawText(ctx, eq, MARGIN + 100, { size: 8, color: rgb(0.3, 0.3, 0.3) });
          ctx.y -= 14;
        }
      }
    }
  }
  ctx.y -= 6;

  // ── Section 2: Budget vs Actual ───────────────────────────────────────────
  sectionHeader(ctx, "2. ງົບປະມານ ທຽບ ຄ່າໃຊ້ຈ່າຍຕົວຈິງ");

  // The PDF renders the exact same plan table (sections I–V, per-row currency
  // placement, per-currency grand totals) as the Excel plan sheet, built once
  // in reportModel.buildPlanTable — single source of truth for both exports.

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
      const rowH = cellRowHeight(lines.length);
      ensureSpace(ctx, rowH + 2);
      const baseY = ctx.y - CELL_ASC;
      ctx.page.drawText(String(r.idx), { x: colX2[0] + 4, y: baseY, size: 7, font: regularFont, color: rgb(0, 0, 0) });
      lines.forEach((ln, li) => {
        ctx.page.drawText(ln, { x: colX2[1] + 4, y: baseY - li * CELL_LINE_H, size: 7, font: regularFont, color: rgb(0, 0, 0) });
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
        ctx.page.drawText(val, { x: colX2[2 + i] + 4, y: baseY, size: 7, font: regularFont, color });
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

  // ── Section 3: Expense List (mirrors the Excel "ລາຍການຄ່າໃຊ້ຈ່າຍ" sheet) ──
  sectionHeader(ctx, "3. ລາຍການຄ່າໃຊ້ຈ່າຍທັງໝົດ");

  // Same columns as the Excel expense-list sheet: ລ/ດ | ວັນທີ | ເນື້ອໃນ | ໝວດ |
  // LAK | FCY | USD | ໃບບິນ | ໝາຍເຫດ. Each amount lands ONLY in the currency
  // column it was actually paid in (currencySlot — same rule as Excel).
  const expRows = model.expenses;
  const fcyHeader = fcy && fcy !== "LAK" && fcy !== "USD" ? fcy : "FCY";
  const colW3 = [20, 48, 118, 78, 58, 55, 50, 42, 46]; // = 515 usable
  const colX3: number[] = [];
  {
    let acc = MARGIN;
    for (const w of colW3) {
      colX3.push(acc);
      acc += w;
    }
  }
  const headers3 = ["ລ/ດ", "ວັນທີ", "ເນື້ອໃນ", "ໝວດ", "LAK", fcyHeader, "USD", "ໃບບິນ", "ໝາຍເຫດ"];
  const drawExpenseHeader = (): void => {
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.18, 0.22, 0.35) });
    headers3.forEach((h, i) => {
      ctx.page.drawText(h, { x: colX3[i] + 2, y: ctx.y - 11, size: 7, font: boldFont, color: rgb(1, 1, 1) });
    });
    ctx.y -= 26;
  };

  const totExp = [0, 0, 0];
  if (expRows.length === 0) {
    drawExpenseHeader();
    ensureSpace(ctx, 14);
    drawText(ctx, "ບໍ່ມີລາຍການຄ່າໃຊ້ຈ່າຍ", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  } else {
    // One table per group (pre-trip first, then Day 1, Day 2, …) — same
    // grouping rule as the in-app timeline and the Excel expense-list sheet.
    const groups = groupExpensesByDay(expRows);
    for (const group of groups) {
      // Group heading + column header; keep them together on a page.
      ensureSpace(ctx, 34);
      ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 12, width: COL_WIDTH, height: 14, color: rgb(0.93, 0.94, 0.97) });
      ctx.page.drawText(group.label, { x: MARGIN + 2, y: ctx.y - 9, size: 8, font: boldFont, color: rgb(0.18, 0.22, 0.35) });
      ctx.y -= 16;
      drawExpenseHeader();

      group.rows.forEach((e, i) => {
        const slot = currencySlot(fcy, e.currency, e.amountPaid, e.amountLak);
        totExp[slot.offset] += slot.value;
        const descLines = wrapText(regularFont, e.description ?? "", 7, colW3[2] - 4);
        const catLines = wrapText(regularFont, e.categoryName ?? "", 7, colW3[3] - 4);
        const remarkLines = wrapText(regularFont, e.remark ?? "", 7, colW3[8] - 4);
        const rowH = cellRowHeight(Math.max(descLines.length, catLines.length, remarkLines.length));
        // Pagination-aware: if this row starts a new page, redraw the column header.
        if (ctx.y - (rowH + 2) < MARGIN) {
          ensureSpace(ctx, PAGE_HEIGHT); // force page break
          drawExpenseHeader();
        }
        const baseY = ctx.y - CELL_ASC;
        const amountCells = ["", "", ""];
        amountCells[slot.offset] = fmtAmt2(slot.value, slot.isLak ? "LAK" : slot.offset === 1 ? fcyHeader : "USD");
        const cols: string[][] = [
          [String(i + 1)],
          [e.date],
          descLines,
          catLines,
          [amountCells[0]],
          [amountCells[1]],
          [amountCells[2]],
          [e.isNoBill ? "ບໍ່ມີໃບບິນ" : "ມີໃບບິນ"],
          remarkLines,
        ];
        cols.forEach((cellLines, ci) => {
          const color = ci === 7 && e.isNoBill ? rgb(0.8, 0.4, 0) : rgb(0, 0, 0);
          cellLines.forEach((v, li) => {
            if (v) ctx.page.drawText(v, { x: colX3[ci] + 2, y: baseY - li * CELL_LINE_H, size: 7, font: regularFont, color });
          });
        });
        ctx.y -= rowH;
        drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH, rgb(0.9, 0.9, 0.9));
        ctx.y -= 2;
      });
      ctx.y -= 4;
    }

    // Grand total row — identical figures to the Excel sheet's ລວມທັງໝົດ row.
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.84, 0.86, 0.93) });
    ctx.page.drawText("ລວມທັງໝົດ", { x: colX3[2] + 2, y: ctx.y - 11, size: 8, font: boldFont });
    const totCells = [
      fmtAmt2(totExp[0], "LAK"),
      totExp[1] !== 0 ? fmtAmt2(totExp[1], fcyHeader) : "",
      totExp[2] !== 0 ? fmtAmt2(totExp[2], "USD") : "",
    ];
    totCells.forEach((v, i) => {
      if (v) ctx.page.drawText(v, { x: colX3[4 + i] + 2, y: ctx.y - 11, size: 7, font: boldFont });
    });
    ctx.y -= 20;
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
      labelValue(ctx, `ຮັບເງິນແຮ (${line.currency})`, fmt(line.budget), 0);
      labelValue(ctx, `ໃຊ້ຈ່າຍຕົວຈິງ (${line.currency})`, fmt(line.spent), 1);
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
    drawText(ctx, "ບໍ່ມີໝວດເງິນແຮ", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  }

  const settlement = settlementRows[0] ?? null;
  if (settlement) {
    // Payment method shown in Lao, same wording the app uses.
    const paymentMethodLao: Record<string, string> = {
      CASH: "ເງິນສົດ",
      BANK_TRANSFER: "ໂອນຜ່ານທະນາຄານ",
      SALARY_DEDUCTION: "ຫັກເງິນເດືອນ",
    };
    ensureSpace(ctx, 14);
    labelValue(ctx, "ມູນຄ່າສະສາງ (ກີບ)", fmt(settlement.settlementAmount), 0);
    labelValue(ctx, "ວິທີການຈ່າຍ", paymentMethodLao[settlement.paymentMethod] ?? settlement.paymentMethod, 1);
    ctx.y -= 14;
    if (settlement.bankReference) {
      ensureSpace(ctx, 14);
      labelValue(ctx, "ເລກອ້າງອີງທະນາຄານ", settlement.bankReference, 0);
      ctx.y -= 14;
    }
    if (settlement.paymentNote) {
      ensureSpace(ctx, 14);
      labelValue(ctx, "ໝາຍເຫດການຈ່າຍ", settlement.paymentNote ?? "", 0);
      ctx.y -= 14;
    }
  } else {
    ensureSpace(ctx, 14);
    drawText(ctx, "ຍັງບໍ່ມີການສະສາງ", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  }
  ctx.y -= 6;

  // ── Section 5: Status History ─────────────────────────────────────────────
  sectionHeader(ctx, "5. ປະຫວັດສະຖານະ");

  if (statusHistory.length === 0) {
    // Legacy trips created before initial-status rows were recorded have no
    // history rows at all. Synthesize the creation event from the trip row so
    // the section is never empty.
    ensureSpace(ctx, 13);
    const createdTs = formatHistoryTimestamp(trip.createdAt as Date | string | null | undefined);
    const line = `${createdTs}  ສ້າງແຜນ (${statusLao(trip.status)})  ໂດຍ ${ownerName ?? ""}`;
    drawText(ctx, line, MARGIN + 4, { size: 8 });
    ctx.y -= 13;
  } else {
    for (const h of statusHistory) {
      ensureSpace(ctx, 13);
      const ts = formatHistoryTimestamp(h.createdAt);
      // fromStatus === toStatus is the creation-row convention (the initial
      // status recorded when the trip was created).
      const event = h.fromStatus === h.toStatus
        ? `ສ້າງແຜນ (${statusLao(h.toStatus)})`
        : `${statusLao(h.fromStatus)} -> ${statusLao(h.toStatus)}`;
      const line = `${ts}  ${event}  ໂດຍ ${h.changedByName ?? ""}${h.note ? "  ໝາຍເຫດ: " + h.note : ""}`;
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

  // ── Section 7: No-bill payment certificate (Excel "ໃບຢັ້ງຢືນ (ບໍ່ມີໃບບິນ)") ──
  sectionHeader(ctx, "7. ໃບຢັ້ງຢືນການຈ່າຍເງິນທີ່ບໍ່ມີໃບບິນ");

  const noBill = model.noBillExpenses;
  const colW7 = [22, 190, 105, 66, 66, 66]; // ລ/ດ | ລາຍການ | ພາກສ່ວນ/ຕຳແໜ່ງ | LAK | FCY | USD
  const colX7: number[] = [];
  {
    let acc = MARGIN;
    for (const w of colW7) {
      colX7.push(acc);
      acc += w;
    }
  }
  const headers7 = ["ລ/ດ", "ລາຍການ", "ພາກສ່ວນ/ຕຳແໜ່ງ", "LAK", fcyHeader, "USD"];
  const drawCertHeader = (): void => {
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.18, 0.22, 0.35) });
    headers7.forEach((h, i) => {
      ctx.page.drawText(h, { x: colX7[i] + 2, y: ctx.y - 11, size: 7, font: boldFont, color: rgb(1, 1, 1) });
    });
    ctx.y -= 26;
  };
  drawCertHeader();

  const totCert = [0, 0, 0];
  let certTotalLak = 0;
  if (noBill.length === 0) {
    ensureSpace(ctx, 14);
    drawText(ctx, "ບໍ່ມີລາຍການທີ່ບໍ່ມີໃບບິນ", MARGIN + 4, { size: 9, color: rgb(0.5, 0.5, 0.5) });
    ctx.y -= 14;
  } else {
    noBill.forEach((e, i) => {
      certTotalLak += e.amountLak;
      const slot = currencySlot(fcy, e.currency, e.amountPaid, e.amountLak);
      totCert[slot.offset] += slot.value;
      const descLines = wrapText(regularFont, e.description ?? "", 7, colW7[1] - 4);
      const remarkLines = wrapText(regularFont, e.remark ?? "", 7, colW7[2] - 4);
      const rowH = cellRowHeight(Math.max(descLines.length, remarkLines.length));
      // Pagination-aware: if this row starts a new page, redraw the column header.
      if (ctx.y - (rowH + 2) < MARGIN) {
        ensureSpace(ctx, PAGE_HEIGHT); // force page break
        drawCertHeader();
      }
      const baseY = ctx.y - CELL_ASC;
      const amountCells = ["", "", ""];
      amountCells[slot.offset] = fmtAmt2(slot.value, slot.isLak ? "LAK" : slot.offset === 1 ? fcyHeader : "USD");
      const cols7: string[][] = [[String(i + 1)], descLines, remarkLines, [amountCells[0]], [amountCells[1]], [amountCells[2]]];
      cols7.forEach((cellLines, ci) => {
        cellLines.forEach((v, li) => {
          if (v) ctx.page.drawText(v, { x: colX7[ci] + 2, y: baseY - li * CELL_LINE_H, size: 7, font: regularFont });
        });
      });
      ctx.y -= rowH;
      drawLine(ctx, MARGIN, ctx.y, MARGIN + COL_WIDTH, rgb(0.9, 0.9, 0.9));
      ctx.y -= 2;
    });

    // Total row + amount in words — same as the Excel certificate sheet.
    ensureSpace(ctx, 16);
    ctx.page.drawRectangle({ x: MARGIN, y: ctx.y - 14, width: COL_WIDTH, height: 16, color: rgb(0.84, 0.86, 0.93) });
    ctx.page.drawText("ລວມທັງໝົດ", { x: colX7[1] + 2, y: ctx.y - 11, size: 8, font: boldFont });
    const certCells = [
      fmtAmt2(totCert[0], "LAK"),
      totCert[1] !== 0 ? fmtAmt2(totCert[1], fcyHeader) : "",
      totCert[2] !== 0 ? fmtAmt2(totCert[2], "USD") : "",
    ];
    certCells.forEach((v, i) => {
      if (v) ctx.page.drawText(v, { x: colX7[3 + i] + 2, y: ctx.y - 11, size: 7, font: boldFont });
    });
    ctx.y -= 20;

    const wordsLines = wrapText(regularFont, `ຂຽນເປັນຕົວໜັງສື: ${lakInWords(certTotalLak)}`, 8, COL_WIDTH);
    for (const ln of wordsLines) {
      ensureSpace(ctx, 12);
      ctx.page.drawText(ln, { x: MARGIN + 4, y: ctx.y, size: 8, font: regularFont, color: rgb(0.25, 0.25, 0.25) });
      ctx.y -= 12;
    }
  }
  ctx.y -= 10;

  // ── Signature footer (ຜູ້ຢັ້ງຢືນ | ພະແນກການເງິນ | ຜູ້ສະຫຼຸບ) ─────────────
  ensureSpace(ctx, 70);
  const sigLabels = ["ຜູ້ຢັ້ງຢືນ", "ພະແນກການເງິນ", "ຜູ້ສະຫຼຸບ"];
  sigLabels.forEach((label, i) => {
    const cellW = COL_WIDTH / 3;
    const w = boldFont.widthOfTextAtSize(label, 9);
    ctx.page.drawText(label, { x: MARGIN + i * cellW + (cellW - w) / 2, y: ctx.y, size: 9, font: boldFont });
  });
  ctx.y -= 60; // blank space for signatures

  // ── Section 8: Attached receipt images (appendix) ─────────────────────────
  // Best-effort: a storage outage or a single bad file must never block the
  // report download; failures are listed as skipped items instead.
  let receipts: Awaited<ReturnType<typeof fetchTripReceiptImages>> = { images: [], skipped: [] };
  try {
    receipts = await fetchTripReceiptImages(tripId);
  } catch {
    // Wholesale failure (e.g. storage unreachable) → appendix simply omitted.
  }

  if (receipts.images.length > 0 || receipts.skipped.length > 0) {
    sectionHeader(ctx, "8. ໃບບິນຄັດຕິດ");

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
    p.drawText(`ໜ້າ ${idx + 1} / ${allPages.length}  |  ວັນທີສ້າງ ${new Date().toISOString().split("T")[0]}`, {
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
  const coverFontBytes = fs.readFileSync(LAO_FONT_PATH);
  const coverFont = await merged.embedFont(coverFontBytes, { subset: true });
  const coverBoldBytes = fs.readFileSync(LAO_FONT_BOLD_PATH);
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
