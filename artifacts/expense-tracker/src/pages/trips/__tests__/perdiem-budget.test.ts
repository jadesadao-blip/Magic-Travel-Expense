/**
 * Unit tests for the Section II (ອັດຕາກິນ) per-diem budget calculation in
 * the trip-creation page (`new.tsx`).
 *
 * These guard three subtle rules that are easy to break in future edits:
 *  1. Inclusive day count — per-diem days count BOTH the start and end date
 *     (07/06 → 09/06 = 3 days, not 2), while accommodation still uses NIGHTS
 *     (= 2 overnight stays).
 *  2. The L8-president 70% reduction — when an L8 president is on the trip,
 *     domestically every non-president gets 70% of their daily rate; overseas
 *     every female participant gets 70% (incl. the Ms/Mrs/Miss courtesy-title
 *     fallback when the gender field is missing).
 *  3. External-guest rows — participants with no chosen level stay editable
 *     (autoCalc: false) with any previously-entered amount preserved, and are
 *     never touched by the 70% rule. Guests who DO pick a level-equivalent
 *     auto-calc rate × days like an employee (but still skip the 70% rule).
 *
 * The functions under test are pure, so no DOM / network mocking is required.
 */

import { describe, it, expect } from "vitest";
import {
  computeTripDays,
  computeTripNights,
  getAutoSubItems,
  type OverseasAllowanceRow,
} from "../new";
import type { Participant, SubItem } from "../tripTypes";

const PER_DIEM_CATEGORY = "ອັດຕາກິນຂອງພະນັກງານ";
const FLIGHT_TICKET_CATEGORY = "ຄ່າປີ້ຍົນໄປ-ກັບ";

function makeParticipant(overrides: Partial<Participant> = {}): Participant {
  return {
    id: overrides.id ?? "p1",
    userId: overrides.userId ?? 1,
    userName: overrides.userName ?? "Somchai",
    role: overrides.role ?? "EMPLOYEE",
    perDiemRate: overrides.perDiemRate ?? 100_000,
    accommodationRate: overrides.accommodationRate ?? 0,
    levelNumber: overrides.levelNumber === undefined ? 3 : overrides.levelNumber,
    isExternalGuest: overrides.isExternalGuest,
    gender: overrides.gender,
  };
}

/** Parse a "1,234.56" formatted amount back into a number. */
function amountOf(item: SubItem): number {
  return Number(item.rawAmount.replace(/,/g, ""));
}

describe("computeTripDays / computeTripNights", () => {
  it("counts per-diem days inclusively (07/06 → 09/06 = 3)", () => {
    expect(computeTripDays("2026-06-07", "2026-06-09")).toBe(3);
  });

  it("counts accommodation nights as overnight stays (07/06 → 09/06 = 2)", () => {
    expect(computeTripNights("2026-06-07", "2026-06-09")).toBe(2);
  });

  it("returns 1 day / 1 night for a same-day trip (clamped minimum)", () => {
    expect(computeTripDays("2026-06-07", "2026-06-07")).toBe(1);
    expect(computeTripNights("2026-06-07", "2026-06-07")).toBe(1);
  });

  it("handles ISO datetime strings, not just plain dates", () => {
    expect(computeTripDays("2026-06-07T00:00:00", "2026-06-09T00:00:00")).toBe(3);
    expect(computeTripNights("2026-06-07T00:00:00", "2026-06-09T00:00:00")).toBe(2);
  });
});

