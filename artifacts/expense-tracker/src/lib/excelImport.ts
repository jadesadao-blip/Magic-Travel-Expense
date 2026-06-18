import * as XLSX from "xlsx";
import type { CategoryInput, ExpenseInput, ExchangeRate } from "@workspace/api-client-react";
import { parseLocalDate } from "./date";

export interface ParsedTripMeta {
  tripName: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  exchangeRates: ExchangeRate[];
}

export interface ParsedCategory {
  categoryName: string;
  allocatedAmount: number;
  currency: string;
}

export interface ParsedExpense {
  description: string;
  expenseDate: string;
  amountPaid: number;
  budgetAmount?: number;
  currency: string;
  exchangeRate: number;
  isNoBill: boolean;
  remark?: string;
  categoryHint?: string;
  /** True when the parser could not confidently extract this row's data */
  uncertain?: boolean;
  /** Human-readable reason for the uncertainty flag */
  uncertaintyReason?: string;
}

export interface ImportParseResult {
  meta: ParsedTripMeta;
  categories: ParsedCategory[];
  expenses: ParsedExpense[];
  warnings: string[];
}

const CURRENCIES = ["LAK", "USD", "CNY", "VND", "THB"] as const;
type Currency = (typeof CURRENCIES)[number];

const ROMAN_NUMERAL_RE = /^\s*(I{1,3}|IV|VI{0,3}|IX|X)\s*[.):\s]/i;
const SECTION_VI_RE = /^\s*VI\s*[.):\s]/i;
const NUMBERED_ROW_RE = /^\s*(\d+)\s*[.):\s]/;

function parseDate(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === "number") {
    const d = XLSX.SSF.parse_date_code(raw);
    if (d) {
      const mm = String(d.m).padStart(2, "0");
      const dd = String(d.d).padStart(2, "0");
      return `${d.y}-${mm}-${dd}`;
    }
  }
  const str = String(raw).trim();
  const patterns: [RegExp, (m: RegExpMatchArray) => string][] = [
    [/^(\d{4})-(\d{2})-(\d{2})$/, m => m[0]],
    [/^(\d{2})\/(\d{2})\/(\d{4})$/, m => `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`],
    [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, m => `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`],
  ];
  for (const [pat, fmt] of patterns) {
    const m = str.match(pat);
    if (m) return fmt(m);
  }
  const d = new Date(str);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

function extractDateRange(rows: unknown[][]): { startDate: string; endDate: string } {
  const dates: string[] = [];
  for (const row of rows) {
    for (const cell of row) {
      const d = parseDate(cell);
      if (d) dates.push(d);
    }
  }
  if (dates.length === 0) {
    const today = new Date().toISOString().slice(0, 10);
    return { startDate: today, endDate: today };
  }
  dates.sort();
  return { startDate: dates[0], endDate: dates[dates.length - 1] };
}

function findMetaValue(rows: unknown[][], keywords: string[]): string {
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) {
      const cell = String(row[i] ?? "").trim();
      if (keywords.some(k => cell.toLowerCase().includes(k.toLowerCase()))) {
        for (let j = i + 1; j < row.length; j++) {
          const val = String(row[j] ?? "").trim();
          if (val) return val;
        }
      }
    }
  }
  return "";
}

function buildDefaultExchangeRates(baseCurrency: string): ExchangeRate[] {
  const defaults: Record<string, number> = { LAK: 1, USD: 20800, CNY: 2900, VND: 0.82, THB: 580 };
  return Object.entries(defaults)
    .filter(([c]) => c !== baseCurrency)
    .map(([currency, rate]) => ({ currency, rate }));
}

/**
 * Find the header row that contains currency column names and return a map of
 * currency → column index. This is the key to correct currency detection.
 * Also detects generic "Name / Amount / Currency" headers as a fallback for
 * non-AIDC templates.
 */
