import * as XLSX from "xlsx";
import type { CategoryInput, ExpenseInput, ExchangeRate } from "@workspace/api-client-react";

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
}

export interface ImportParseResult {
  meta: ParsedTripMeta;
  categories: ParsedCategory[];
  expenses: ParsedExpense[];
  warnings: string[];
}

const CURRENCIES = ["LAK", "USD", "CNY", "VND", "THB"] as const;
type Currency = (typeof CURRENCIES)[number];

const ROMAN_NUMERAL_RE = /^\s*(I{1,3}|IV|V|VI{0,3}|IX|X)\s*[.)]\s*/i;
const SECTION_VI_RE = /^\s*VI\s*[.)]/i;

function detectCurrency(row: Record<string, unknown>, headers: string[]): { currency: Currency; amount: number } | null {
  for (const cur of CURRENCIES) {
    for (const h of headers) {
      if (h.toUpperCase().includes(cur)) {
        const val = parseFloat(String(row[h] ?? "").replace(/,/g, ""));
        if (!isNaN(val) && val > 0) return { currency: cur, amount: val };
      }
    }
  }
  return null;
}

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
  const patterns = [
    /^(\d{4})-(\d{2})-(\d{2})$/,
    /^(\d{2})\/(\d{2})\/(\d{4})$/,
    /^(\d{1,2})-(\d{1,2})-(\d{4})$/,
  ];
  for (const p of patterns) {
    const m = str.match(p);
    if (m) {
      if (p === patterns[0]) return str;
      if (p === patterns[1]) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      if (p === patterns[2]) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    }
  }
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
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

export async function parseExpenseExcel(file: File): Promise<ImportParseResult> {
  const warnings: string[] = [];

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

  const categories: ParsedCategory[] = [];
  const expenses: ParsedExpense[] = [];

  let headerRowIdx = -1;
  let headers: string[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i].map(c => String(c ?? "").trim());
    if (row.some(c => /LAK|USD|CNY|VND|THB|ງົບ|ຈ່າຍ|ລວມ|budget|actual/i.test(c))) {
      headerRowIdx = i;
      headers = row;
      break;
    }
  }

  if (headerRowIdx === -1) {
    warnings.push("ບໍ່ພົບແຖວຫົວຂໍ້ (header) ທີ່ຊັດເຈນ — ຈະໃຊ້ການຄາດເດົາ");
  }

  let inExpenseSection = false;
  let currentCategoryHint = "";
  let expenseDayCounter = 0;

  const dataRows = headerRowIdx >= 0 ? rawRows.slice(headerRowIdx + 1) : rawRows.slice(5);

  for (const rawRow of dataRows) {
    const row = rawRow.map(c => String(c ?? "").trim());
    const firstCell = row[0] || row[1] || "";
    if (!firstCell && row.every(c => !c)) continue;

    if (SECTION_VI_RE.test(firstCell)) {
      inExpenseSection = true;
      continue;
    }

    const romanMatch = firstCell.match(ROMAN_NUMERAL_RE);
    if (romanMatch && !inExpenseSection) {
      const label = firstCell.replace(ROMAN_NUMERAL_RE, "").trim() ||
        row.slice(1).find(c => c) || "";

      if (/ເງິນແຮ|advance|wallet|ວົງເງິນ/i.test(firstCell + label)) {
        const found = detectCurrency(
          Object.fromEntries(headers.map((h, i) => [h, row[i]])),
          headers
        );
        if (found) {
          categories.push({ categoryName: "ເງິນແຮ (Advance)", allocatedAmount: found.amount, currency: found.currency });
          currentCategoryHint = "ເງິນແຮ (Advance)";
        }
      } else {
        const found = detectCurrency(
          Object.fromEntries(headers.map((h, i) => [h, row[i]])),
          headers
        );
        categories.push({
          categoryName: label || `ໝວດ ${romanMatch[1]}`,
          allocatedAmount: found?.amount ?? 0,
          currency: found?.currency ?? baseCurrency,
        });
        currentCategoryHint = label || `ໝວດ ${romanMatch[1]}`;
      }
      continue;
    }

    if (inExpenseSection) {
      const numberedMatch = firstCell.match(/^\d+[\s.)]/);
      if (!numberedMatch && !firstCell) continue;

      const descCell = row.find((c, i) => i > 0 && c && !/^\d+$/.test(c)) || firstCell;

      const rowObj: Record<string, unknown> = {};
      headers.forEach((h, i) => { rowObj[h] = row[i]; });

      const found = detectCurrency(rowObj, headers);
      if (!found && !isNoBillSheet) continue;

      const amountPaid = found?.amount ?? 0;
      const currency = found?.currency ?? baseCurrency;

      let expenseDate = startDate;
      for (const cell of row) {
        const d = parseDate(cell);
        if (d && d >= startDate && d <= endDate) {
          expenseDate = d;
          break;
        }
      }

      if (!expenseDate) {
        expenseDayCounter++;
        const d = new Date(startDate);
        d.setDate(d.getDate() + expenseDayCounter - 1);
        expenseDate = d.toISOString().slice(0, 10);
      }

      const remarkIdx = headers.findIndex(h => /remark|ໝາຍເຫດ|note/i.test(h));
      const remark = remarkIdx >= 0 ? row[remarkIdx] : "";

      const budgetIdx = headers.findIndex(h => /budget|ງົບ|ຕັ້ງຕົ້ນ/i.test(h));
      const budgetVal = budgetIdx >= 0 ? parseFloat(String(row[budgetIdx]).replace(/,/g, "")) : NaN;

      const exchangeRate = (() => {
        const r = exchangeRates.find(e => e.currency === currency);
        return r?.rate ?? (currency === baseCurrency ? 1 : 1);
      })();

      expenses.push({
        description: descCell || "ລາຍຈ່າຍ",
        expenseDate,
        amountPaid,
        budgetAmount: !isNaN(budgetVal) && budgetVal > 0 ? budgetVal : undefined,
        currency,
        exchangeRate,
        isNoBill: isNoBillSheet,
        remark: remark || undefined,
        categoryHint: currentCategoryHint,
      });
    }
  }

  if (categories.length === 0) {
    warnings.push("ບໍ່ພົບໝວດງົບ (I–V) — ຈະສ້າງໝວດ 'ທົ່ວໄປ' ໃຫ້ອັດຕະໂນມັດ");
    categories.push({ categoryName: "ທົ່ວໄປ", allocatedAmount: 0, currency: baseCurrency });
  }

  if (expenses.length === 0) {
    warnings.push("ບໍ່ພົບລາຍຈ່າຍ (VI) — ກວດເບິ່ງໂຄງສ້າງໄຟລ໌");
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
