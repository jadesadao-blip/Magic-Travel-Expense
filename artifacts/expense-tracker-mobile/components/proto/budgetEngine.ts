/**
 * Automatic budget generation for a travel plan.
 *
 * This is the policy engine: given who is travelling, where, and for how long,
 * it produces the per-diem, accommodation, and flight/visa lines that the
 * traveller would otherwise compute by hand. Kept pure and free of React so it
 * can be unit-tested — these numbers become real reimbursements, and a rooming
 * bug quietly overcharges the company on every trip.
 *
 * Rules implemented (from company policy):
 *  • Per-diem  — days × rate for the traveller's level; LAK domestic, USD
 *                overseas (rate varies by country and level tier). When a
 *                president travels the rate drops to 70% — for every non-
 *                president on a domestic trip, and for every female traveller
 *                (a female president included) on an overseas trip.
 *  • Lodging   — L7 and above get a single room; L1–L6 share, two per room,
 *                never mixing genders. Domestic rooms are priced at the
 *                highest-level occupant's entitlement; overseas rooms are
 *                entered by hand in USD, since foreign prices can't be estimated.
 *  • Flights   — one line per traveller, actual amount entered.
 *  • Visa      — same, overseas only.
 */

export type Gender = "MALE" | "FEMALE" | "UNSPECIFIED";
export type DestinationKind = "DOMESTIC" | "OVERSEAS";

export interface Participant {
  id: string;
  name: string;
  /** Employee level 1–8. 8 is president. */
  level: number;
  gender: Gender;
  /** External guests are costed at an equivalent employee level. */
  isGuest?: boolean;
}

/**
 * Level → domestic entitlement, in LAK per day / per night.
 * Mirrors the `employee_levels` table.
 */
export const DOMESTIC_RATES: Record<number, { perDiem: number; hotel: number }> = {
  1: { perDiem: 200_000, hotel: 450_000 },
  2: { perDiem: 250_000, hotel: 450_000 },
  3: { perDiem: 300_000, hotel: 500_000 },
  4: { perDiem: 350_000, hotel: 600_000 },
  5: { perDiem: 400_000, hotel: 600_000 },
  6: { perDiem: 450_000, hotel: 750_000 },
  7: { perDiem: 550_000, hotel: 850_000 },
  8: { perDiem: 600_000, hotel: 1_080_000 },
};

/**
 * Overseas per-diem, in USD per person per day, indexed by level tier.
 *
 * The policy groups levels into six tiers — L1, L2–3, L4–5, L6, L7, L8 — and
 * publishes a rate per country per tier. Accommodation is NOT here: overseas
 * hotel prices vary too much to estimate, so they are entered by hand per room.
 */
/** Maps a level to its tier index (0–5): L1, L2–3, L4–5, L6, L7, L8. */
function overseasTier(level: number): number {
  if (level >= 8) return 5;
  if (level >= 7) return 4;
  if (level >= 6) return 3;
  if (level >= 4) return 2;
  if (level >= 2) return 1;
  return 0;
}

/** Country → USD meal rate by tier [L1, L2–3, L4–5, L6, L7, L8]. */
export const OVERSEAS_MEAL: Record<string, readonly number[]> = {
  ໄທ: [50, 60, 70, 80, 90, 110],
  ມຽນມາ: [50, 60, 70, 80, 90, 110],
  ຫວຽດນາມ: [50, 60, 70, 80, 90, 110],
  ກຳປູເຈຍ: [50, 60, 70, 80, 90, 110],
  ຈີນ: [55, 65, 80, 90, 100, 120],
  ສິງກະໂປ: [60, 70, 85, 95, 105, 130],
  ຍີ່ປຸ່ນ: [70, 85, 100, 110, 120, 150],
  ເກົາຫຼີໃຕ້: [70, 85, 100, 110, 120, 150],
  ສະຫະລັດອາເມລິກາ: [70, 85, 100, 110, 120, 150],
  ຝຣັ່ງ: [70, 85, 100, 110, 120, 150],
};

/** Used for any country not in the table, grouped the same way by tier. */
export const OVERSEAS_FALLBACK: readonly number[] = [60, 70, 85, 95, 105, 130];

/** USD meal rate for a level travelling to a country. */
export function overseasMeal(country: string, level: number): number {
  const tiers = OVERSEAS_MEAL[country] ?? OVERSEAS_FALLBACK;
  return tiers[overseasTier(level)];
}