function findCurrencyColumns(rawRows: unknown[][]): {
  headerRowIdx: number;
  colIdx: Partial<Record<Currency, number>>;
  remarkColIdx: number;
  nameColIdx: number;
  amountColIdx: number;
  genericCurrencyColIdx: number;
} {
  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i].map(c => String(c ?? "").trim().toUpperCase());
    const colIdx: Partial<Record<Currency, number>> = {};
    for (let j = 0; j < row.length; j++) {
      for (const cur of CURRENCIES) {
        if (row[j] === cur || row[j].startsWith(cur)) {
          if (colIdx[cur] === undefined) colIdx[cur] = j;
        }
      }
    }
    if (Object.keys(colIdx).length > 0) {
      const remarkColIdx = row.findIndex(c => /REMARK|ໝາຍເຫດ|NOTE/i.test(c));
      const nameColIdx = row.findIndex(c => /^NAME$|^ຊື່$|^ລາຍການ$|^DESCRIPTION$/i.test(c));
      const amountColIdx = row.findIndex(c => /^AMOUNT$|^ຈຳນວນ$|^ເງິນ$|^TOTAL$/i.test(c));
      const genericCurrencyColIdx = row.findIndex(c => /^CURRENCY$|^ສະກຸນ$|^CCY$/i.test(c));
      return { headerRowIdx: i, colIdx, remarkColIdx, nameColIdx, amountColIdx, genericCurrencyColIdx };
    }
    // Fallback: look for a row with Name/Amount/Currency generic headers
    const nameColIdx = row.findIndex(c => /^NAME$|^ຊື່$|^DESCRIPTION$|^ລາຍການ$/i.test(c));
    const amountColIdx = row.findIndex(c => /^AMOUNT$|^ຈຳນວນ$|^ເງິນ$|^TOTAL$/i.test(c));
    const genericCurrencyColIdx = row.findIndex(c => /^CURRENCY$|^ສະກຸນ$|^CCY$/i.test(c));
    if (nameColIdx !== -1 && amountColIdx !== -1) {
      const remarkColIdx = row.findIndex(c => /REMARK|ໝາຍເຫດ|NOTE/i.test(c));
      return { headerRowIdx: i, colIdx, remarkColIdx, nameColIdx, amountColIdx, genericCurrencyColIdx };
    }
  }
  return { headerRowIdx: -1, colIdx: {}, remarkColIdx: -1, nameColIdx: -1, amountColIdx: -1, genericCurrencyColIdx: -1 };
}

/**
 * Given a data row (string array) and the currency column index map, find the
 * first currency column that has a valid positive number and return it.
 */
function getAmountByCurrencyCol(
  row: string[],
  colIdx: Partial<Record<Currency, number>>,
): { amount: number; currency: Currency } | null {
  for (const cur of CURRENCIES) {
    const idx = colIdx[cur];
    if (idx === undefined || idx >= row.length) continue;
    const raw = row[idx].replace(/,/g, "").trim();
    const val = parseFloat(raw);
    if (!isNaN(val) && val > 0) return { amount: val, currency: cur };
  }
  return null;
}

/**
 * Scan to the right of the label columns to find any positive number,
 * regardless of which exact column it lands in. Used as a fallback for
 * budget rows where the currency header might not have been found.
 */
function scanRightForNumber(row: string[], startCol: number): number | null {
  for (let j = startCol; j < row.length; j++) {
    const val = parseFloat(row[j].replace(/,/g, "").trim());
    if (!isNaN(val) && val > 0) return val;
  }
  return null;
}

