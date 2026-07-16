import ExcelJS from "exceljs";
import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
} from "@workspace/db";
import { eq, asc, and, isNull, gte, lte, inArray } from "drizzle-orm";
import {
  buildTripReportModel,
  buildPlanTable,
  currencySlot,
  type TripReportModel,
} from "./reportModel";
import { groupExpensesByDay } from "./expenseGrouping";
import { fetchTripReceiptImages, imageDimensions } from "./receiptImages";
import { lakInWords } from "./laoNumber";

export interface BatchExcelFilters {
  status?: string | string[];
  from?: string;
  to?: string;
}

// Lao-capable font named on every styled (bold/italic/colored) cell so Lao
// headings and labels keep true bold emphasis in spreadsheet viewers, matching
// the PDF export's embedded Phetsarath OT Bold. Phetsarath OT is the standard
// Lao government font; viewers without it installed substitute a Lao-capable
// fallback while preserving the bold flag, so text degrades gracefully.
const LAO_FONT = "Phetsarath OT";

function fmt(n: number | null | undefined): number {
  return Math.round((n ?? 0) * 100) / 100;
}

function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "";
  if (typeof d === "string") return d.split("T")[0];
  return d.toISOString().split("T")[0];
}

function headerStyle(worksheet: ExcelJS.Worksheet, row: ExcelJS.Row): void {
  row.eachCell((cell) => {
    cell.font = { name: LAO_FONT, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E3859" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = {
      bottom: { style: "thin", color: { argb: "FFAAAAAA" } },
    };
  });
  row.height = 18;
}

function autoFitColumns(worksheet: ExcelJS.Worksheet): void {
  worksheet.columns.forEach((col) => {
    let maxLen = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const v = cell.value?.toString() ?? "";
      if (v.length > maxLen) maxLen = v.length;
    });
    col.width = Math.min(maxLen + 4, 50);
  });
}

// ── AIDC template constants ───────────────────────────────────────────────────
const LAK_FMT = "#,##0";
const FCY_FMT = "#,##0.00";

const THIN: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFB0B0B0" } },
  left: { style: "thin", color: { argb: "FFB0B0B0" } },
  bottom: { style: "thin", color: { argb: "FFB0B0B0" } },
  right: { style: "thin", color: { argb: "FFB0B0B0" } },
};

/**
 * Single-trip export — redesigned to match the official AIDC company template.
 * Sheet 1 "ແຜນງົບ & ສະສາງ" holds the government/company header, the I–VI budget
 * vs actual plan and the running cash-clearing ledger. Sheet 2 is the no-bill
 * payment certificate.
 */
