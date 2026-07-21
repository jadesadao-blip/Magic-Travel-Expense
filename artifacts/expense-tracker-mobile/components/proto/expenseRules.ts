import { DOMESTIC_RATES, type Participant } from "@/components/proto/budgetEngine";

/**
 * Validation and split arithmetic for the expense form.
 *
 * Pure and testable, because these rules decide what a person is actually
 * reimbursed. Three of them are easy to get subtly wrong and impossible to
 * spot by looking at the screen:
 *
 *  • Splitting an amount that does not divide evenly — naive rounding either
 *    loses or invents kip on every shared bill.
 *  • Custom splits that do not add up to the amount paid.
 *  • A per-person accommodation charge above someone's entitlement.
 */

/** Categories that need the "who was this for?" traveller picker. */
export const PER_PERSON_CATEGORIES = ["ຄ່າປີ້ຍົນ", "ຄ່າວີຊາ", "ຄ່າພາຫະນະ"] as const;

/** Advance-cash sub-categories offered as quick picks; free text is allowed too. */
export const ADVANCE_SUB_CATEGORIES = [
  "ຄ່າຊັກເຄື່ອງ",
  "ຄ່າທິບ",
  "ຄ່າໂທລະສັບ",
  "ຄ່າຮັບຮອງ VIP",
  "ຄ່າລົງທະບຽນ",
] as const;

export const ACCOMMODATION_CATEGORY = "ຄ່າທີ່ພັກ";
export const ADVANCE_CATEGORY = "ເງິນເບີກລ່ວງໜ້າ";

export type SplitMethod = "EQUAL" | "CUSTOM";

/**
 * Splits an amount across people without losing or inventing money.
 *
 * Integer division leaves a remainder — 100,000 across 3 people is 33,333.33.
 * Rounding each share independently would total 99,999 or 100,002. Instead the
 * remainder is handed out one kip at a time to the earliest occupants, so the
 * shares always sum to exactly the amount paid.
 */
export function splitEqually(amountLak: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(amountLak / count);
  const remainder = amountLak - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
}

export interface SplitIssue {
  kind: "SUM_MISMATCH" | "NO_OCCUPANTS" | "NEGATIVE_SHARE";
  message: string;
  /** Signed difference between the shares and the amount paid. */
  difference?: number;
}

/** Checks a custom split against the amount actually paid. */
export function validateSplit(
  shares: readonly number[],
  amountLak: number,
): SplitIssue | null {
  if (shares.length === 0) {
    return { kind: "NO_OCCUPANTS", message: "ຕ້ອງເລືອກຢ່າງໜ້ອຍ 1 ຄົນ" };
  }
  if (shares.some((s) => s < 0)) {
    return { kind: "NEGATIVE_SHARE", message: "ຈຳນວນເງິນຕິດລົບບໍ່ໄດ້" };
  }
  const total = shares.reduce((a, b) => a + b, 0);
  const difference = total - amountLak;
  if (difference !== 0) {
    return {
      kind: "SUM_MISMATCH",
      message:
        difference > 0
          ? `ຍອດແບ່ງເກີນໄປ ${Math.abs(difference).toLocaleString("en-US")} ₭`
          : `ຍອດແບ່ງຍັງຂາດ ${Math.abs(difference).toLocaleString("en-US")} ₭`,
      difference,
    };
  }
  return null;
}

/**
 * Nightly accommodation entitlement by level, in LAK.
 *
 * Sourced from the engine's rate table rather than duplicated — the two drifting
 * apart is exactly how a domestic room passes the create-trip estimate but
 * fails this check, or vice versa.
 */
const HOTEL_ENTITLEMENT: Record<number, number> = Object.fromEntries(
  Object.entries(DOMESTIC_RATES).map(([lvl, r]) => [Number(lvl), r.hotel]),
);

export interface RateWarning {
  personName: string;
  charged: number;
  entitled: number;
  overBy: number;
}