export async function parseExpenseExcel(file: File): Promise<ImportParseResult> {
  const warnings: string[] = [];

  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (isPdf) {
    throw new Error(
      "ໄຟລ໌ PDF ບໍ່ສາມາດ parse ຄ່າໃຊ້ຈ່າຍໄດ້ອັດຕະໂນມັດ — ກະລຸນາສົ່ງໄຟລ໌ .xlsx ທີ່ສ້າງຈາກ Excel"
    );
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array", cellDates: false, raw: false });

  const sheetName = wb.SheetNames[0];
  const noBillSheet = wb.SheetNames.find(n => /no.?bill|ໃບຢັ້ງ/i.test(n));
  const isNoBillSheet = !!noBillSheet && noBillSheet === sheetName;

  const ws = wb.Sheets[sheetName];
  const rawRows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

  if (rawRows.length === 0) throw new Error("ໄຟລ໌ Excel ຫວ່າງເປົ່າ — ບໍ່ພົບຂໍ້ມູນ");

  const allText = rawRows.flat().map(c => String(c ?? "").trim()).filter(Boolean);
  const metaRows = rawRows.slice(0, Math.min(10, rawRows.length));

  const tripName =
    findMetaValue(metaRows, ["ໂຄງການ", "project", "ຊື່ການເດີນທາງ", "trip"]) ||
    findMetaValue(metaRows, ["ໜ້າວຽກ", "task"]) ||
    file.name.replace(/\.[^.]+$/, "");

  const destination =
    findMetaValue(metaRows, ["ໄປ", "destination", "ສະຖານທີ່", "ເດີນທາງໄປ"]) ||
    findMetaValue(metaRows, ["ປາຍທາງ"]);

  const { startDate, endDate } = extractDateRange(rawRows);

  const baseCurrency: Currency = allText.some(t => t.includes("CNY") || t.includes("ຢວນ"))
    ? "CNY"
    : allText.some(t => t.includes("VND") || t.includes("ດອງ"))
    ? "VND"
    : allText.some(t => t.includes("USD") || t.includes("ໂດລາ"))
    ? "USD"
    : "LAK";

  const exchangeRates = buildDefaultExchangeRates(baseCurrency);

  const meta: ParsedTripMeta = {
    tripName: tripName || "ການເດີນທາງນຳເຂົ້າ",
    destination,
    startDate,
    endDate,
    baseCurrency,
    exchangeRates,
  };

  const { headerRowIdx, colIdx, remarkColIdx, nameColIdx, amountColIdx, genericCurrencyColIdx } = findCurrencyColumns(rawRows);

  if (headerRowIdx === -1) {
    warnings.push("ບໍ່ພົບຄໍລຳສະກຸນເງິນ (LAK/CNY/USD) — ຈະໃຊ້ການຄາດເດົາ");
  }

  const categories: ParsedCategory[] = [];
  const expenses: ParsedExpense[] = [];

  let inExpenseSection = false;
  let currentCategoryHint = "";
  let expenseDayCounter = 0;

  const dataRows = headerRowIdx >= 0 ? rawRows.slice(headerRowIdx + 1) : rawRows.slice(5);

  for (const rawRow of dataRows) {
    const row = rawRow.map(c => String(c ?? "").trim());

    // Skip fully empty rows
    if (row.every(c => !c)) continue;

    // The "first meaningful cell" — try col 0 first, then col 1
    const firstCell = row[0] || row[1] || "";
    const secondCell = row[0] ? (row[1] || "") : "";

    // ── Section VI: switch to expense mode ──────────────────────────────
    if (SECTION_VI_RE.test(firstCell) || SECTION_VI_RE.test(secondCell)) {
      inExpenseSection = true;
      continue;
    }

    // ── Budget section: Roman numeral rows (I–V) before VI ──────────────
    if (!inExpenseSection && ROMAN_NUMERAL_RE.test(firstCell)) {
      const label = firstCell.replace(ROMAN_NUMERAL_RE, "").trim() ||
        row.slice(1).find(c => c && !/^\d/.test(c)) || "";

      const found = getAmountByCurrencyCol(row, colIdx);
      const amount = found?.amount ?? scanRightForNumber(row, 2) ?? 0;
      const currency = found?.currency ?? baseCurrency;

      if (/ເງິນແຮ|advance|wallet|ວົງເງິນ/i.test(firstCell + " " + label)) {
        categories.push({
          categoryName: "ເງິນແຮ (Advance)",
          allocatedAmount: amount,
          currency,
        });
        currentCategoryHint = "ເງິນແຮ (Advance)";
      } else {
        categories.push({
          categoryName: label || firstCell.replace(ROMAN_NUMERAL_RE, "").trim() || `ໝວດ`,
          allocatedAmount: amount,
          currency,
        });
        currentCategoryHint = label || `ໝວດ`;
      }
      continue;
    }

    // ── Expense section: numbered rows after VI ──────────────────────────
    if (inExpenseSection) {
      const numMatch = firstCell.match(NUMBERED_ROW_RE) || secondCell.match(NUMBERED_ROW_RE);
      if (!numMatch) {
        // Fallback: handle generic Name/Amount/Currency header layout rows
        if (nameColIdx >= 0 && amountColIdx >= 0) {
          const nameVal = nameColIdx < row.length ? row[nameColIdx] : "";
          const amtVal = amountColIdx < row.length ? row[amountColIdx] : "";
          const curVal = genericCurrencyColIdx >= 0 && genericCurrencyColIdx < row.length
            ? row[genericCurrencyColIdx].toUpperCase() : "";
          const parsedAmt = parseFloat(amtVal.replace(/,/g, "").trim());
          if (nameVal && !isNaN(parsedAmt) && parsedAmt > 0) {
            const currency = (CURRENCIES.includes(curVal as Currency) ? curVal : baseCurrency) as Currency;
            const exchangeRate = exchangeRates.find(e => e.currency === currency)?.rate ?? 1;
            const remark = remarkColIdx >= 0 && remarkColIdx < row.length ? row[remarkColIdx] : "";
            expenses.push({
              description: nameVal,
              expenseDate: startDate,
              amountPaid: parsedAmt,
              currency,
              exchangeRate,
              isNoBill: false,
              remark: remark || undefined,
              categoryHint: currentCategoryHint,
              uncertain: true,
              uncertaintyReason: "ໃຊ້ layout ສຳຮອງ (Name/Amount/Currency) — ກວດສອບ ວັນທີ ແລະ ໝວດ",
            });
          }
        }
        continue;
      }

      // Track which uncertainty reasons apply to this row
      const uncertainReasons: string[] = [];

      // Description: first non-empty, non-numeric cell after the row number
      const descStartCol = firstCell.match(NUMBERED_ROW_RE) ? 1 : 2;
      const rawDesc =
        row.slice(descStartCol).find(c => c && !/^\d+([,.]?\d+)?$/.test(c)) ||
        firstCell.replace(NUMBERED_ROW_RE, "").trim();
      const descCell = rawDesc || "ລາຍຈ່າຍ";
      if (!rawDesc) uncertainReasons.push("ບໍ່ພົບລາຍລະອຽດ");

      // Amount + currency by column index (the core fix)
      const found = getAmountByCurrencyCol(row, colIdx);
      if (!found && !isNoBillSheet) continue;

      const amountPaid = found?.amount ?? 0;
      const currency = found?.currency ?? baseCurrency;
      if (!found) uncertainReasons.push("ບໍ່ພົບຈຳນວນເງິນຊັດເຈນ");
      else if (amountPaid === 0) uncertainReasons.push("ຈຳນວນເງິນເປັນ 0");

      // Date: scan the row for a parseable date within the trip range
      let expenseDate = startDate;
      let dateFound = false;
      for (const cell of row) {
        const d = parseDate(cell);
        if (d && d >= startDate && d <= endDate) {
          expenseDate = d;
          dateFound = true;
          break;
        }
      }
      if (!dateFound) {
        expenseDayCounter++;
        const d = parseLocalDate(startDate);
        d.setDate(d.getDate() + expenseDayCounter - 1);
        const y = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, "0");
        const dy = String(d.getDate()).padStart(2, "0");
        expenseDate = `${y}-${mo}-${dy}`;
        uncertainReasons.push("ວັນທີຄາດເດົາຈາກລຳດັບ — ກວດສອບດ້ວຍຕົນເອງ");
      }

      const remark = remarkColIdx >= 0 && remarkColIdx < row.length ? row[remarkColIdx] : "";

      const exchangeRate = (() => {
        const r = exchangeRates.find(e => e.currency === currency);
        return r?.rate ?? (currency === baseCurrency ? 1 : 1);
      })();

      const isUncertain = uncertainReasons.length > 0;

      expenses.push({
        description: descCell,
        expenseDate,
        amountPaid,
        currency,
        exchangeRate,
        isNoBill: isNoBillSheet,
        remark: remark || undefined,
        categoryHint: currentCategoryHint,
        uncertain: isUncertain || undefined,
        uncertaintyReason: isUncertain ? uncertainReasons.join("; ") : undefined,
      });
    }
  }

  if (categories.length === 0) {
    warnings.push("ບໍ່ພົບໝວດງົບ (I–V) — ຈະສ້າງໝວດ 'ທົ່ວໄປ' ໃຫ້ອັດຕະໂນມັດ");
    categories.push({ categoryName: "ທົ່ວໄປ", allocatedAmount: 0, currency: baseCurrency });
  }

  if (expenses.length === 0) {
    warnings.push("ບໍ່ພົບລາຍຈ່າຍ (VI) — ກວດເບິ່ງວ່າແຖວ VI. ສະສາງ... ມີຢູ່ໃນໄຟລ໌");
  }

  return { meta, categories, expenses, warnings };
}