/** Reference nightly hotel guidance in USD, shown on the Policy screen only. */
export const OVERSEAS_HOTEL_GUIDE: Record<string, number> = {
  ໄທ: 60,
  ມຽນມາ: 55,
  ຫວຽດນາມ: 65,
  ຈີນ: 90,
  ສິງກະໂປ: 130,
  ຍີ່ປຸ່ນ: 150,
  ສະຫະລັດອາເມລິກາ: 160,
  ຝຣັ່ງ: 150,
};

const PRESIDENT_LEVEL = 8;
const PRESIDENT_REDUCTION = 0.7;
/** Occupants per shared room. */
const SHARED_ROOM_SIZE = 2;

/** Lao title markers that indicate a female traveller. */
const FEMALE_MARKERS = ["ນາງ", "ນ.", "ms.", "mrs.", "miss", "ທ້າວຍິງ"];

/**
 * Whether a participant counts as female for the 70% overseas rule.
 *
 * The stored gender wins; when it is unspecified the policy says to read the
 * title in front of the name (Ms./Mrs./Miss, or ນາງ in Lao). Guessing from a
 * bare name would be wrong more often than not, so an unmarked unspecified
 * traveller is treated as not-female — the full rate — rather than reduced.
 */
export function isFemale(p: Participant): boolean {
  if (p.gender === "FEMALE") return true;
  if (p.gender === "MALE") return false;
  const name = p.name.toLowerCase();
  return FEMALE_MARKERS.some((m) => name.includes(m.toLowerCase()));
}

/**
 * Per-diem multiplier for one traveller.
 *
 * The reduction only exists when a president is on the trip. Given that:
 *  • Domestic — everyone who is not the president is reduced to 70%.
 *  • Overseas — every female traveller (a female president included) is reduced;
 *    male travellers keep the full rate.
 */
export function perDiemMultiplier(
  p: Participant,
  kind: DestinationKind,
  presidentPresent: boolean,
): number {
  if (!presidentPresent) return 1;
  if (kind === "OVERSEAS") return isFemale(p) ? PRESIDENT_REDUCTION : 1;
  return p.level >= PRESIDENT_LEVEL ? 1 : PRESIDENT_REDUCTION;
}

export interface BudgetLine {
  /** Stable identity, so a typed amount survives re-renders. */
  id: string;
  /** Who the line is for; absent for whole-trip lines. */
  personName?: string;
  label: string;
  /** Quantity × unit, shown so the traveller can check the arithmetic. */
  detail: string;
  /** Computed estimate, or 0 for lines the user must fill in. */
  amount: number;
  currency: "LAK" | "USD";
  /**
   * Whether the traveller can type the real amount over the estimate.
   * Per-diem is `false` — it is pulled from policy by level and not negotiable.
   * Flights, lodging and visas are `true`: the estimate is a starting point,
   * and the actual ticket or invoice is what gets reimbursed.
   */
  editable?: boolean;
  /** Whether a supporting document (ticket, invoice) can be attached. */
  attachable?: boolean;
}

export interface BudgetCategory {
  name: string;
  lines: BudgetLine[];
  /** Sum per currency, since a trip can mix LAK and USD lines. */
  totals: { LAK: number; USD: number };
}

/**
 * Nights of accommodation for a trip.
 *
 * A 3-day trip is 2 nights: the traveller flies home on the last day. Counting
 * nights as days is the single most common way a travel budget is inflated.
 */
export function nightsBetween(days: number): number {
  return Math.max(0, days - 1);
}

/** Inclusive day count between two ISO dates. */
export function daysBetween(startIso: string, endIso: string): number {
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  const ms = end.getTime() - start.getTime();
  if (Number.isNaN(ms) || ms < 0) return 0;
  return Math.round(ms / 86_400_000) + 1;
}

export interface Room {
  occupants: Participant[];
  /** Nightly entitlement, taken from the highest-level occupant. */
  nightlyRate: number;
  kind: "SINGLE" | "SHARED";
}

/**
 * Assigns rooms.
 *
 * Senior travellers (L7+) each take a single room. Everyone else shares two to
 * a room, and sharing never crosses genders — travellers with an unspecified
 * gender are roomed among themselves rather than being assigned arbitrarily,
 * because guessing here is a real-world problem, not a rounding error.
 */