/**
 * Flags occupants charged more than their nightly entitlement.
 *
 * Returns every offender rather than just the first: a manager reviewing the
 * claim needs the full list, and showing one name at a time turns a single
 * correction into several round trips.
 */
export function checkAccommodationRates(
  occupants: readonly Participant[],
  shares: readonly number[],
  nights: number,
): RateWarning[] {
  if (nights <= 0) return [];
  const warnings: RateWarning[] = [];
  occupants.forEach((person, i) => {
    const perNight = (shares[i] ?? 0) / nights;
    const entitled = HOTEL_ENTITLEMENT[person.level] ?? HOTEL_ENTITLEMENT[1];
    if (perNight > entitled) {
      warnings.push({
        personName: person.name,
        charged: Math.round(perNight),
        entitled,
        overBy: Math.round(perNight - entitled),
      });
    }
  });
  return warnings;
}

/** Remaining advance cash, and whether this expense would overdraw it. */
export function advanceStatus(advanceLak: number, alreadyUsedLak: number, thisExpenseLak: number) {
  const remainingBefore = advanceLak - alreadyUsedLak;
  const remainingAfter = remainingBefore - thisExpenseLak;
  return {
    remainingBefore,
    remainingAfter,
    /** Over-drawing is allowed — the traveller settles the difference later. */
    isOverdrawn: remainingAfter < 0,
    overdraftLak: remainingAfter < 0 ? -remainingAfter : 0,
  };
}

export interface FormState {
  amountLak: number;
  category: string;
  description: string;
  note: string;
  isNoBill: boolean;
  occupantIds: readonly string[];
  travellerIds: readonly string[];
  splitMethod: SplitMethod;
  customShares: readonly number[];
  advanceSubCategory: string;
}

export interface FormIssue {
  field: keyof FormState;
  message: string;
}

/**
 * Everything blocking a save, in the order the fields appear.
 *
 * Returned as a list rather than a boolean so the form can name the problem;
 * a disabled button with no explanation is the most common way a data-entry
 * screen strands someone.
 */
export function validateExpense(state: FormState): FormIssue[] {
  const issues: FormIssue[] = [];

  if (state.amountLak <= 0) {
    issues.push({ field: "amountLak", message: "ໃສ່ຈຳນວນເງິນກ່ອນ" });
  }

  const isAccommodation = state.category === ACCOMMODATION_CATEGORY;
  const isPerPerson = (PER_PERSON_CATEGORIES as readonly string[]).includes(state.category);

  // Accommodation and per-person categories build their own description from
  // the selected people, so a manual one is not required there.
  if (!isAccommodation && !isPerPerson && state.description.trim() === "") {
    issues.push({ field: "description", message: "ໃສ່ລາຍລະອຽດກ່ອນ" });
  }

  if (isAccommodation && state.occupantIds.length === 0) {
    issues.push({ field: "occupantIds", message: "ເລືອກຜູ້ເຂົ້າພັກຢ່າງໜ້ອຍ 1 ຄົນ" });
  }

  if (isPerPerson && state.travellerIds.length === 0) {
    issues.push({ field: "travellerIds", message: "ເລືອກຜູ້ເດີນທາງຢ່າງໜ້ອຍ 1 ຄົນ" });
  }

  if (isAccommodation && state.splitMethod === "CUSTOM") {
    const issue = validateSplit(state.customShares, state.amountLak);
    if (issue) issues.push({ field: "customShares", message: issue.message });
  }

  // A claim with no receipt has to say why, or it cannot be audited. The real
  // app enforces this on the server too; the form should not let it get there.
  if (state.isNoBill && state.note.trim() === "") {
    issues.push({ field: "note", message: "ລາຍການບໍ່ມີບິນ ຕ້ອງໃສ່ໝາຍເຫດ" });
  }

  return issues;
}

/** Auto-generated description for categories that build one from the people. */
export function autoDescription(category: string, names: readonly string[]): string {
  if (names.length === 0) return category;
  return `${category} — ${names.join(", ")}`;
}

/** Attachment cap, matching the real form. */
export const MAX_ATTACHMENTS = 5;