export async function buildTripExcel(tripId: number): Promise<Buffer> {
  const model = await buildTripReportModel(tripId);

  // Receipt images are best-effort: an object-storage outage must never block
  // the report download, so failures degrade to an empty receipts sheet.
  let receipts: Awaited<ReturnType<typeof fetchTripReceiptImages>> = { images: [], skipped: [] };
  try {
    receipts = await fetchTripReceiptImages(tripId);
  } catch {
    // fetchTripReceiptImages already logs per-file issues; a wholesale failure
    // (e.g. storage unreachable) leaves the receipts sheet empty.
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "Magic Travel Expense Manager";
  wb.created = new Date();

  buildPlanSheet(wb, model);
  buildExpenseListSheet(wb, model);
  buildCertificateSheet(wb, model);
  buildReceiptsSheet(wb, receipts);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Sheet listing EVERY non-deleted expense of the trip — with-bill AND no-bill —
 * mirroring the PDF's expense timeline. Amounts land only in the currency
 * column they were actually paid in (LAK | FCY | USD), same rule as the plan
 * and certificate sheets.
 */
function buildExpenseListSheet(wb: ExcelJS.Workbook, model: TripReportModel): void {
  const { fcy, expenses } = model;
  const LAST_COL = 9;
  const ws = wb.addWorksheet("ລາຍການຄ່າໃຊ້ຈ່າຍ");

  addCompanyHeader(ws, model, LAST_COL);

  const titleRow = ws.addRow(["ລາຍການຄ່າໃຊ້ຈ່າຍທັງໝົດ"]);
  ws.mergeCells(titleRow.number, 1, titleRow.number, LAST_COL);
  titleRow.getCell(1).alignment = { horizontal: "center" };
  titleRow.getCell(1).font = { name: LAO_FONT, bold: true, size: 13 };
  ws.addRow([]);

  const addHeaderRow = (): void => {
    const head = ws.addRow(["ລ/ດ", "ວັນທີ", "ເນື້ອໃນ", "ໝວດ", "LAK", fcy, "USD", "ໃບບິນ", "ໝາຍເຫດ"]);
    headerStyle(ws, head);
    head.eachCell((cell) => (cell.border = THIN));
  };

  const totExp = [0, 0, 0];
  if (expenses.length === 0) {
    addHeaderRow();
    const r = ws.addRow(["", "", "ບໍ່ມີລາຍການຄ່າໃຊ້ຈ່າຍ"]);
    ws.mergeCells(r.number, 3, r.number, LAST_COL);
  } else {
    // One table per group (pre-trip first, then Day 1, Day 2, …), all on the
    // same sheet — same grouping rule as the in-app timeline.
    const groups = groupExpensesByDay(expenses);
    groups.forEach((group, gi) => {
      if (gi > 0) ws.addRow([]);
      const gRow = ws.addRow([group.label]);
      ws.mergeCells(gRow.number, 1, gRow.number, LAST_COL);
      gRow.getCell(1).font = { name: LAO_FONT, bold: true, size: 11 };
      gRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEFF7" } };
      addHeaderRow();
      group.rows.forEach((e, i) => {
        const slot = currencySlot(fcy, e.currency, e.amountPaid, e.amountLak);
        totExp[slot.offset] += slot.value;
        const r = ws.addRow([
          i + 1,
          e.date,
          e.description,
          e.categoryName ?? "",
          null,
          null,
          null,
          e.isNoBill ? "ບໍ່ມີໃບບິນ" : "ມີໃບບິນ",
          e.remark ?? "",
        ]);
        const col = 5 + slot.offset; // 5 = LAK, 6 = FCY, 7 = USD
        r.getCell(col).value = slot.isLak ? Math.round(slot.value) : fmt(slot.value);
        r.getCell(col).numFmt = slot.isLak ? LAK_FMT : FCY_FMT;
        r.getCell(1).alignment = { horizontal: "center" };
        r.getCell(3).alignment = { wrapText: true };
        if (e.isNoBill) r.getCell(8).font = { name: LAO_FONT, color: { argb: "FFCC6600" } };
        for (let c = 1; c <= LAST_COL; c++) r.getCell(c).border = THIN;
      });
    });
  }

  const totalRow = ws.addRow([
    "", "", "ລວມທັງໝົດ", "",
    Math.round(totExp[0]), fmt(totExp[1]), fmt(totExp[2]),
    "", "",
  ]);
  totalRow.eachCell((cell, c) => {
    cell.font = { name: LAO_FONT, bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
    cell.border = THIN;
    if (c === 5) cell.numFmt = LAK_FMT;
    if (c === 6 || c === 7) cell.numFmt = FCY_FMT;
  });

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 12;
  ws.getColumn(3).width = 40;
  ws.getColumn(4).width = 24;
  for (let c = 5; c <= 7; c++) ws.getColumn(c).width = 15;
  ws.getColumn(8).width = 12;
  ws.getColumn(9).width = 24;
}

// Rendered box for embedded receipt images (pixels). Aspect ratio of the
// original file is preserved within this box.
const RECEIPT_MAX_W = 420;
const RECEIPT_MAX_H = 340;
const ROW_PX = 20; // approximate default row height in pixels

/**
 * Sheet embedding every attached receipt image, labeled with its expense date,
 * description and amount. Unsupported/unreadable attachments are listed with
 * the reason instead of silently disappearing.
 */
function buildReceiptsSheet(
  wb: ExcelJS.Workbook,
  receipts: { images: import("./receiptImages").ReceiptImage[]; skipped: import("./receiptImages").SkippedReceipt[] },
): void {
  const ws = wb.addWorksheet("ໃບບິນຄັດຕິດ");
  ws.getColumn(1).width = 100;

  const title = ws.addRow(["ຮູບໃບບິນຄັດຕິດ"]);
  title.getCell(1).font = { name: LAO_FONT, bold: true, size: 13 };
  ws.addRow([]);

  if (receipts.images.length === 0 && receipts.skipped.length === 0) {
    ws.addRow(["ບໍ່ມີໃບບິນຄັດຕິດ"]);
    return;
  }

  receipts.images.forEach((img, i) => {
    const amountStr =
      img.currency === "LAK"
        ? `${Math.round(img.amountLak).toLocaleString()} LAK`
        : `${fmt(img.amountPaid).toLocaleString()} ${img.currency}`;
    const label = ws.addRow([`${i + 1}. ${img.expenseDate} — ${img.description} — ${amountStr}`]);
    label.getCell(1).font = { name: LAO_FONT, bold: true };

    // Scale to fit the box while preserving aspect ratio.
    const dims = imageDimensions(img.bytes, img.extension);
    let w = RECEIPT_MAX_W;
    let h = RECEIPT_MAX_H;
    if (dims && dims.width > 0 && dims.height > 0) {
      const scale = Math.min(RECEIPT_MAX_W / dims.width, RECEIPT_MAX_H / dims.height, 1);
      w = Math.max(1, Math.round(dims.width * scale));
      h = Math.max(1, Math.round(dims.height * scale));
    }

    const imageId = wb.addImage({ buffer: img.bytes as unknown as ExcelJS.Buffer, extension: img.extension });
    // Anchor the image at the row right below the label.
    const topRow = label.number; // 0-based anchor = label row (1-based) → next row
    ws.addImage(imageId, {
      tl: { col: 0, row: topRow },
      ext: { width: w, height: h },
      editAs: "oneCell",
    });
    // Reserve enough empty rows for the image plus a gap.
    const rowsNeeded = Math.ceil(h / ROW_PX) + 2;
    for (let r = 0; r < rowsNeeded; r++) ws.addRow([]);
  });

  if (receipts.skipped.length > 0) {
    ws.addRow([]);
    const sk = ws.addRow(["ເອກະສານທີ່ບໍ່ສາມາດສະແດງໄດ້:"]);
    sk.getCell(1).font = { name: LAO_FONT, bold: true };
    for (const s of receipts.skipped) {
      ws.addRow([`- ${s.description || `ລາຍການ #${s.expenseId}`}: ${s.reason}`]);
    }
  }
}

function addCompanyHeader(
  ws: ExcelJS.Worksheet,
  model: TripReportModel,
  lastCol: number,
): void {
  const { company } = model;
  const center = { horizontal: "center", vertical: "middle" } as const;
  const right = { horizontal: "right" } as const;

  const merged = (text: string, align: typeof center | typeof right, bold = false): void => {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, lastCol);
    const cell = row.getCell(1);
    cell.alignment = align;
    if (bold) cell.font = { name: LAO_FONT, bold: true };
  };

  merged("ສາທາລະນະລັດ ປະຊາທິປະໄຕ ປະຊາຊົນລາວ", center, true);
  merged("ສັນຕິພາບ ເອກະລາດ ປະຊາທິປະໄຕ ເອກະພາບ ວັດທະນະຖາວອນ", center);
  merged("--------==== oOo ====--------", center);
  ws.addRow([]);
  merged(company.companyName, right, true);
  merged(company.companyAddress, right);
  merged(`ໂທ: ${company.companyPhone}   ແຟັກ: ${company.companyFax}`, right);
}

function buildPlanSheet(wb: ExcelJS.Workbook, model: TripReportModel): void {
  const { trip, projectCode, destination, fcy, reserveRemaining } = model;
  const LAST_COL = 12;
  const ws = wb.addWorksheet("ແຜນງົບ & ສະສາງ");

  addCompanyHeader(ws, model, LAST_COL);

  // Project / task lines
  const projRow = ws.addRow([`ໂຄງການ: ${projectCode || "-"}`]);
  ws.mergeCells(projRow.number, 1, projRow.number, LAST_COL);
  projRow.getCell(1).font = { name: LAO_FONT, bold: true };

  const taskRow = ws.addRow([
    `ໜ້າວຽກ: ເດີນທາງ${destination || "-"} ໃນວັນທີ ${fmtDate(trip.startDate)} – ${fmtDate(trip.endDate)}`,
  ]);
  ws.mergeCells(taskRow.number, 1, taskRow.number, LAST_COL);

  const titleRow = ws.addRow(["ແຜນງົບປະມານ ແລະ ສະສາງ"]);
  ws.mergeCells(titleRow.number, 1, titleRow.number, LAST_COL);
  titleRow.getCell(1).alignment = { horizontal: "center" };
  titleRow.getCell(1).font = { name: LAO_FONT, bold: true, size: 13 };
  ws.addRow([]);

  // Plan table is built early because the summary block reuses its per-currency
  // grand totals (single source of truth shared with the PDF's Section 1).
  const planTable = buildPlanTable(model);

  // ── Trip summary: per-currency budget/spent/remaining ───────────────────────
  // Same figures and same layout rules as the PDF's Section 1: one block per
  // currency the trip was actually disbursed in (from the shared plan-table
  // totals). Non-LAK blocks carry a kip-equivalent line via model.convert.toLak;
  // kip-only trips keep the plain LAK layout with no equivalence line.
  {
    const t9 = planTable.totals;
    const fcyLbl = fcy && fcy !== "LAK" && fcy !== "USD" ? fcy : "";
    const currencyBlocks: { cur: string; b: number; a: number; r: number }[] = [];
    if (t9[0] !== 0 || t9[3] !== 0 || t9[6] !== 0)
      currencyBlocks.push({ cur: "LAK", b: t9[0], a: t9[3], r: t9[6] });
    if (fcyLbl && (t9[1] !== 0 || t9[4] !== 0 || t9[7] !== 0))
      currencyBlocks.push({ cur: fcyLbl, b: t9[1], a: t9[4], r: t9[7] });
    if (t9[2] !== 0 || t9[5] !== 0 || t9[8] !== 0)
      currencyBlocks.push({ cur: "USD", b: t9[2], a: t9[5], r: t9[8] });

    const summaryHeader = ws.addRow(["ສະຫຼຸບການເດີນທາງ"]);
    ws.mergeCells(summaryHeader.number, 1, summaryHeader.number, LAST_COL);
    summaryHeader.getCell(1).font = { name: LAO_FONT, bold: true };

    const summaryRow = (label: string, value: number, isLak: boolean): void => {
      const row = ws.addRow(["", label, isLak ? Math.round(value) : fmt(value)]);
      row.getCell(2).font = { name: LAO_FONT, bold: true };
      row.getCell(3).numFmt = isLak ? LAK_FMT : FCY_FMT;
    };

    const nonLak = currencyBlocks.filter((c) => c.cur !== "LAK");
    if (nonLak.length === 0) {
      // Kip-only trip: plain LAK summary, no redundant equivalence lines.
      summaryRow("ງົບປະມານລວມ (ກີບ)", model.totals.budgetLak, true);
      summaryRow("ໃຊ້ຈ່າຍລວມ (ກີບ)", model.totals.actualLak, true);
      summaryRow("ຍັງເຫຼືອ (ກີບ)", model.totals.budgetLak - model.totals.actualLak, true);
    } else {
      for (const c of currencyBlocks) {
        const isLak = c.cur === "LAK";
        summaryRow(`ງົບປະມານລວມ (${c.cur})`, c.b, isLak);
        summaryRow(`ໃຊ້ຈ່າຍລວມ (${c.cur})`, c.a, isLak);
        summaryRow(`ຍັງເຫຼືອ (${c.cur})`, c.r, isLak);
        if (!isLak) {
          // Kip equivalent using the trip's configured rate for this currency.
          const eq = `ທຽບເທົ່າກີບ (${c.cur}): ງົບປະມານ ${Math.round(model.convert.toLak(c.b, c.cur)).toLocaleString("en-US")} ກີບ  |  ໃຊ້ຈ່າຍ ${Math.round(model.convert.toLak(c.a, c.cur)).toLocaleString("en-US")} ກີບ  |  ຍັງເຫຼືອ ${Math.round(model.convert.toLak(c.r, c.cur)).toLocaleString("en-US")} ກີບ`;
          const eqRow = ws.addRow(["", eq]);
          ws.mergeCells(eqRow.number, 2, eqRow.number, LAST_COL);
          eqRow.getCell(2).font = { name: LAO_FONT, italic: true, color: { argb: "FF4D4D4D" } };
        }
      }
    }
    ws.addRow([]);
  }

  // ── Two-row table header ────────────────────────────────────────────────────
  const top = ws.addRow(["ລ/ດ", "ເນື້ອໃນ", "ມູນຄ່າງົບປະມານ", "", "", "ມູນຄ່າຈ່າຍຕົວຈິງ", "", "", "ມູນຄ່າຍັງເຫຼືອ", "", "", "ໝາຍເຫດ"]);
  const sub = ws.addRow(["", "", "LAK", fcy, "USD", "LAK", fcy, "USD", "LAK", fcy, "USD", ""]);
  const t = top.number;
  ws.mergeCells(t, 1, t + 1, 1); // ລ/ດ
  ws.mergeCells(t, 2, t + 1, 2); // ເນື້ອໃນ
  ws.mergeCells(t, 3, t, 5); // budget group
  ws.mergeCells(t, 6, t, 8); // actual group
  ws.mergeCells(t, 9, t, 11); // remaining group
  ws.mergeCells(t, 12, t + 1, 12); // note
  for (const row of [top, sub]) {
    row.eachCell((cell) => {
      cell.font = { name: LAO_FONT, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E3859" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = THIN;
    });
    row.height = 16;
  }

  // ── Row builders ────────────────────────────────────────────────────────────
  // Row contents and the 9 per-currency totals (budget/actual/remaining ×
  // LAK/FCY/USD) now come from the shared plan table (reportModel) so the PDF
  // report renders the exact same figures.
  const placeGroup = (
    row: ExcelJS.Row,
    start: number,
    currency: string,
    nativeAmount: number,
    lakAmount: number,
  ): void => {
    const slot = currencySlot(fcy, currency, nativeAmount, lakAmount);
    for (let i = 0; i < 3; i++) {
      const cell = row.getCell(start + i);
      cell.border = THIN;
      if (i === slot.offset) {
        cell.value = slot.isLak ? Math.round(slot.value) : fmt(slot.value);
        cell.numFmt = slot.isLak ? LAK_FMT : FCY_FMT;
      } else {
        cell.value = null;
      }
    }
  };

  const sectionHeader = (roman: string, title: string): void => {
    const row = ws.addRow([roman, title, "", "", "", "", "", "", "", "", "", ""]);
    for (let c = 1; c <= LAST_COL; c++) {
      row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EBF5" } };
      row.getCell(c).border = THIN;
    }
    row.getCell(1).font = { name: LAO_FONT, bold: true };
    row.getCell(1).alignment = { horizontal: "center" };
    row.getCell(2).font = { name: LAO_FONT, bold: true };
  };

  const tot = planTable.totals;

  for (const section of planTable.sections) {
    sectionHeader(section.roman, section.title);
    for (const r of section.rows) {
      const row = ws.addRow([r.idx, r.content, null, null, null, null, null, null, null, null, null, ""]);
      placeGroup(row, 3, r.currency, r.budgetNative, r.budgetLak);
      placeGroup(row, 6, r.currency, r.actualNative, r.actualLak);
      placeGroup(row, 9, r.currency, r.budgetNative - r.actualNative, r.budgetLak - r.actualLak);
      row.getCell(1).alignment = { horizontal: "center" };
      row.getCell(1).border = THIN;
      row.getCell(2).alignment = { wrapText: true };
      row.getCell(2).border = THIN;
      row.getCell(12).border = THIN;
    }
  }

  // ── Total row ───────────────────────────────────────────────────────────────
  const totalRow = ws.addRow([
    "", "ລວມທັງໝົດ",
    Math.round(tot[0]), fmt(tot[1]), fmt(tot[2]),
    Math.round(tot[3]), fmt(tot[4]), fmt(tot[5]),
    Math.round(tot[6]), fmt(tot[7]), fmt(tot[8]),
    "",
  ]);
  totalRow.eachCell((cell, c) => {
    cell.font = { name: LAO_FONT, bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
    cell.border = THIN;
    if (c === 3 || c === 6 || c === 9) cell.numFmt = LAK_FMT;
    else if (c > 3) cell.numFmt = FCY_FMT;
  });

  // ── Reserve remaining (return-to-company vs shortfall) ──────────────────────
  ws.addRow([]);
  const rr = ws.addRow(["VI", "ເງິນແຮ (ສົ່ງຄືນ / ເງິນບໍ່ພໍ)"]);
  ws.mergeCells(rr.number, 2, rr.number, LAST_COL);
  rr.getCell(1).font = { name: LAO_FONT, bold: true };
  rr.getCell(2).font = { name: LAO_FONT, bold: true };

  if (reserveRemaining) {
    // One advance/spent/return block per currency the reserve was actually
    // disbursed in — if several currencies remain, all of them are shown.
    const lines =
      reserveRemaining.byCurrency.length > 0
        ? reserveRemaining.byCurrency
        : [
            {
              currency: "LAK",
              budget: reserveRemaining.budgetLak,
              spent: reserveRemaining.spentLak,
              remaining: reserveRemaining.remainingLak,
              budgetLak: reserveRemaining.budgetLak,
              spentLak: reserveRemaining.spentLak,
              remainingLak: reserveRemaining.remainingLak,
            },
          ];
    for (const line of lines) {
      const isLak = line.currency === "LAK";
      const isShortfall = line.remaining < 0;
      const reserveRows: [string, number][] = [
        [`ຮັບເງິນແຮ (${line.currency})`, line.budget],
        [`ໃຊ້ຈ່າຍຕົວຈິງ (${line.currency})`, line.spent],
        [
          isShortfall
            ? `ເງິນບໍ່ພໍ (${line.currency})`
            : `ສົ່ງຄືນ (${line.currency})`,
          Math.abs(line.remaining),
        ],
      ];
      for (const [label, value] of reserveRows) {
        const r = ws.addRow(["", label, isLak ? Math.round(value) : fmt(value)]);
        r.getCell(2).font = { name: LAO_FONT, bold: true };
        r.getCell(3).numFmt = isLak ? LAK_FMT : FCY_FMT;
      }
    }
  } else {
    const r = ws.addRow(["", "ບໍ່ມີໝວດເງິນແຮ"]);
    r.getCell(2).alignment = { horizontal: "left" };
  }

  // ── Signature footer ────────────────────────────────────────────────────────
  ws.addRow([]);
  ws.addRow([]);
  const sig = ws.addRow(["ຜູ້ຢັ້ງຢືນ", "", "", "", "ພະແນກການເງິນ", "", "", "", "ຜູ້ສະຫຼຸບ", "", "", ""]);
  sig.getCell(1).alignment = { horizontal: "center" };
  sig.getCell(5).alignment = { horizontal: "center" };
  sig.getCell(9).alignment = { horizontal: "center" };
  sig.font = { name: LAO_FONT, bold: true };

  // ── Column widths ───────────────────────────────────────────────────────────
  ws.getColumn(1).width = 14;
  ws.getColumn(2).width = 46;
  for (let c = 3; c <= LAST_COL; c++) ws.getColumn(c).width = 14;
}

function buildCertificateSheet(wb: ExcelJS.Workbook, model: TripReportModel): void {
  const { fcy, noBillExpenses } = model;
  const LAST_COL = 7;
  const ws = wb.addWorksheet("ໃບຢັ້ງຢືນ (ບໍ່ມີໃບບິນ)");

  addCompanyHeader(ws, model, LAST_COL);

  const titleRow = ws.addRow(["ໃບຢັ້ງຢືນການຈ່າຍເງິນທີ່ບໍ່ມີໃບບິນ"]);
  ws.mergeCells(titleRow.number, 1, titleRow.number, LAST_COL);
  titleRow.getCell(1).alignment = { horizontal: "center" };
  titleRow.getCell(1).font = { name: LAO_FONT, bold: true, size: 13 };
  ws.addRow([]);

  const head = ws.addRow(["ລ/ດ", "ລາຍການ", "ພາກສ່ວນ/ຕຳແໜ່ງ", "LAK", fcy, "USD", "ໝາຍເຫດ"]);
  headerStyle(ws, head);
  head.eachCell((cell) => (cell.border = THIN));

  // Per-currency column totals (LAK | FCY | USD) plus a LAK-equivalent grand
  // total used only for the "amount in words" line.
  const totCert = [0, 0, 0];
  let totalLak = 0;
  if (noBillExpenses.length === 0) {
    const r = ws.addRow(["", "ບໍ່ມີລາຍການທີ່ບໍ່ມີໃບບິນ", "", "", "", "", ""]);
    ws.mergeCells(r.number, 2, r.number, LAST_COL);
  } else {
    noBillExpenses.forEach((e, i) => {
      totalLak += e.amountLak;
      const slot = currencySlot(fcy, e.currency, e.amountPaid, e.amountLak);
      totCert[slot.offset] += slot.value;
      const r = ws.addRow([i + 1, e.description, e.remark ?? "", null, null, null, e.currency]);
      const col = 4 + slot.offset; // 4 = LAK, 5 = FCY, 6 = USD
      r.getCell(col).value = slot.isLak ? Math.round(slot.value) : fmt(slot.value);
      r.getCell(col).numFmt = slot.isLak ? LAK_FMT : FCY_FMT;
      r.getCell(1).alignment = { horizontal: "center" };
      for (let c = 1; c <= LAST_COL; c++) r.getCell(c).border = THIN;
    });
  }

  const totalRow = ws.addRow([
    "",
    "ລວມທັງໝົດ",
    "",
    Math.round(totCert[0]),
    fmt(totCert[1]),
    fmt(totCert[2]),
    "",
  ]);
  totalRow.eachCell((cell, c) => {
    cell.font = { name: LAO_FONT, bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD7DCEC" } };
    cell.border = THIN;
    if (c === 4) cell.numFmt = LAK_FMT;
    if (c === 5 || c === 6) cell.numFmt = FCY_FMT;
  });

  const wordsRow = ws.addRow([`ຂຽນເປັນຕົວໜັງສື: ${lakInWords(totalLak)}`]);
  ws.mergeCells(wordsRow.number, 1, wordsRow.number, LAST_COL);
  wordsRow.getCell(1).font = { name: LAO_FONT, italic: true };

  ws.addRow([]);
  ws.addRow([]);
  const sig = ws.addRow(["ຜູ້ຢັ້ງຢືນ", "", "ພະແນກການເງິນ", "", "", "ຜູ້ສະຫຼຸບ", ""]);
  sig.getCell(1).alignment = { horizontal: "center" };
  sig.getCell(3).alignment = { horizontal: "center" };
  sig.getCell(6).alignment = { horizontal: "center" };
  sig.font = { name: LAO_FONT, bold: true };

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 34;
  ws.getColumn(3).width = 22;
  ws.getColumn(4).width = 16;
  ws.getColumn(5).width = 16;
  ws.getColumn(6).width = 16;
  ws.getColumn(7).width = 14;
}

export async function buildBatchExcel(filters: BatchExcelFilters = {}): Promise<Buffer> {
  const { status, from, to } = filters;

  // ── Fetch matching trips ───────────────────────────────────────────────────
  const conditions = [];
  if (status) {
    const statuses = Array.isArray(status) ? status : [status];
    conditions.push(inArray(tripsTable.status, statuses));
  }
  if (from) conditions.push(gte(tripsTable.startDate, from));
  if (to) conditions.push(lte(tripsTable.endDate, to));

  const tripRows = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(conditions.length ? and(...(conditions as [ReturnType<typeof eq>, ...ReturnType<typeof eq>[]])) : undefined)
    .orderBy(asc(tripsTable.startDate), asc(tripsTable.id));

  // ── Workbook ──────────────────────────────────────────────────────────────
  const wb = new ExcelJS.Workbook();
  wb.creator = "Magic Travel Expense Manager";
  wb.created = new Date();

  // ── Sheet 1: Summary (all trips) ──────────────────────────────────────────
  const wsSummary = wb.addWorksheet("Summary");

  const summaryHeaders = wsSummary.addRow([
    "Trip Name", "Owner", "Destination", "Start Date", "End Date",
    "Status", "Base Currency", "Total Budget (LAK)", "Total Spent (LAK)", "Balance (LAK)",
  ]);
  headerStyle(wsSummary, summaryHeaders);
  wsSummary.views = [{ state: "frozen", ySplit: 1 }];

  // ── Per-trip data ─────────────────────────────────────────────────────────
  for (const { trip, ownerName } of tripRows) {
    const expenses = await db
      .select({ exp: dailyExpensesTable, catName: budgetCategoriesTable.categoryName })
      .from(dailyExpensesTable)
      .leftJoin(budgetCategoriesTable, eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id))
      .where(and(eq(dailyExpensesTable.tripId, trip.id), isNull(dailyExpensesTable.deletedAt)))
      .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id));

    const categories = await db.select().from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, trip.id));

    const totalBudget = categories.reduce((s, c) => s + c.allocatedAmount * (c.rateSnapshot ?? 1), 0);
    const totalSpent = expenses.reduce((s, e) => s + e.exp.amountLak, 0);
    const balance = totalBudget - totalSpent;

    // Summary row
    const sr = wsSummary.addRow([
      trip.tripName,
      ownerName,
      trip.destination ?? "",
      fmtDate(trip.startDate),
      fmtDate(trip.endDate),
      trip.status,
      trip.baseCurrency,
      fmt(totalBudget),
      fmt(totalSpent),
      fmt(balance),
    ]);
    sr.getCell(8).numFmt = "#,##0";
    sr.getCell(9).numFmt = "#,##0";
    sr.getCell(10).numFmt = "#,##0";
    if (balance < 0) {
      sr.getCell(10).font = { name: LAO_FONT, color: { argb: "FFCC0000" } };
    }

    // Per-trip expenses sheet — name capped at 31 chars (Excel limit)
    const sheetName = `${trip.id}_${trip.tripName}`
      .replace(/[*?:/\\[\]]/g, "_")
      .substring(0, 31);

    const wsTrip = wb.addWorksheet(sheetName);

    // Trip info header block
    const tripInfoRows: [string, string | number][] = [
      ["Trip Name", trip.tripName],
      ["Owner", ownerName],
      ["Destination", trip.destination ?? ""],
      ["Start Date", fmtDate(trip.startDate)],
      ["End Date", fmtDate(trip.endDate)],
      ["Status", trip.status],
      ["Total Budget (LAK)", fmt(totalBudget)],
      ["Total Spent (LAK)", fmt(totalSpent)],
      ["Balance (LAK)", fmt(balance)],
    ];
    for (const [label, value] of tripInfoRows) {
      const row = wsTrip.addRow([label, value]);
      row.getCell(1).font = { name: LAO_FONT, bold: true };
      row.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0F2F8" } };
      row.getCell(2).numFmt = typeof value === "number" ? "#,##0" : "@";
    }

    wsTrip.addRow([]);

    const expHeaders = wsTrip.addRow([
      "Date", "Description", "Category", "Amount Paid", "Currency",
      "Exchange Rate", "Amount (LAK)", "Budget Amount", "No Bill",
      "Room Type", "Recorded By", "Remark",
    ]);
    headerStyle(wsTrip, expHeaders);
    wsTrip.views = [{ state: "frozen", ySplit: expHeaders.number }];

    for (const { exp, catName } of expenses) {
      const r = wsTrip.addRow([
        fmtDate(exp.expenseDate),
        exp.description,
        catName ?? "",
        fmt(exp.amountPaid),
        exp.currency,
        fmt(exp.exchangeRate),
        fmt(exp.amountLak),
        exp.budgetAmount != null ? fmt(exp.budgetAmount) : "",
        exp.isNoBill ? "Yes" : "No",
        exp.roomType ?? "",
        exp.recordedBy ?? "",
        exp.remark ?? "",
      ]);
      r.getCell(4).numFmt = "#,##0.00";
      r.getCell(6).numFmt = "#,##0.00";
      r.getCell(7).numFmt = "#,##0";
      if (exp.budgetAmount != null) r.getCell(8).numFmt = "#,##0";
      if (exp.isNoBill) r.getCell(9).font = { name: LAO_FONT, color: { argb: "FFCC6600" } };
    }

    autoFitColumns(wsTrip);
  }

  autoFitColumns(wsSummary);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
