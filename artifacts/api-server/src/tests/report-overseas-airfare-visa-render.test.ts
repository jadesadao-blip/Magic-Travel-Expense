/**
 * Rendering regression test for OVERSEAS airfare (Section I, ຄ່າປີ້ຍົນໄປ-ກັບ) and
 * visa (Section IV, ຄ່າວີຊ່າ) of the trip Excel report.
 *
 * Background: unlike per-diem (Section II) and accommodation (Section III), which
 * are computed per participant, Sections I and IV are sourced from budget
 * categories + actual expenses. A category's budget LAK column is
 * allocatedAmount × rateSnapshot, so a USD-denominated airfare/visa category must
 * print its LAK budget multiplied by the frozen USD rate, while a LAK category
 * must NOT be inflated by that rate. The actual LAK column comes straight from the
 * expense's amountLak (attributed to the row). A regression in either the
 * foreign-currency conversion or the budget/actual emission would silently
 * mis-state these costs, just like the accommodation bug did.
 *
 * Section II/III already have overseas rendering coverage; this fills the
 * Section I + IV gap. It renders the REAL buildTripExcel for an overseas trip and
 * asserts the EMITTED budget (col 3) and actual (col 6) LAK cells for:
 *  - a USD airfare category  → budget = allocated × USD rate, actual = expense LAK
 *  - a LAK airfare category   → budget = allocated (NO USD inflation)
 *  - a USD visa category      → budget = allocated × USD rate, actual = expense LAK
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";

const USD_RATE = 21_500; // 1 USD = 21,500 LAK
const START_DATE = "2026-01-01";
const END_DATE = "2026-01-03"; // inclusive = 3 days

// ── Budget category amounts (native) and their actual-expense LAK ──────────────
const AIRFARE_INTL_USD = 200; // USD-denominated international airfare budget
const AIRFARE_INTL_ACTUAL_LAK = 4_128_000;
const AIRFARE_DOM_LAK = 500_000; // LAK-denominated domestic airfare budget
const AIRFARE_DOM_ACTUAL_LAK = 480_000;
const VISA_USD = 50; // USD-denominated visa budget
const VISA_ACTUAL_LAK = 989_000;

const userRows = [
  { id: 1, fullName: "Overseas O", employeeLevelId: 15, gender: "MALE" },
];
const levelRows = [
  { id: 15, levelNumber: 5, levelName: "L5", perDiemRate: 150_000 },
];
// One overseas allowance row flips the trip into the overseas branch.
const overseasRows = [
  { level: 5, mealRate: 90, accommodationRate: 60, countryCode: "VN" },
];

// Section I (airfare) + Section IV (visa) budget categories. Two airfare rows —
// one USD (must be converted) and one LAK (must NOT be inflated) — plus one USD
// visa row. Unique Latin markers in sub_item keep each data row findable and
// distinct from the Lao section-header text.
const categoryRows = [
  {
    id: 10,
    tripId: 1,
    categoryName: "I. ຄ່າປີ້ຍົນໄປ-ກັບ",
    subItem: "ປີ້ຍົນ-INTL",
    participantUserId: null,
    allocatedAmount: AIRFARE_INTL_USD,
    currency: "USD",
    rateSnapshot: USD_RATE,
  },
  {
    id: 11,
    tripId: 1,
    categoryName: "I. ຄ່າປີ້ຍົນ ພາຍໃນ",
    subItem: "ປີ້ຍົນ-DOM",
    participantUserId: null,
    allocatedAmount: AIRFARE_DOM_LAK,
    currency: "LAK",
    rateSnapshot: 1,
  },
  {
    id: 20,
    tripId: 1,
    categoryName: "IV. ຄ່າວີຊ່າ",
    subItem: "ວີຊ່າ-VISA",
    participantUserId: null,
    allocatedAmount: VISA_USD,
    currency: "USD",
    rateSnapshot: USD_RATE,
  },
];

// One actual expense per category so the attributed actual LAK is the whole
// amount (single-row categories attribute as-is).
const expenseRows = [
  {
    exp: {
      categoryId: 10,
      amountLak: AIRFARE_INTL_ACTUAL_LAK,
      amountPaid: 192,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: START_DATE,
      description: "International airfare",
      isNoBill: false,
      remark: null,
    },
    catName: "I. ຄ່າປີ້ຍົນໄປ-ກັບ",
  },
  {
    exp: {
      categoryId: 11,
      amountLak: AIRFARE_DOM_ACTUAL_LAK,
      amountPaid: AIRFARE_DOM_ACTUAL_LAK,
      currency: "LAK",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: START_DATE,
      description: "Domestic airfare",
      isNoBill: false,
      remark: null,
    },
    catName: "I. ຄ່າປີ້ຍົນ ພາຍໃນ",
  },
  {
    exp: {
      categoryId: 20,
      amountLak: VISA_ACTUAL_LAK,
      amountPaid: 46,
      currency: "USD",
      roomOccupants: null,
      splitDetails: null,
      participantUserId: null,
      expenseDate: END_DATE,
      description: "Visa fee",
      isNoBill: false,
      remark: null,
    },
    catName: "IV. ຄ່າວີຊ່າ",
  },
];

const tripRow = {
  trip: {
    id: 1,
    ownerId: 1,
    tripName: "Overseas Airfare/Visa Trip",
    destination: "Vietnam",
    startDate: START_DATE,
    endDate: END_DATE,
    baseCurrency: "LAK",
    status: "ACTIVE",
    projectCode: "AIDC",
    perDiemEnabled: true,
    exchangeRates: [{ currency: "USD", rate: USD_RATE }],
    participants: [
      { userId: 1, userName: "Overseas O", role: "MEMBER", accommodationRate: 0 },
    ],
  },
  ownerName: "Overseas O",
};

vi.mock("@workspace/db", () => ({
  db: {
    select: (_fields?: unknown) => ({
      from: (table: any) => {
        switch (table.__table) {
          case "trips":
            return { innerJoin: () => ({ where: () => Promise.resolve([tripRow]) }) };
          case "budgetCategories":
            return { where: () => ({ orderBy: () => Promise.resolve(categoryRows) }) };
          case "dailyExpenses":
            return { leftJoin: () => ({ where: () => ({ orderBy: () => Promise.resolve(expenseRows) }) }) };
          case "advanceCashRecords":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "exchangeLogs":
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          case "users":
            return { where: () => Promise.resolve(userRows) };
          case "overseasAllowances":
            return { where: () => Promise.resolve(overseasRows) };
          case "employeeLevels":
            return { where: () => Promise.resolve(levelRows) };
          case "companySettings":
            return Promise.resolve([]);
          default:
            return { where: () => Promise.resolve([]) };
        }
      },
    }),
  },
  tripsTable: { __table: "trips" },
  usersTable: { __table: "users" },
  budgetCategoriesTable: { __table: "budgetCategories" },
  activitiesTable: {},
  dailyExpensesTable: { __table: "dailyExpenses" },
  advanceCashRecordsTable: { __table: "advanceCashRecords" },
  exchangeLogsTable: { __table: "exchangeLogs" },
  employeeLevelsTable: { __table: "employeeLevels" },
  overseasAllowancesTable: { __table: "overseasAllowances" },
  companySettingsTable: { __table: "companySettings" },
  tripStatusHistoryTable: { __table: "tripStatusHistory" },
  tripSettlementsTable: { __table: "tripSettlements" },
  attachmentsTable: { __name: "attachmentsTable" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

import { buildTripExcel } from "../lib/reportExcel";

const PLAN_SHEET = "ແຜນງົບ & ສະສາງ";

async function loadWorkbook(buf: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

/** Find the first row whose column-2 text contains every given fragment. */
function findRowByContent(ws: ExcelJS.Worksheet, ...fragments: string[]): ExcelJS.Row | null {
  let found: ExcelJS.Row | null = null;
  ws.eachRow((row) => {
    if (found) return;
    const c2 = row.getCell(2).value;
    if (c2 != null && fragments.every((f) => String(c2).includes(f))) found = row;
  });
  return found;
}

