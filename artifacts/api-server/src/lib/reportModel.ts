import {
  db,
  tripsTable,
  usersTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  advanceCashRecordsTable,
  employeeLevelsTable,
  overseasAllowancesTable,
  exchangeLogsTable,
  type Trip,
} from "@workspace/db";
import { eq, asc, and, isNull, inArray } from "drizzle-orm";
import { getCountryCode, getDestinationCurrency } from "../constants/destinations";
import { calculatePerDiem, type Gender, type PerDiemResult } from "./perDiem";
import { getCompanyInfo, type CompanyInfo } from "./companySettings";
import { attributeSpendByCategory, participantNameMap, toFiniteNumber } from "./tripData";

export interface EnrichedParticipant {
  userId: number | null;
  fullName: string;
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

export interface LedgerRow {
  date: string;
  description: string;
  amountLak: number;
  runningBalanceLak: number;
}

export interface MultiCurrencyLedgerRow {
  date: string;
  description: string;
  kind: "advance" | "exchange" | "expense";
  deltas: Record<string, number>;
  snapshot: Record<string, number>;
}

export interface ExpenseRow {
  date: string;
  description: string;
  categoryName: string | null;
  amountPaid: number;
  currency: string;
  amountLak: number;
  isNoBill: boolean;
  remark: string | null;
}

export interface AdvanceByCurrency {
  currency: string;
  amount: number;
  amountLak: number;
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
  advancesByCurrency: AdvanceByCurrency[];
  ledger: LedgerRow[];
  multiCurrencyLedger: MultiCurrencyLedgerRow[];
  ledgerCurrencies: string[];
  expenses: ExpenseRow[];
  noBillExpenses: ExpenseRow[];
  totals: {
    budgetLak: number;
    actualLak: number;
    remainingLak: number;
    advanceLak: number;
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

  const [categories, expenseRows, advanceRows, exchangeLogRows] = await Promise.all([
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
    db
      .select()
      .from(advanceCashRecordsTable)
      .where(eq(advanceCashRecordsTable.tripId, tripId))
      .orderBy(asc(advanceCashRecordsTable.givenAt)),
    db
      .select()
      .from(exchangeLogsTable)
      .where(eq(exchangeLogsTable.tripId, tripId))
      .orderBy(asc(exchangeLogsTable.exchangeDate), asc(exchangeLogsTable.id)),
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

  // ── Advances per currency ──────────────────────────────────────────────────
  const advMap = new Map<string, AdvanceByCurrency>();
  for (const a of advanceRows) {
    const cur = a.currency || "LAK";
    if (!advMap.has(cur)) advMap.set(cur, { currency: cur, amount: 0, amountLak: 0 });
    const e = advMap.get(cur)!;
    e.amount += toFiniteNumber(a.amount);
    e.amountLak += toFiniteNumber(a.amountLak);
  }
  const advancesByCurrency = Array.from(advMap.values());
  const advanceLak = advancesByCurrency.reduce((s, a) => s + a.amountLak, 0);

  // ── Expenses + no-bill + running ledger ────────────────────────────────────
  // Coerce the doublePrecision amount columns to finite numbers so a single
  // malformed row (Postgres float8 can hold 'NaN'/'Infinity') cannot poison the
  // actualLak total, the running cash-clearing ledger or the per-currency deltas.
  const expenses: ExpenseRow[] = expenseRows.map(({ exp, catName }) => ({
    date: typeof exp.expenseDate === "string" ? exp.expenseDate : String(exp.expenseDate),
    description: exp.description,
    categoryName: catName ?? null,
    amountPaid: toFiniteNumber(exp.amountPaid),
    currency: exp.currency,
    amountLak: toFiniteNumber(exp.amountLak),
    isNoBill: exp.isNoBill,
    remark: exp.remark ?? null,
  }));
  const noBillExpenses = expenses.filter((e) => e.isNoBill);

  let running = advanceLak;
  const ledger: LedgerRow[] = expenses.map((e) => {
    running -= e.amountLak;
    return {
      date: e.date,
      description: e.description,
      amountLak: e.amountLak,
      runningBalanceLak: running,
    };
  });

  // ── Multi-currency ledger (mirrors TripLedgerCard logic) ───────────────────
  const mcEvents: MultiCurrencyLedgerRow[] = [];

  // 1. Advances (IN) on the date each was given. Advances of the same currency
  //    received on the same date fold into one opening row; a later top-up on a
  //    different date renders as its own dated IN row that lifts the running
  //    balance from that date forward (rather than being collapsed to the start).
  const advByCurrencyDate = new Map<string, { date: string; currency: string; amount: number }>();
  for (const a of advanceRows) {
    const amount = toFiniteNumber(a.amount);
    if (amount === 0) continue;
    const cur = a.currency || "LAK";
    // givenAt is a timestamp-with-timezone column (Drizzle returns a Date object).
    // Normalize to YYYY-MM-DD so it sorts correctly against the date-only strings
    // used by expenseDate and exchangeDate. String(Date) yields "Mon Jan 02..."
    // which is NOT chronologically comparable with the YYYY-MM-DD date strings.
    const raw: Date | string | null | undefined = a.givenAt as Date | string | null | undefined;
    let dateStr: string;
    if (!raw) {
      dateStr = trip.startDate;
    } else if (raw instanceof Date) {
      dateStr = raw.toISOString().slice(0, 10);
    } else {
      // String path — handles "YYYY-MM-DD" or full ISO (e.g. serialized in tests)
      dateStr = String(raw).slice(0, 10);
    }
    const key = `${cur}__${dateStr}`;
    const existing = advByCurrencyDate.get(key);
    if (existing) existing.amount += amount;
    else advByCurrencyDate.set(key, { date: dateStr, currency: cur, amount });
  }
  for (const a of advByCurrencyDate.values()) {
    if (a.amount === 0) continue;
    mcEvents.push({
      date: a.date,
      description: `ກຸ້ມແຮທີ່ໄດ້ຮັບ (${a.currency})`,
      kind: "advance",
      deltas: { [a.currency]: a.amount },
      snapshot: {},
    });
  }

  // 2. Exchange log entries: fromCurrency OUT, toCurrency IN.
  for (const log of exchangeLogRows) {
    const dateStr = typeof log.exchangeDate === "string" ? log.exchangeDate : String(log.exchangeDate);
    const deltas: Record<string, number> = {};
    deltas[log.fromCurrency] = (deltas[log.fromCurrency] ?? 0) - log.fromAmount;
    deltas[log.toCurrency] = (deltas[log.toCurrency] ?? 0) + log.toAmount;
    mcEvents.push({
      date: dateStr,
      description: log.notes?.trim() ? log.notes.trim() : `ແລກ ${log.fromCurrency} → ${log.toCurrency}`,
      kind: "exchange",
      deltas,
      snapshot: {},
    });
  }

  // 3. Expenses (OUT) in their native currency.
  for (const e of expenses) {
    mcEvents.push({
      date: e.date,
      description: e.description || "ຄ່າໃຊ້ຈ່າຍ",
      kind: "expense",
      deltas: { [e.currency]: -e.amountPaid },
      snapshot: {},
    });
  }

  // Sort by date then kind weight (advance → exchange → expense).
  const kindWeight: Record<string, number> = { advance: 0, exchange: 1, expense: 2 };
  mcEvents.sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return (kindWeight[a.kind] ?? 0) - (kindWeight[b.kind] ?? 0);
  });

  // Collect currencies that actually move.
  const mcCurSet = new Set<string>();
  for (const e of mcEvents) {
    for (const [c, v] of Object.entries(e.deltas)) {
      if (v !== 0) mcCurSet.add(c);
    }
  }
  const ledgerCurrencies = Array.from(mcCurSet).sort((a, b) => {
    if (a === "LAK") return 1;
    if (b === "LAK") return -1;
    return a.localeCompare(b);
  });

  // Compute running snapshots per currency.
  const mcRunning: Record<string, number> = {};
  for (const c of ledgerCurrencies) mcRunning[c] = 0;
  const multiCurrencyLedger: MultiCurrencyLedgerRow[] = mcEvents.map((e) => {
    for (const [c, v] of Object.entries(e.deltas)) {
      mcRunning[c] = (mcRunning[c] ?? 0) + v;
    }
    return { ...e, snapshot: { ...mcRunning } };
  });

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
    advancesByCurrency,
    ledger,
    multiCurrencyLedger,
    ledgerCurrencies,
    expenses,
    noBillExpenses,
    totals: {
      budgetLak,
      actualLak,
      remainingLak: budgetLak - actualLak,
      advanceLak,
    },
  };
}
