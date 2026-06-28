/**
 * Unit tests for isFemaleParticipant() precedence.
 *
 * Stored gender is authoritative: an explicit MALE must never be reclassified
 * as female by the Ms/Mrs/Miss courtesy-title heuristic, and an explicit FEMALE
 * is always female regardless of name. The name-prefix fallback only applies
 * when gender is unset (UNSPECIFIED / null / undefined).
 */

import { describe, it, expect } from "vitest";
import { calculatePerDiem, isFemaleParticipant } from "../lib/perDiem";

describe("isFemaleParticipant() precedence", () => {
  it("returns true for explicit FEMALE regardless of name", () => {
    expect(isFemaleParticipant("FEMALE", "Mr Somchai")).toBe(true);
    expect(isFemaleParticipant("FEMALE", "Bounmy")).toBe(true);
    expect(isFemaleParticipant("FEMALE", null)).toBe(true);
  });

  it("returns false for explicit MALE even when the name has a female prefix", () => {
    expect(isFemaleParticipant("MALE", "Ms Monekeo")).toBe(false);
    expect(isFemaleParticipant("MALE", "Mrs Daovy")).toBe(false);
    expect(isFemaleParticipant("MALE", "Miss Phoukham")).toBe(false);
  });

  it("falls back to the courtesy-title prefix when gender is unset", () => {
    expect(isFemaleParticipant("UNSPECIFIED", "Ms Monekeo")).toBe(true);
    expect(isFemaleParticipant(null, "Mrs Daovy")).toBe(true);
    expect(isFemaleParticipant(undefined, "Miss Phoukham")).toBe(true);
    expect(isFemaleParticipant("UNSPECIFIED", "Mr Somchai")).toBe(false);
    expect(isFemaleParticipant(null, "Bounmy")).toBe(false);
    expect(isFemaleParticipant(undefined, null)).toBe(false);
  });

  it("treats a gender that was later filled in identically to a matching name prefix", () => {
    // Before gender is set, a "Ms" name resolves female via the fallback.
    // After an admin fills in FEMALE, the result is unchanged — so filling in
    // gender can never flip a previously-correct calculation.
    expect(isFemaleParticipant(null, "Ms Monekeo")).toBe(true);
    expect(isFemaleParticipant("FEMALE", "Ms Monekeo")).toBe(true);

    // A plain name (no prefix) resolves not-female before gender is set; once an
    // admin records FEMALE it becomes female (a correction, not a regression).
    expect(isFemaleParticipant(null, "Monekeo")).toBe(false);
    expect(isFemaleParticipant("FEMALE", "Monekeo")).toBe(true);
  });
});

describe("calculatePerDiem() — domestic vs overseas female divergence", () => {
  // The 70% female reduction is an OVERSEAS-with-president rule only. Domestic
  // per-diem must never apply it, even for a participant isFemaleParticipant()
  // reports as female. These assertions lock in that divergence so filling in
  // gender changes overseas math (correctly) but leaves domestic untouched.

  it("applies the 70% reduction overseas only when a president is present and the participant is female", () => {
    const base = {
      tripType: "overseas" as const,
      employeeLevel: 3,
      numberOfDays: 4,
      mealRateUsd: 60,
    };

    const femaleWithPresident = calculatePerDiem({
      ...base,
      gender: "FEMALE",
      tripHasPresident: true,
    });
    expect(femaleWithPresident.multiplier).toBe(0.7);
    expect(femaleWithPresident.ruleApplied).toBe("female_70pct_with_president");
    expect(femaleWithPresident.totalAmount).toBe(60 * 0.7 * 4);

    // No president → no reduction even for a female.
    const femaleNoPresident = calculatePerDiem({
      ...base,
      gender: "FEMALE",
      tripHasPresident: false,
    });
    expect(femaleNoPresident.multiplier).toBe(1.0);
    expect(femaleNoPresident.ruleApplied).toBeNull();
    expect(femaleNoPresident.totalAmount).toBe(60 * 4);

    // Male with president → no reduction.
    const maleWithPresident = calculatePerDiem({
      ...base,
      gender: "MALE",
      tripHasPresident: true,
    });
    expect(maleWithPresident.multiplier).toBe(1.0);
    expect(maleWithPresident.ruleApplied).toBeNull();
    expect(maleWithPresident.totalAmount).toBe(60 * 4);
  });

  it("never applies the female reduction to a domestic trip, even for a female with a president present", () => {
    const domesticFemale = calculatePerDiem({
      tripType: "domestic",
      employeeLevel: 3,
      gender: "FEMALE",
      tripHasPresident: true,
      numberOfDays: 4,
      mealRateLak: 150_000,
    });

    // Domestic stays at full rate in LAK with no rule applied — identical to a
    // male on the same trip, so gender data never alters domestic per-diem.
    expect(domesticFemale.currency).toBe("LAK");
    expect(domesticFemale.multiplier).toBe(1.0);
    expect(domesticFemale.ruleApplied).toBeNull();
    expect(domesticFemale.totalAmount).toBe(150_000 * 4);

    const domesticMale = calculatePerDiem({
      tripType: "domestic",
      employeeLevel: 3,
      gender: "MALE",
      tripHasPresident: true,
      numberOfDays: 4,
      mealRateLak: 150_000,
    });
    expect(domesticMale.totalAmount).toBe(domesticFemale.totalAmount);
  });
});