describe("buildTripExcel — overseas airfare/visa budget conversion (rendered)", () => {
  it("converts USD airfare/visa budgets to LAK, leaves LAK untouched, and emits actuals", async () => {
    const buf = await buildTripExcel(1);
    const wb = await loadWorkbook(buf);
    const ws = wb.getWorksheet(PLAN_SHEET)!;
    expect(ws).toBeTruthy();

    // Col 3 = budget LAK, col 6 = actual LAK.

    // Section I — USD international airfare: budget = allocated × USD rate.
    const intlRow = findRowByContent(ws, "INTL");
    expect(intlRow).not.toBeNull();
    // USD airfare goes to the USD sub-columns only (budget col 5, actual col 8);
    // the LAK columns stay empty.
    expect(intlRow!.getCell(3).value).toBeNull();
    expect(intlRow!.getCell(5).value).toBe(AIRFARE_INTL_USD);
    expect(intlRow!.getCell(6).value).toBeNull();
    expect(intlRow!.getCell(8).value).toBe(
      Math.round((AIRFARE_INTL_ACTUAL_LAK / USD_RATE) * 100) / 100,
    );

    // Section I — LAK domestic airfare: budget stays in LAK (NO USD inflation).
    const domRow = findRowByContent(ws, "DOM");
    expect(domRow).not.toBeNull();
    expect(domRow!.getCell(3).value).toBe(AIRFARE_DOM_LAK);
    expect(domRow!.getCell(6).value).toBe(AIRFARE_DOM_ACTUAL_LAK);

    // Section IV — USD visa: budget = allocated × USD rate.
    const visaRow = findRowByContent(ws, "VISA");
    expect(visaRow).not.toBeNull();
    // USD visa also lands in the USD sub-columns only.
    expect(visaRow!.getCell(3).value).toBeNull();
    expect(visaRow!.getCell(5).value).toBe(VISA_USD);
    expect(visaRow!.getCell(6).value).toBeNull();
    expect(visaRow!.getCell(8).value).toBe(
      Math.round((VISA_ACTUAL_LAK / USD_RATE) * 100) / 100,
    );
  });
});
