import { TRIPS, type MockTrip, type Status } from "@/components/proto/mockData";

/**
 * Every figure the dashboard shows, derived from the trip list.
 *
 * WHY DERIVATION, NOT FIXTURES
 * ────────────────────────────
 * The brief was explicit that the cards must be *correct*. Hand-written totals
 * drift the moment a trip is added or an expense is filed, and a dashboard that
 * contradicts the list beneath it destroys trust in every other number on the
 * screen. So nothing here is typed in: each figure is computed from the same
 * `trips` array the list renders, which makes disagreement impossible.
 *
 * Each summary carries BOTH a count and an amount, because "5 trips" and
 * "45,000,000 ₭" answer different questions and finance staff need both.
 */

export interface Totals {
  /** Number of records. */
  count: number;
  /** Sum in LAK. */
  amountLak: number;
}

const empty = (): Totals => ({ count: 0, amountLak: 0 });

function add(t: Totals, amount: number): Totals {
  return { count: t.count + 1, amountLak: t.amountLak + amount };
}

/** Destinations treated as domestic. Everything else counts as overseas. */
const DOMESTIC_MARKER = "ລາວ";

export function isDomestic(trip: MockTrip): boolean {
  return trip.place.startsWith(DOMESTIC_MARKER);
}

/** Country label, taken from the "Country · City" convention in `place`. */
export function countryOf(trip: MockTrip): string {
  return trip.place.split("·")[0].trim();
}

export interface DashboardData {
  /** Headline: everything spent across all trips. */
  spent: Totals;
  /** Budget allocated across all trips, for the against-budget comparison. */
  budgetLak: number;
  /** Trips the traveller must act on: active or sent back. */
  needsAction: Totals;
  /** Trips waiting on a manager. */
  awaitingApproval: Totals;
  /** Approved, waiting on finance to pay out. */
  awaitingPayment: Totals;
  /** Fully settled. */
  settled: Totals;
  /** Trips whose spend exceeds their budget. */
  overBudget: Totals;
  /** Spend per month, Jan–Dec, index 0 = January. */
  monthly: number[];
  /** Spend by expense category, largest first. */
  byCategory: { label: string; amountLak: number; count: number; share: number }[];
  /** Spend by destination country, largest first. */
  byCountry: { label: string; amountLak: number; count: number; domestic: boolean }[];
  /** Domestic vs overseas split. */
  domestic: Totals;
  overseas: Totals;
}

/** Month index for a trip, parsed from the Lao month name in `dates`. */
const LAO_MONTHS = [
  "ມັງກອນ",
  "ກຸມພາ",
  "ມີນາ",
  "ເມສາ",
  "ພຶດສະພາ",
  "ມິຖຸນາ",
  "ກໍລະກົດ",
  "ສິງຫາ",
  "ກັນຍາ",
  "ຕຸລາ",
  "ພະຈິກ",
  "ທັນວາ",
];

export const MONTH_SHORT = [
  "ມ.ກ",
  "ກ.ພ",
  "ມີ.ນ",
  "ມ.ສ",
  "ພ.ພ",
  "ມິ.ຖ",
  "ກ.ລ",
  "ສ.ຫ",
  "ກ.ຍ",
  "ຕ.ລ",
  "ພ.ຈ",
  "ທ.ວ",
];

function monthIndexOf(trip: MockTrip): number {
  const found = LAO_MONTHS.findIndex((m) => trip.dates.includes(m));
  // Trips created in-session carry a relative date ("ມື້ນີ້ – ອາທິດໜ້າ"); put
  // them in the current month rather than dropping them from the chart.
  return found >= 0 ? found : new Date().getMonth();
}

export function buildDashboard(trips: readonly MockTrip[] = TRIPS): DashboardData {
  const spent = trips.reduce<Totals>((t, trip) => add(t, trip.spentLak), empty());
  const budgetLak = trips.reduce((sum, t) => sum + t.budgetLak, 0);

  const byStatus = (match: (s: Status) => boolean) =>
    trips.filter((t) => match(t.status)).reduce<Totals>((t, trip) => add(t, trip.spentLak), empty());

  const monthly = Array.from({ length: 12 }, () => 0);
  for (const trip of trips) monthly[monthIndexOf(trip)] += trip.spentLak;

  // Category totals come from the individual expenses where a trip has them.
  // Trips with no itemised expenses still contribute their total under a
  // catch-all, so the category chart always sums to the headline figure —
  // a pie that silently omits a third of the money is worse than no pie.
  const catMap = new Map<string, Totals>();
  for (const trip of trips) {
    const itemised = trip.expenses.reduce((sum, e) => sum + e.amountLak, 0);
    for (const e of trip.expenses) {
      catMap.set(e.category, add(catMap.get(e.category) ?? empty(), e.amountLak));
    }
    const remainder = trip.spentLak - itemised;
    if (remainder > 0) {
      // Spread the unitemised balance across the trip's known category mix so
      // the chart reflects real shape. Falls back to a single bucket only when
      // a trip declares no mix at all.
      const mix = trip.mix;
      if (mix) {
        for (const [label, share] of Object.entries(mix)) {
          const prev = catMap.get(label) ?? empty();
          catMap.set(label, {
            count: prev.count + 1,
            amountLak: prev.amountLak + remainder * share,
          });
        }
      } else {
        const prev = catMap.get("ອື່ນໆ") ?? empty();
        catMap.set("ອື່ນໆ", { count: prev.count + 1, amountLak: prev.amountLak + remainder });
      }
    }
  }
  const byCategory = [...catMap.entries()]
    .map(([label, t]) => ({
      label,
      amountLak: t.amountLak,
      count: t.count,
      share: spent.amountLak ? t.amountLak / spent.amountLak : 0,
    }))
    .sort((a, b) => b.amountLak - a.amountLak);

  const countryMap = new Map<string, Totals & { domestic: boolean }>();
  for (const trip of trips) {
    const key = countryOf(trip);
    const prev = countryMap.get(key) ?? { ...empty(), domestic: isDomestic(trip) };
    countryMap.set(key, {
      count: prev.count + 1,
      amountLak: prev.amountLak + trip.spentLak,
      domestic: prev.domestic,
    });
  }
  const byCountry = [...countryMap.entries()]
    .map(([label, t]) => ({ label, amountLak: t.amountLak, count: t.count, domestic: t.domestic }))
    .sort((a, b) => b.amountLak - a.amountLak);

  const domestic = trips
    .filter(isDomestic)
    .reduce<Totals>((t, trip) => add(t, trip.spentLak), empty());
  const overseas = trips
    .filter((t) => !isDomestic(t))
    .reduce<Totals>((t, trip) => add(t, trip.spentLak), empty());

  return {
    spent,
    budgetLak,
    needsAction: byStatus((s) => s === "ACTIVE" || s === "REJECTED" || s === "DRAFT"),
    awaitingApproval: byStatus((s) => s === "SUBMITTED"),
    awaitingPayment: byStatus((s) => s === "APPROVED"),
    settled: byStatus((s) => s === "CLEARED"),
    overBudget: trips
      .filter((t) => t.spentLak > t.budgetLak)
      .reduce<Totals>((t, trip) => add(t, trip.spentLak - trip.budgetLak), empty()),
    monthly,
    byCategory,
    byCountry,
    domestic,
    overseas,
  };
}
