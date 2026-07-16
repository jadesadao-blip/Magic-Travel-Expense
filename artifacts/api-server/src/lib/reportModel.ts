import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  employeeLevelsTable,
  overseasAllowancesTable,
  type Trip,
} from "@workspace/db";
import { eq, asc, and, isNull, inArray } from "drizzle-orm";
import { getCountryCode, getDestinationCurrency } from "../constants/destinations";
import { calculatePerDiem, type Gender, type PerDiemResult } from "./perDiem";
import { buildPerDiemRoster } from "./perDiemExpenseGenerator";
import { getCompanyInfo, type CompanyInfo } from "./companySettings";
import { attributeSpendByCategory, participantNameMap, displayExpenseDescription, toFiniteNumber, dayNumberFor } from "./tripData";
import { isPreTripGroupExpense } from "./expenseGrouping";
import {
  computeReserveRemaining,
  isAdvanceCashCategory,
  type ReserveRemaining,
} from "./advanceCash";

export interface EnrichedParticipant {
  userId: number | null;
  fullName: string;
  /** Plan-time snapshot name (trip.participants userName) — per-diem budget
   * rows were created from this name, so plan matching must accept it even
   * after the user was renamed in the users table. */
  snapshotName: string;
  role: string;
  levelNumber: number;
  levelName: string;
  gender: Gender;
  mealRateUsd: number;
  accommodationRateNative: number;
  accommodationCurrency: "USD" | "LAK";
  accommodationPerNightLak: number;
  perDiemTotal: number;
  perDiemMultiplier: number;
  perDiemCurrency: "USD" | "LAK";
  perDiemFormula: string;
}

export interface SectionCategoryRow {
  categoryName: string;
  subItem: string | null;
  budgetLak: number;
  actualLak: number;
  // Native currency of the category (the currency it was actually planned/paid
  // in) plus the budget/actual expressed in that currency. The Excel export
  // records each amount ONLY in its paid currency column instead of converting
  // one figure into LAK + FCY + USD at once.
  currency: string;
  budgetNative: number;
  actualNative: number;
}

export interface SectionGroup {
  index: number; // 1..6, 0 = other
  roman: string;
  title: string;
  rows: SectionCategoryRow[];
  budgetLak: number;
  actualLak: number;
}

export interface ExpenseRow {
  date: string;
  /** 0 = pre-trip (prepaid/auto rows), 1..N = trip day — same rule as the
   * in-app timeline (isPreTripGroupExpense + dayNumberFor). */
  dayNumber: number;
  description: string;
  categoryName: string | null;
  amountPaid: number;
  currency: string;
  amountLak: number;
  isNoBill: boolean;
  remark: string | null;
}

export interface CurrencyConverter {
  rateOf: (currency: string) => number;
  toLak: (amount: number, currency: string) => number;
  fromLak: (amountLak: number, currency: string) => number;
}

export interface TripReportModel {
  trip: Trip;
  ownerName: string;
  company: CompanyInfo;
  projectCode: string;
  destination: string;
  fcy: string;
  days: number;
  isOverseas: boolean;
  tripHasPresident: boolean;
  convert: CurrencyConverter;
  participants: EnrichedParticipant[];
  sections: SectionGroup[];
  reserveRemaining: ReserveRemaining | null;
  expenses: ExpenseRow[];
  noBillExpenses: ExpenseRow[];
  totals: {
    budgetLak: number;
    actualLak: number;
    remainingLak: number;
  };
}

/**
 * Places a single amount into ONLY the currency column it was actually paid in.
 * The plan/certificate tables have three currency sub-columns (LAK | FCY | USD).
 * An amount must land in exactly one of them — never converted and written
 * across all three at once. Returns which sub-column to use (offset 0 = LAK,
 * 1 = FCY, 2 = USD) plus the value and whether it is a whole-LAK figure.
 * Any currency that is neither USD nor the trip's FCY falls back to the LAK
 * column using the LAK-equivalent figure so the amount is never dropped.
 */