export function assignRooms(
  participants: readonly Participant[],
  kind: DestinationKind,
  _country?: string,
): Room[] {
  // Domestic rooms are priced from the level table. Overseas rooms are billed
  // at whatever the hotel actually charges, which the traveller enters per
  // room — so the estimate starts at 0 and the room line is left editable.
  const rate = (level: number) =>
    kind === "DOMESTIC" ? (DOMESTIC_RATES[level] ?? DOMESTIC_RATES[1]).hotel : 0;

  const rooms: Room[] = [];
  const seniors = participants.filter((p) => p.level >= 7);
  for (const p of seniors) {
    rooms.push({ occupants: [p], nightlyRate: rate(p.level), kind: "SINGLE" });
  }

  const juniors = participants.filter((p) => p.level < 7);
  for (const gender of ["MALE", "FEMALE", "UNSPECIFIED"] as const) {
    const group = juniors.filter((p) => p.gender === gender);
    for (let i = 0; i < group.length; i += SHARED_ROOM_SIZE) {
      const occupants = group.slice(i, i + SHARED_ROOM_SIZE);
      const topLevel = Math.max(...occupants.map((p) => p.level));
      // A lone traveller left over from an odd-numbered group still occupies a
      // whole room, but at the shared rate — they did not earn an upgrade.
      rooms.push({ occupants, nightlyRate: rate(topLevel), kind: "SHARED" });
    }
  }
  return rooms;
}

export interface BudgetInput {
  participants: readonly Participant[];
  kind: DestinationKind;
  /** Country name, for overseas rate lookup. */
  country?: string;
  days: number;
}

/** True when a president-level traveller is on the trip. */
export function hasPresident(participants: readonly Participant[]): boolean {
  return participants.some((p) => p.level >= PRESIDENT_LEVEL);
}