export function toTripInput(meta: ParsedTripMeta, categories: ParsedCategory[]): {
  tripName: string;
  destination?: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  exchangeRates: ExchangeRate[];
  categories: CategoryInput[];
} {
  return {
    tripName: meta.tripName,
    destination: meta.destination || undefined,
    startDate: meta.startDate,
    endDate: meta.endDate,
    baseCurrency: meta.baseCurrency,
    exchangeRates: meta.exchangeRates,
    categories: categories.map(c => ({
      categoryName: c.categoryName,
      allocatedAmount: c.allocatedAmount,
      currency: c.currency || "LAK",
    })),
  };
}

export function toExpenseInputs(
  expenses: ParsedExpense[],
  categories: Array<{ id: number; categoryName: string }>,
): ExpenseInput[] {
  return expenses.map(e => {
    const cat = categories.find(
      c => c.categoryName.toLowerCase() === (e.categoryHint ?? "").toLowerCase()
    );
    return {
      categoryId: cat?.id ?? null,
      expenseDate: e.expenseDate,
      description: e.description,
      amountPaid: e.amountPaid,
      budgetAmount: e.budgetAmount,
      currency: e.currency,
      exchangeRate: e.exchangeRate,
      isNoBill: e.isNoBill,
      remark: e.remark,
    };
  });
}