export function currencySlot(
  fcy: string,
  currency: string,
  nativeAmount: number,
  lakAmount: number,
): { offset: 0 | 1 | 2; value: number; isLak: boolean } {
  if (currency === "USD") return { offset: 2, value: nativeAmount, isLak: false };
  if (currency !== "LAK" && currency === fcy)
    return { offset: 1, value: nativeAmount, isLak: false };
  return { offset: 0, value: lakAmount, isLak: true };
}

export function stripRoman(name: string): string {
  return (name ?? "").replace(/^(VI|IV|V|III|II|I)\.\s*/, "").trim();
}

export function levelLabel(levelNumber: number, levelName: string, role: string): string {
  let label = levelNumber > 0 ? `L${levelNumber}` : levelName || "";
  if (levelNumber === 8) label += " (ປະທານ)";
  else if (role) label += ` (${role})`;
  return label.trim();
}

function fmtDateShort(d: string | Date | null | undefined): string {
  if (!d) return "";
  if (typeof d === "string") return d.split("T")[0];
  return d.toISOString().split("T")[0];
}

export interface PlanRow {
  idx: number;
  content: string;
  currency: string;
  budgetNative: number;
  actualNative: number;
  budgetLak: number;
  actualLak: number;
}

export interface PlanSection {
  roman: string;
  title: string;
  rows: PlanRow[];
}

export interface PlanTable {
  sections: PlanSection[];
  /**
   * Per-column running totals for the 9 currency cells: budget/actual/remaining
   * (groups of 3) × LAK/FCY/USD. Each row contributes to exactly ONE column
   * within each group (the currency it was paid in) so column totals stay
   * meaningful instead of triple-counting a converted figure.
   */
  totals: number[];
}

/**
 * Builds the AIDC plan table (sections I–V with per-row currency placement and
 * per-currency grand totals) from the trip report model. This is the single
 * source of truth consumed by BOTH the Excel plan sheet and the PDF budget
 * section so their figures can never diverge.
 */