export function buildBudget(input: BudgetInput): BudgetCategory[] {
  const { participants, kind, country, days } = input;
  const nights = nightsBetween(days);
  const overseas = kind === "OVERSEAS";
  const currency = overseas ? "USD" : "LAK";
  const president = hasPresident(participants);

  // ── Per-diem — pulled from policy per level and destination, not editable ─
  const perDiemLines: BudgetLine[] = participants.map((p) => {
    const base = overseas
      ? overseasMeal(country ?? "", p.level)
      : (DOMESTIC_RATES[p.level] ?? DOMESTIC_RATES[1]).perDiem;
    const mult = perDiemMultiplier(p, kind, president);
    const rate = base * mult;
    const reduced = mult < 1;
    return {
      id: `pd:${p.id}`,
      personName: p.name,
      label: p.name,
      detail: `ລະດັບ ${p.level} · ${days} ວັນ × ${fmt(rate, currency)}${reduced ? " (70%)" : ""}`,
      amount: rate * days,
      currency,
    };
  });

  // ── Accommodation ────────────────────────────────────────────────────────
  // Domestic: policy estimate pre-filled, editable to the real invoice.
  // Overseas: no estimate — the traveller enters the actual USD room price.
  const rooms = assignRooms(participants, kind, country);
  const lodgingLines: BudgetLine[] = rooms.map((room, i) => ({
    id: `lodge:${i}`,
    label: room.occupants.map((o) => o.name).join(", "),
    detail: overseas
      ? `${room.kind === "SINGLE" ? "ຫ້ອງດ່ຽວ" : "ຫ້ອງລວມ"} · ${nights} ຄືນ · ໃສ່ລາຄາ USD/ຫ້ອງ`
      : `${room.kind === "SINGLE" ? "ຫ້ອງດ່ຽວ" : "ຫ້ອງລວມ"} · ${nights} ຄືນ × ${fmt(
          room.nightlyRate,
          currency,
        )} (ໂດຍປະມານ)`,
    amount: room.nightlyRate * nights,
    currency,
    editable: true,
    attachable: true,
  }));

  // ── Flights and visas — one line per traveller, real amount + document ───
  const flightLines: BudgetLine[] = participants.map((p) => ({
    id: `flight:${p.id}`,
    personName: p.name,
    label: p.name,
    detail: "ໃສ່ຄ່າປີ້ຍົນຕົວຈິງ",
    amount: 0,
    currency: "LAK",
    editable: true,
    attachable: true,
  }));

  const categories: BudgetCategory[] = [
    // Named "ອັດຕາກິນ" to match the term used elsewhere in the system; the
    // parenthetical keeps it findable for anyone who knows it as ເບ້ຍລ້ຽງ.
    { name: "ອັດຕາກິນ (ເບ້ຍລ້ຽງ)", lines: perDiemLines, totals: sumLines(perDiemLines) },
    { name: "ຄ່າທີ່ພັກ", lines: lodgingLines, totals: sumLines(lodgingLines) },
    { name: "ຄ່າປີ້ຍົນ", lines: flightLines, totals: sumLines(flightLines) },
  ];

  if (overseas) {
    const visaLines: BudgetLine[] = participants.map((p) => ({
      id: `visa:${p.id}`,
      personName: p.name,
      label: p.name,
      detail: "ໃສ່ຄ່າວີຊາຕົວຈິງ",
      amount: 0,
      currency: "LAK",
      editable: true,
      attachable: true,
    }));
    categories.push({ name: "ຄ່າວີຊາ", lines: visaLines, totals: sumLines(visaLines) });
  }

  // Costs incurred before departure — registration, insurance, printing. One
  // whole-trip line rather than per person, since these are rarely split.
  const prepaidLines: BudgetLine[] = [
    {
      id: "prepaid",
      label: "ຄ່າລົງທະບຽນ / ປະກັນໄພ / ອື່ນໆ",
      detail: "ໃສ່ຈຳນວນເງິນເອງ",
      amount: 0,
      currency: "LAK",
      editable: true,
      attachable: true,
    },
  ];
  categories.push({
    name: "ຄ່າໃຊ້ຈ່າຍກ່ອນເດີນທາງ",
    lines: prepaidLines,
    totals: sumLines(prepaidLines),
  });

  // Petty cash carried for incidentals. Drawn down by expenses filed against
  // the ເງິນເບີກລ່ວງໜ້າ category during the trip.
  const advanceLines: BudgetLine[] = [
    {
      id: "advance",
      label: "ເງິນສົດຕິດຕົວ",
      detail: "ຮັບຮອງ VIP · ທິບ · ຊັກເຄື່ອງ",
      amount: 0,
      currency: "LAK",
      editable: true,
    },
  ];
  categories.push({
    name: "ເງິນເບີກລ່ວງໜ້າ",
    lines: advanceLines,
    totals: sumLines(advanceLines),
  });

  return categories;
}

/** Sums a set of lines per currency. */
export function sumLines(lines: readonly BudgetLine[]): { LAK: number; USD: number } {
  return {
    LAK: lines.filter((l) => l.currency === "LAK").reduce((a, l) => a + l.amount, 0),
    USD: lines.filter((l) => l.currency === "USD").reduce((a, l) => a + l.amount, 0),
  };
}

/**
 * Overlays the traveller's entered amounts on the generated budget.
 *
 * `amounts` is keyed by line id; a present key wins over the estimate, so a
 * blank flight line becomes its real ticket price and a pre-filled hotel line
 * becomes the actual invoice. Category and grand totals recompute from the
 * result, which is what keeps the sticky footer honest as the user types.
 */
export function applyAmounts(
  categories: readonly BudgetCategory[],
  amounts: Record<string, number>,
): BudgetCategory[] {
  return categories.map((c) => {
    const lines = c.lines.map((l) =>
      Object.prototype.hasOwnProperty.call(amounts, l.id)
        ? { ...l, amount: amounts[l.id] }
        : l,
    );
    return { ...c, lines, totals: sumLines(lines) };
  });
}

/** Grand total per currency across every generated category. */
export function budgetTotals(categories: readonly BudgetCategory[]) {
  return categories.reduce(
    (acc, c) => ({ LAK: acc.LAK + c.totals.LAK, USD: acc.USD + c.totals.USD }),
    { LAK: 0, USD: 0 },
  );
}

/** Converts a mixed-currency budget to a single LAK estimate. */
export function estimateLak(
  totals: { LAK: number; USD: number },
  usdRate: number,
): number {
  return totals.LAK + totals.USD * usdRate;
}

function fmt(value: number, currency: "LAK" | "USD"): string {
  return currency === "USD"
    ? `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`
    : `${Math.round(value).toLocaleString("en-US")} ₭`;
}