describe("getAutoSubItems — per-diem 70% president reduction", () => {
  const noDbRows: OverseasAllowanceRow[] = [];

  it("applies no reduction when there is no L8 president (domestic)", () => {
    const participants = [
      makeParticipant({ id: "a", userName: "Somchai", levelNumber: 3, perDiemRate: 100_000 }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "domestic", "", noDbRows,
    );
    expect(items).toHaveLength(1);
    // 3 days × 100,000, no reduction
    expect(amountOf(items[0])).toBe(300_000);
    expect(items[0].autoCalc).toBe(true);
    expect(items[0].reducedByPresident).toBeUndefined();
  });

  it("domestic: every non-president gets 70% when an L8 president is present", () => {
    const participants = [
      makeParticipant({ id: "pres", userName: "President", levelNumber: 8, perDiemRate: 200_000 }),
      makeParticipant({ id: "staff", userName: "Staff", levelNumber: 3, perDiemRate: 100_000 }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "domestic", "", noDbRows,
    );
    const pres = items.find((i) => i.id === "pres-auto")!;
    const staff = items.find((i) => i.id === "staff-auto")!;
    // President keeps full rate: 3 × 200,000
    expect(amountOf(pres)).toBe(600_000);
    expect(pres.reducedByPresident).toBeUndefined();
    // Staff reduced to 70%: 3 × 100,000 × 0.7 = 210,000
    expect(amountOf(staff)).toBe(210_000);
    expect(staff.reducedByPresident).toBe(true);
  });

  it("overseas: only female participants get 70% when an L8 president is present", () => {
    const dbRows: OverseasAllowanceRow[] = [
      { id: 1, country: "Thailand", level: 8, mealRate: 100 },
      { id: 2, country: "Thailand", level: 3, mealRate: 100 },
    ];
    const participants = [
      makeParticipant({ id: "pres", userName: "President", levelNumber: 8, gender: "MALE" }),
      makeParticipant({ id: "male", userName: "Mr Bounmy", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "female", userName: "Noy", levelNumber: 3, gender: "FEMALE" }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 2, "international", "Thailand", dbRows,
    );
    const male = items.find((i) => i.id === "male-auto")!;
    const female = items.find((i) => i.id === "female-auto")!;
    // Male non-president: full overseas rate 2 × 100 = 200
    expect(amountOf(male)).toBe(200);
    expect(male.reducedByPresident).toBeUndefined();
    // Female: 70% → 2 × 100 × 0.7 = 140, with " · 70%" label
    expect(amountOf(female)).toBe(140);
    expect(female.reducedByPresident).toBe(true);
    expect(female.description).toContain("· 70%");
  });

  it("overseas: explicit MALE is never reduced even when the name has a female prefix", () => {
    // Stored gender wins over the courtesy-title heuristic: a participant whose
    // name starts with "Ms" but whose gender is explicitly MALE must NOT be
    // treated as female (no 70% reduction).
    const dbRows: OverseasAllowanceRow[] = [
      { id: 1, country: "Thailand", level: 8, mealRate: 100 },
      { id: 2, country: "Thailand", level: 3, mealRate: 100 },
    ];
    const participants = [
      makeParticipant({ id: "pres", userName: "President", levelNumber: 8, gender: "MALE" }),
      makeParticipant({ id: "male", userName: "Ms Bounmy", levelNumber: 3, gender: "MALE" }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 2, "international", "Thailand", dbRows,
    );
    const male = items.find((i) => i.id === "male-auto")!;
    // Full overseas rate 2 × 100 = 200, no reduction despite the "Ms" prefix.
    expect(amountOf(male)).toBe(200);
    expect(male.reducedByPresident).toBeUndefined();
  });

  it("overseas: detects female by Ms/Mrs/Miss title when gender is missing", () => {
    const dbRows: OverseasAllowanceRow[] = [
      { id: 1, country: "Thailand", level: 8, mealRate: 100 },
      { id: 2, country: "Thailand", level: 3, mealRate: 100 },
    ];
    const participants = [
      makeParticipant({ id: "pres", userName: "President", levelNumber: 8, gender: "MALE" }),
      makeParticipant({ id: "titled", userName: "Mrs Phonepaseuth", levelNumber: 3, gender: undefined }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 2, "international", "Thailand", dbRows,
    );
    const titled = items.find((i) => i.id === "titled-auto")!;
    // Recognised as female via the "Mrs" prefix → 70%: 2 × 100 × 0.7 = 140
    expect(amountOf(titled)).toBe(140);
    expect(titled.reducedByPresident).toBe(true);
  });

  it("does not apply the 70% reduction overseas when no president is present", () => {
    const dbRows: OverseasAllowanceRow[] = [
      { id: 2, country: "Thailand", level: 3, mealRate: 100 },
    ];
    const participants = [
      makeParticipant({ id: "female", userName: "Noy", levelNumber: 3, gender: "FEMALE" }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 2, "international", "Thailand", dbRows,
    );
    const female = items.find((i) => i.id === "female-auto")!;
    // No president → full rate even for a female participant
    expect(amountOf(female)).toBe(200);
    expect(female.reducedByPresident).toBeUndefined();
  });
});

describe("getAutoSubItems — overseas missing rate (no LAK-as-USD inflation)", () => {
  it("never applies the domestic LAK rate under the USD label when no overseas rate exists", () => {
    // Regression: an overseas trip whose country/level has no overseas_allowances
    // row used to fall back to the participant's domestic LAK per-diem rate while
    // still labelling the line USD — e.g. 800,000 LAK/day × 3 → "2,400,000 USD".
    const participants = [
      makeParticipant({ id: "p1", userName: "Mr Phou", levelNumber: 8, perDiemRate: 800_000 }),
    ];
    const items = getAutoSubItems(
      // Country absent from dbRows (and not in the hardcoded matrix).
      PER_DIEM_CATEGORY, participants, 3, "international", "ຫວຽດນາມ (Vietnam)", [],
    );
    const row = items.find((i) => i.id === "p1-auto")!;
    // The row must stay editable and blank — never the inflated LAK amount.
    expect(row.rawAmount).toBe("");
    expect(row.autoCalc).toBe(false);
    expect(row.currency).toBe("USD");
    expect(amountOf(row)).not.toBe(2_400_000);
  });

  it("preserves a previously-entered amount when the overseas rate is missing (edit-mode)", () => {
    const participants = [
      makeParticipant({ id: "p1", userName: "Mr Phou", levelNumber: 8, perDiemRate: 800_000 }),
    ];
    const existing: SubItem[] = [
      { id: "abcdef00-0000-0000-0000-000000000001", description: "Mr Phou", rawAmount: "300", currency: "USD", autoCalc: false },
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "international", "ຫວຽດນາມ (Vietnam)", [], existing,
    );
    const row = items.find((i) => i.id === "p1-auto")!;
    expect(row.rawAmount).toBe("300");
    expect(row.currency).toBe("USD");
    expect(row.autoCalc).toBe(false);
  });

  it("still auto-calculates the correct USD amount when the overseas rate IS present", () => {
    const dbRows: OverseasAllowanceRow[] = [
      { id: 1, country: "ຫວຽດນາມ (Vietnam)", level: 8, mealRate: 100 },
    ];
    const participants = [
      makeParticipant({ id: "p1", userName: "Mr Phou", levelNumber: 8, perDiemRate: 800_000 }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "international", "ຫວຽດນາມ (Vietnam)", dbRows,
    );
    const row = items.find((i) => i.id === "p1-auto")!;
    // 3 days × 100 USD = 300 USD, NOT the 800,000 LAK rate.
    expect(amountOf(row)).toBe(300);
    expect(row.currency).toBe("USD");
    expect(row.autoCalc).toBe(true);
  });
});

describe("getAutoSubItems — external-guest rows", () => {
  it("keeps external guests editable and never auto-calculates them", () => {
    const participants = [
      makeParticipant({
        id: "guest",
        userId: null,
        userName: "External Guest",
        isExternalGuest: true,
        levelNumber: null,
      }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "domestic", "", [],
    );
    const guest = items.find((i) => i.id === "guest-auto")!;
    expect(guest.autoCalc).toBe(false);
    expect(guest.rawAmount).toBe("");
    expect(guest.reducedByPresident).toBeUndefined();
  });

  it("preserves a previously-entered amount for an external guest", () => {
    const participants = [
      makeParticipant({
        id: "guest",
        userId: null,
        userName: "External Guest",
        isExternalGuest: true,
        levelNumber: null,
      }),
    ];
    const existing: SubItem[] = [
      { id: "guest-auto", description: "External Guest", rawAmount: "500,000.00", currency: "USD", autoCalc: false },
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "domestic", "", [], existing,
    );
    const guest = items.find((i) => i.id === "guest-auto")!;
    expect(guest.rawAmount).toBe("500,000.00");
    expect(guest.currency).toBe("USD");
    expect(guest.autoCalc).toBe(false);
  });

  it("never reduces an external guest even when an L8 president is present", () => {
    const participants = [
      makeParticipant({ id: "pres", userName: "President", levelNumber: 8, perDiemRate: 200_000 }),
      makeParticipant({
        id: "guest",
        userId: null,
        userName: "External Guest",
        isExternalGuest: true,
        levelNumber: null,
      }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "domestic", "", [],
    );
    const guest = items.find((i) => i.id === "guest-auto")!;
    expect(guest.autoCalc).toBe(false);
    expect(guest.reducedByPresident).toBeUndefined();
  });

  it("overseas: never inflates a guest's LAK rate under USD when no overseas rate exists", () => {
    // An external guest with a LAK-based level-equivalent rate on an overseas
    // trip whose country/level has no overseas_allowances row must NOT auto-calc
    // (that would render the LAK rate as USD). It stays editable instead.
    const participants = [
      makeParticipant({
        id: "guest",
        userId: null,
        userName: "Consultant",
        isExternalGuest: true,
        levelNumber: 3,
        perDiemRate: 800_000,
      }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "international", "ຫວຽດນາມ (Vietnam)", [],
    );
    const guest = items.find((i) => i.id === "guest-auto")!;
    expect(guest.autoCalc).toBe(false);
    expect(guest.rawAmount).toBe("");
    expect(amountOf(guest)).not.toBe(2_400_000);
  });

  it("overseas: auto-calculates a guest from the overseas USD rate when present", () => {
    const dbRows: OverseasAllowanceRow[] = [
      { id: 1, country: "ຫວຽດນາມ (Vietnam)", level: 3, mealRate: 60 },
    ];
    const participants = [
      makeParticipant({
        id: "guest",
        userId: null,
        userName: "Consultant",
        isExternalGuest: true,
        levelNumber: 3,
        perDiemRate: 800_000,
      }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "international", "ຫວຽດນາມ (Vietnam)", dbRows,
    );
    const guest = items.find((i) => i.id === "guest-auto")!;
    // 3 days × 60 USD = 180 USD, NOT the 800,000 LAK rate.
    expect(amountOf(guest)).toBe(180);
    expect(guest.currency).toBe("USD");
    expect(guest.autoCalc).toBe(true);
  });

  it("auto-calculates a guest who picked a level-equivalent (rate × days, no 70% rule)", () => {
    const participants = [
      makeParticipant({ id: "pres", userName: "President", levelNumber: 8, perDiemRate: 200_000 }),
      makeParticipant({
        id: "guest",
        userId: null,
        userName: "Consultant",
        isExternalGuest: true,
        levelNumber: 3,
        perDiemRate: 100_000,
      }),
    ];
    const items = getAutoSubItems(
      PER_DIEM_CATEGORY, participants, 3, "domestic", "", [],
    );
    const guest = items.find((i) => i.id === "guest-auto")!;
    expect(guest.autoCalc).toBe(true);
    // 3 days × 100,000 with no president reduction.
    expect(amountOf(guest)).toBe(300_000);
    expect(guest.reducedByPresident).toBeUndefined();
  });
});

describe("getAutoSubItems — flight/visa amount preservation", () => {
  it("preserves a manually-entered flight amount on a normal recompute (stableId match)", () => {
    const participants = [makeParticipant({ id: "p1", userName: "Mr Phou" })];
    const existing: SubItem[] = [
      { id: "p1-auto", description: "Mr Phou", rawAmount: "200", currency: "USD", autoCalc: false },
    ];
    const items = getAutoSubItems(
      FLIGHT_TICKET_CATEGORY, participants, 3, "international", "Hanoi", [], existing,
    );
    const row = items.find((i) => i.id === "p1-auto")!;
    expect(row.rawAmount).toBe("200");
  });

  it("preserves a flight amount in edit-mode where the loaded sub-item carries a fresh UUID (name fallback)", () => {
    // Edit-mode loads saved rows with `crypto.randomUUID()` ids, NOT the
    // `${p.id}-auto` stableId — so the lookup must fall back to the
    // participant name or the flight budget is silently wiped to ₭0.
    const participants = [
      makeParticipant({ id: "p1", userName: "Mr Phou" }),
      makeParticipant({ id: "p2", userName: "Ms Noy", gender: "FEMALE" }),
    ];
    const existing: SubItem[] = [
      { id: "11111111-aaaa-bbbb-cccc-000000000001", description: "Mr Phou", rawAmount: "200", currency: "USD", autoCalc: false },
      { id: "11111111-aaaa-bbbb-cccc-000000000002", description: "Ms Noy", rawAmount: "100", currency: "USD", autoCalc: false },
    ];
    const items = getAutoSubItems(
      FLIGHT_TICKET_CATEGORY, participants, 3, "international", "Hanoi", [], existing,
    );
    expect(items.find((i) => i.id === "p1-auto")!.rawAmount).toBe("200");
    expect(items.find((i) => i.id === "p2-auto")!.rawAmount).toBe("100");
  });

  it("leaves a flight row blank when no matching existing sub-item is found", () => {
    const participants = [makeParticipant({ id: "p1", userName: "Mr Phou" })];
    const existing: SubItem[] = [
      { id: "99999999-aaaa-bbbb-cccc-000000000009", description: "Somebody Else", rawAmount: "300", currency: "USD", autoCalc: false },
    ];
    const items = getAutoSubItems(
      FLIGHT_TICKET_CATEGORY, participants, 3, "international", "Hanoi", [], existing,
    );
    expect(items.find((i) => i.id === "p1-auto")!.rawAmount).toBe("");
  });

  it("documents the duplicate-name limit: both rows resolve to the first name match in edit-mode", () => {
    // KNOWN LIMITATION: when two participants share an identical name and the
    // loaded rows carry UUIDs (edit-mode), the name fallback matches the first
    // existing row for both. Stable-id matching avoids this in normal recompute.
    const participants = [
      makeParticipant({ id: "p1", userName: "John Doe" }),
      makeParticipant({ id: "p2", userName: "John Doe" }),
    ];
    const existing: SubItem[] = [
      { id: "aaaaaaaa-0000-0000-0000-000000000001", description: "John Doe", rawAmount: "200", currency: "USD", autoCalc: false },
      { id: "aaaaaaaa-0000-0000-0000-000000000002", description: "John Doe", rawAmount: "100", currency: "USD", autoCalc: false },
    ];
    const items = getAutoSubItems(
      FLIGHT_TICKET_CATEGORY, participants, 3, "international", "Hanoi", [], existing,
    );
    expect(items.find((i) => i.id === "p1-auto")!.rawAmount).toBe("200");
    expect(items.find((i) => i.id === "p2-auto")!.rawAmount).toBe("200");
  });
});