export function buildPlanTable(model: TripReportModel): PlanTable {
  const { trip, fcy, convert, participants, sections, days } = model;
  const nights = Math.max(days - 1, 0);
  const getSection = (i: number) => sections.find((s) => s.index === i);

  const totals = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const out: PlanSection[] = [];

  const addSection = (roman: string, title: string): PlanRow[] => {
    const rows: PlanRow[] = [];
    out.push({ roman, title, rows });
    return rows;
  };

  const addRow = (
    rows: PlanRow[],
    content: string,
    currency: string,
    budgetNative: number,
    actualNative: number,
    budgetLak: number,
    actualLak: number,
  ): void => {
    rows.push({
      idx: rows.length + 1,
      content,
      currency,
      budgetNative,
      actualNative,
      budgetLak,
      actualLak,
    });
    const b = currencySlot(fcy, currency, budgetNative, budgetLak);
    const a = currencySlot(fcy, currency, actualNative, actualLak);
    const r = currencySlot(fcy, currency, budgetNative - actualNative, budgetLak - actualLak);
    totals[b.offset] += b.value;
    totals[3 + a.offset] += a.value;
    totals[6 + r.offset] += r.value;
  };

  // Section I — Airfare (from budget categories + actual expenses)
  const rowsI = addSection("I", "ຄ່າປີ້ຍົນໄປ-ກັບ");
  const secI = getSection(1);
  if (secI && secI.rows.length > 0) {
    for (const r of secI.rows)
      addRow(rowsI, r.subItem || stripRoman(r.categoryName), r.currency, r.budgetNative, r.actualNative, r.budgetLak, r.actualLak);
  } else {
    for (const p of participants) addRow(rowsI, `${p.fullName} (ໄປ-ກັບ)`, "LAK", 0, 0, 0, 0);
  }

  // Section II — Per-diem (computed per participant, filtered by the saved
  // plan via the same shared roster rule as perDiemExpenseGenerator —
  // buildPerDiemRoster — so the report and the generator can never disagree
  // about who gets a meal rate. No per-diem rows at all → empty section.)
  const rowsII = addSection("II", "ອັດຕາກິນຂອງພະນັກງານ");
  const secIIRows = getSection(2)?.rows ?? [];
  const perDiemRoster = buildPerDiemRoster(secIIRows.map((r) => r.subItem));
  for (const p of participants) {
    if (!perDiemRoster.includes(p.fullName, p.snapshotName)) continue;
    const budgetLak =
      p.perDiemCurrency === "USD" ? p.perDiemTotal * convert.rateOf("USD") : p.perDiemTotal;
    const content = `${p.fullName} (${levelLabel(p.levelNumber, p.levelName, p.role)}) ເດີນທາງ ${fmtDateShort(trip.startDate)}–${fmtDateShort(trip.endDate)} ${p.perDiemFormula}`;
    addRow(rowsII, content, p.perDiemCurrency, p.perDiemTotal, p.perDiemTotal, budgetLak, budgetLak);
  }

  // Section III — Accommodation (computed per participant/room)
  const rowsIII = addSection("III", "ຄ່າທີ່ພັກ ຂອງພະນັກງານ");
  for (const p of participants) {
    const accomLak = p.accommodationPerNightLak * nights;
    const accomNative = p.accommodationRateNative * nights;
    const rateStr =
      p.accommodationCurrency === "USD"
        ? `${p.accommodationRateNative}$`
        : `${Math.round(p.accommodationRateNative).toLocaleString()}₭`;
    const content = `${p.fullName} ເດີນທາງ ${fmtDateShort(trip.startDate)}–${fmtDateShort(trip.endDate)}, ອັດຕາ 1ມື້=${rateStr} × ${nights}ຄືນ`;
    addRow(rowsIII, content, p.accommodationCurrency, accomNative, accomNative, accomLak, accomLak);
  }

  // Section IV — Visa (from budget categories)
  const rowsIV = addSection("IV", "ຄ່າວີຊ່າ");
  const secIV = getSection(4);
  if (secIV && secIV.rows.length > 0) {
    for (const r of secIV.rows)
      addRow(rowsIV, r.subItem || stripRoman(r.categoryName), r.currency, r.budgetNative, r.actualNative, r.budgetLak, r.actualLak);
  }

  // Section V — Reserve / ເງິນແຮ (from budget categories)
  const rowsV = addSection("V", "ເງິນແຮ");
  const secV = getSection(5);
  if (secV && secV.rows.length > 0) {
    for (const r of secV.rows)
      addRow(rowsV, r.subItem || stripRoman(r.categoryName), r.currency, r.budgetNative, r.actualNative, r.budgetLak, r.actualLak);
  }

  return { sections: out, totals };
}

export interface CurrencySummaryBlock {
  /** Currency label shown in the summary ("LAK", "USD", or the trip FCY). */
  cur: string;
  isLak: boolean;
  budget: number;
  spent: number;
  remaining: number;
  /**
   * Kip-equivalent figures (via model.convert.toLak at the trip's configured
   * rate). null for LAK blocks and for kip-only trips (no equivalence line).
   */
  kipEquivalent: { budget: number; spent: number; remaining: number } | null;
}

export interface CurrencySummary {
  /**
   * True when the trip was disbursed only in kip: the summary keeps the plain
   * LAK layout (labels in "(ກີບ)") with no redundant equivalence lines.
   */
  kipOnly: boolean;
  blocks: CurrencySummaryBlock[];
}

/**
 * Builds the per-currency budget/spent/remaining summary blocks — one block
 * per currency the trip was actually disbursed in, from the shared plan-table
 * grand totals. This is the single source of truth consumed by BOTH the PDF's
 * Section 1 and the Excel plan sheet's summary block so the two exports can
 * never diverge on which currencies to show or their kip equivalents.
 */
export function buildCurrencySummary(
  model: TripReportModel,
  planTable: PlanTable,
): CurrencySummary {
  const t = planTable.totals;
  const fcy = model.fcy;
  const fcyLbl = fcy && fcy !== "LAK" && fcy !== "USD" ? fcy : "";

  const raw: { cur: string; b: number; a: number; r: number }[] = [];
  if (t[0] !== 0 || t[3] !== 0 || t[6] !== 0) raw.push({ cur: "LAK", b: t[0], a: t[3], r: t[6] });
  if (fcyLbl && (t[1] !== 0 || t[4] !== 0 || t[7] !== 0))
    raw.push({ cur: fcyLbl, b: t[1], a: t[4], r: t[7] });
  if (t[2] !== 0 || t[5] !== 0 || t[8] !== 0) raw.push({ cur: "USD", b: t[2], a: t[5], r: t[8] });

  const nonLak = raw.filter((c) => c.cur !== "LAK");
  if (nonLak.length === 0) {
    // Kip-only trip: plain LAK summary from the model's grand totals.
    const budget = model.totals.budgetLak;
    const spent = model.totals.actualLak;
    return {
      kipOnly: true,
      blocks: [
        { cur: "LAK", isLak: true, budget, spent, remaining: budget - spent, kipEquivalent: null },
      ],
    };
  }

  return {
    kipOnly: false,
    blocks: raw.map((c) => ({
      cur: c.cur,
      isLak: c.cur === "LAK",
      budget: c.b,
      spent: c.a,
      remaining: c.r,
      kipEquivalent:
        c.cur === "LAK"
          ? null
          : {
              budget: model.convert.toLak(c.b, c.cur),
              spent: model.convert.toLak(c.a, c.cur),
              remaining: model.convert.toLak(c.r, c.cur),
            },
    })),
  };
}

const SECTION_META: Record<number, { roman: string; title: string }> = {
  1: { roman: "I", title: "ຄ່າປີ້ຍົນໄປ-ກັບ" },
  2: { roman: "II", title: "ອັດຕາກິນຂອງພະນັກງານ" },
  3: { roman: "III", title: "ຄ່າທີ່ພັກ ຂອງພະນັກງານ" },
  4: { roman: "IV", title: "ຄ່າວີຊ່າ" },
  5: { roman: "V", title: "ເງິນແຮ" },
  6: { roman: "VI", title: "ສະສາງເງິນແຮ" },
  0: { roman: "", title: "ອື່ນໆ" },
};

export function sectionIndexOf(name: string): number {
  const n = (name ?? "").trim();
  if (/^VI[.\s]/.test(n) || n.includes("ສະສາງ")) return 6;
  if (/^V[.\s]/.test(n) || n.includes("ເງິນແຮ")) return 5;
  if (/^IV[.\s]/.test(n) || n.includes("ວີຊ່າ")) return 4;
  if (/^III[.\s]/.test(n) || n.includes("ທີ່ພັກ")) return 3;
  if (/^II[.\s]/.test(n) || n.includes("ອັດຕາກິນ")) return 2;
  if (/^I[.\s]/.test(n) || n.includes("ປີ້ຍົນ")) return 1;
  return 0;
}

function inclusiveDays(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  const diff = Math.floor((end - start) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : 1;
}

function makeConverter(rates: { currency: string; rate: number }[]): CurrencyConverter {
  const rateOf = (currency: string): number => {
    if (!currency || currency === "LAK") return 1;
    const r = rates.find((e) => e.currency === currency);
    return r && r.rate > 0 ? r.rate : 1;
  };
  return {
    rateOf,
    toLak: (amount, currency) => amount * rateOf(currency),
    fromLak: (amountLak, currency) => amountLak / rateOf(currency),
  };
}

/**
 * Builds the full data model used by both the Excel and PDF trip exports so the
 * two generators stay in sync. Loads the trip, participants (enriched with
 * level/gender/per-diem), budget categories grouped into AIDC sections I–VI,
 * actual expenses, advances per currency, and a running cash-clearing ledger.
 */
export async function buildTripReportModel(tripId: number): Promise<TripReportModel> {
  const [tripRow] = await db
    .select({ trip: tripsTable, ownerName: usersTable.fullName })
    .from(tripsTable)
    .innerJoin(usersTable, eq(tripsTable.ownerId, usersTable.id))
    .where(eq(tripsTable.id, tripId));
  if (!tripRow) throw new Error("Trip not found");
  const { trip, ownerName } = tripRow;

  const [categories, expenseRows] = await Promise.all([
    db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, tripId))
      .orderBy(asc(budgetCategoriesTable.id)),
    db
      .select({ exp: dailyExpensesTable, catName: budgetCategoriesTable.categoryName })
      .from(dailyExpensesTable)
      .leftJoin(budgetCategoriesTable, eq(dailyExpensesTable.categoryId, budgetCategoriesTable.id))
      .where(and(eq(dailyExpensesTable.tripId, tripId), isNull(dailyExpensesTable.deletedAt)))
      .orderBy(asc(dailyExpensesTable.expenseDate), asc(dailyExpensesTable.id)),
  ]);

  const convert = makeConverter(trip.exchangeRates ?? []);
  const destination = trip.destination ?? "";
  const fcy = getDestinationCurrency(destination);
  const days = inclusiveDays(trip.startDate, trip.endDate);
  const company = await getCompanyInfo();

  // ── Participants (enriched) ────────────────────────────────────────────────
  const rawParticipants = (trip.participants ?? []) as {
    userId: number | null;
    userName: string;
    role: string;
    accommodationRate: number;
  }[];
  const userIds = rawParticipants
    .map((p) => p.userId)
    .filter((id): id is number => id != null);
  const countryCode = destination ? getCountryCode(destination) : null;

  const [userRows, overseasRows] = await Promise.all([
    userIds.length > 0
      ? db
          .select({
            id: usersTable.id,
            fullName: usersTable.fullName,
            employeeLevelId: usersTable.employeeLevelId,
            gender: usersTable.gender,
          })
          .from(usersTable)
          .where(inArray(usersTable.id, userIds))
      : Promise.resolve([]),
    countryCode
      ? db
          .select()
          .from(overseasAllowancesTable)
          .where(eq(overseasAllowancesTable.countryCode, countryCode))
      : Promise.resolve([]),
  ]);

  const levelIds = userRows
    .map((u) => u.employeeLevelId)
    .filter((id): id is number => id != null);
  const levelRows =
    levelIds.length > 0
      ? await db
          .select()
          .from(employeeLevelsTable)
          .where(inArray(employeeLevelsTable.id, levelIds))
      : [];

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const levelMap = new Map(levelRows.map((l) => [l.id, l]));
  const overseasByLevel = new Map(overseasRows.map((o) => [o.level, o]));
  const isOverseas = overseasRows.length > 0;
  const tripHasPresident = levelRows.some((l) => l.levelNumber === 8);

  const participants: EnrichedParticipant[] = rawParticipants.map((p) => {
    const user = p.userId != null ? userMap.get(p.userId) : null;
    const level = user?.employeeLevelId != null ? levelMap.get(user.employeeLevelId) : null;
    const levelNumber = level?.levelNumber ?? 0;
    const gender = ((user?.gender ?? "UNSPECIFIED") || "UNSPECIFIED") as Gender;
    const overseas = levelNumber > 0 ? overseasByLevel.get(levelNumber) : undefined;
    const mealRateUsd = overseas?.mealRate ?? 0;
    // Accommodation rate is USD when sourced from the overseas allowance table,
    // but LAK when it falls back to the participant's level rate (domestic).
    // Track the native value + its currency so conversion to LAK is correct in
    // both cases (previously a LAK rate was wrongly multiplied by the USD rate).
    const usedOverseasAccom = overseas != null;
    const accommodationCurrency: "USD" | "LAK" = usedOverseasAccom ? "USD" : "LAK";
    const accommodationRateNative = usedOverseasAccom
      ? overseas.accommodationRate
      : (p.accommodationRate ?? 0);
    const accommodationPerNightLak = usedOverseasAccom
      ? accommodationRateNative * convert.rateOf("USD")
      : accommodationRateNative;

    const pdRaw = calculatePerDiem({
      tripType: isOverseas ? "overseas" : "domestic",
      employeeLevel: levelNumber,
      gender,
      tripHasPresident,
      numberOfDays: days,
      mealRateUsd,
      mealRateLak: level?.perDiemRate ?? 0,
    });

    // Domestic president rule: when an L8 president is on a domestic trip, every
    // non-president's per-diem is reduced to 70%. calculatePerDiem's domestic
    // branch is intentionally left un-reduced (perDiemGenerator/per_diem_records
    // relies on its full-rate result), so the reduction is applied here to mirror
    // the auto-generated per-diem expense (perDiemExpenseGenerator) and the planned
    // budget. Without this the report would print 100% while actuals show 70%.
    const isPresident = levelNumber === 8;
    const domesticReduction =
      !isOverseas && tripHasPresident && !isPresident ? 0.7 : 1;
    const pd: PerDiemResult = {
      ...pdRaw,
      multiplier: pdRaw.multiplier * domesticReduction,
      totalAmount: pdRaw.totalAmount * domesticReduction,
    };

    const rateStr =
      pd.currency === "USD" ? `${pd.dailyRate}$` : `${Math.round(pd.dailyRate).toLocaleString()}₭`;
    const multStr = pd.multiplier !== 1 ? `*${Math.round(pd.multiplier * 100)}%` : "";
    const totalStr =
      pd.currency === "USD"
        ? `${pd.totalAmount.toFixed(2)}$`
        : `${Math.round(pd.totalAmount).toLocaleString()}₭`;
    const adjustedRate = pd.dailyRate * pd.multiplier;
    const adjustedStr =
      pd.multiplier !== 1
        ? pd.currency === "USD"
          ? `=${adjustedRate.toFixed(2)}$`
          : `=${Math.round(adjustedRate).toLocaleString()}₭`
        : "";
    const perDiemFormula = `ອັດຕາກິນ ${rateStr}${multStr}${adjustedStr}*${days}ມື້=${totalStr}`;

    return {
      userId: p.userId,
      fullName: user?.fullName ?? p.userName,
      snapshotName: p.userName,
      role: p.role,
      levelNumber,
      levelName: level?.levelName ?? "",
      gender,
      mealRateUsd,
      accommodationRateNative,
      accommodationCurrency,
      accommodationPerNightLak,
      perDiemTotal: pd.totalAmount,
      perDiemMultiplier: pd.multiplier,
      perDiemCurrency: pd.currency,
      perDiemFormula,
    };
  });

  // ── Actual spend per category ──────────────────────────────────────────────
  // Attribute each expense to the correct per-person / per-room budget row
  // (accommodation by room, flight/visa by split, auto per-diem by traveller)
  // so the report's per-row actuals match the trip detail page — in particular
  // so auto per-diem mis-stamped onto the first row in legacy data is corrected.
  const actualByCategory = attributeSpendByCategory(
    tripId,
    expenseRows.map(({ exp }) => ({
      categoryId: exp.categoryId,
      amountLak: exp.amountLak,
      roomOccupants: exp.roomOccupants ?? null,
      splitDetails: exp.splitDetails ?? null,
      participantUserId: exp.participantUserId ?? null,
    })),
    categories.map((c) => ({
      id: c.id,
      categoryName: c.categoryName,
      subItem: c.subItem ?? null,
      participantUserId: c.participantUserId ?? null,
    })),
    participantNameMap(rawParticipants),
  );

  // ── Sections (group budget categories I–VI) ────────────────────────────────
  const sectionMap = new Map<number, SectionGroup>();
  for (const cat of categories) {
    const idx = sectionIndexOf(cat.categoryName);
    const meta = SECTION_META[idx] ?? SECTION_META[0];
    if (!sectionMap.has(idx)) {
      sectionMap.set(idx, { index: idx, roman: meta.roman, title: meta.title, rows: [], budgetLak: 0, actualLak: 0 });
    }
    const group = sectionMap.get(idx)!;
    const budgetLak = toFiniteNumber(cat.allocatedAmount) * toFiniteNumber(cat.rateSnapshot ?? 1);
    const actualLak = actualByCategory.get(cat.id) ?? 0;
    const currency = cat.currency || "LAK";
    const budgetNative = toFiniteNumber(cat.allocatedAmount);
    const nativeRate = convert.rateOf(currency);
    const actualNative = currency === "LAK" || nativeRate <= 0 ? actualLak : actualLak / nativeRate;
    group.rows.push({
      categoryName: cat.categoryName,
      subItem: cat.subItem ?? null,
      budgetLak,
      actualLak,
      currency,
      budgetNative,
      actualNative,
    });
    group.budgetLak += budgetLak;
    group.actualLak += actualLak;
  }
  const sections = Array.from(sectionMap.values()).sort((a, b) => {
    const ai = a.index === 0 ? 99 : a.index;
    const bi = b.index === 0 ? 99 : b.index;
    return ai - bi;
  });

  // ── Expenses + no-bill ─────────────────────────────────────────────────────
  // Coerce the doublePrecision amount columns to finite numbers so a single
  // malformed row (Postgres float8 can hold 'NaN'/'Infinity') cannot poison the
  // actualLak total.
  const reportNameById = participantNameMap(rawParticipants);
  const expenses: ExpenseRow[] = expenseRows.map(({ exp, catName }) => ({
    date: typeof exp.expenseDate === "string" ? exp.expenseDate : String(exp.expenseDate),
    dayNumber: isPreTripGroupExpense(exp, catName)
      ? 0
      : dayNumberFor(
          trip.startDate,
          typeof exp.expenseDate === "string" ? exp.expenseDate : String(exp.expenseDate),
        ),
    description: displayExpenseDescription(exp, reportNameById),
    categoryName: catName ?? null,
    amountPaid: toFiniteNumber(exp.amountPaid),
    currency: exp.currency,
    amountLak: toFiniteNumber(exp.amountLak),
    isNoBill: exp.isNoBill,
    remark: exp.remark ?? null,
  }));
  const noBillExpenses = expenses.filter((e) => e.isNoBill);

  // ── Reserve remaining (single auto-derived figure) ─────────────────────────
  // The multi-currency advance-cash disbursement ledger has been retired. The
  // report now shows only the reserve remaining = reserve budget − reserve
  // actual spent, computed from the reserve category(ies) ("ເງິນແຮ" / "V.").
  const reserveSpentByCategory = new Map<number, number>();
  for (const { exp } of expenseRows) {
    if (exp.categoryId == null) continue;
    reserveSpentByCategory.set(
      exp.categoryId,
      (reserveSpentByCategory.get(exp.categoryId) ?? 0) + toFiniteNumber(exp.amountLak),
    );
  }
  const reserveRemaining: ReserveRemaining | null = computeReserveRemaining(
    categories
      .filter((c) => isAdvanceCashCategory(c.categoryName))
      .map((c) => {
        const rate = toFiniteNumber(c.rateSnapshot ?? 1);
        return {
          categoryName: c.categoryName,
          currency: c.currency ?? "LAK",
          allocatedAmount: toFiniteNumber(c.allocatedAmount),
          allocatedAmountLak: toFiniteNumber(c.allocatedAmount) * rate,
          spentAmount: reserveSpentByCategory.get(c.id) ?? 0,
        };
      }),
  );

  const budgetLak = sections.reduce((s, g) => s + g.budgetLak, 0);
  const actualLak = expenses.reduce((s, e) => s + e.amountLak, 0);

  return {
    trip,
    ownerName,
    company,
    projectCode: trip.projectCode ?? "",
    destination,
    fcy,
    days,
    isOverseas,
    tripHasPresident,
    convert,
    participants,
    sections,
    reserveRemaining,
    expenses,
    noBillExpenses,
    totals: {
      budgetLak,
      actualLak,
      remainingLak: budgetLak - actualLak,
    },
  };
}
