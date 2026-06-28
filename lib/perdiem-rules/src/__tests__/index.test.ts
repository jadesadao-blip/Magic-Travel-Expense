import { describe, it, expect } from "vitest";
import {
  PER_DIEM_PRESIDENT_REDUCTION,
  PRESIDENT_LEVEL_NUMBER,
  isPresidentLevel,
  isFemaleParticipant,
  appliesPerDiemReduction,
  perDiemReductionMultiplier,
} from "../index";

describe("constants", () => {
  it("uses 0.7 as the reduction and L8 as the president level", () => {
    expect(PER_DIEM_PRESIDENT_REDUCTION).toBe(0.7);
    expect(PRESIDENT_LEVEL_NUMBER).toBe(8);
  });
});

describe("isPresidentLevel", () => {
  it("is true only for level 8", () => {
    expect(isPresidentLevel(8)).toBe(true);
    expect(isPresidentLevel(7)).toBe(false);
    expect(isPresidentLevel(0)).toBe(false);
    expect(isPresidentLevel(null)).toBe(false);
    expect(isPresidentLevel(undefined)).toBe(false);
  });
});

describe("isFemaleParticipant precedence", () => {
  it("returns true for explicit FEMALE regardless of name", () => {
    expect(isFemaleParticipant("FEMALE", "Mr Somchai")).toBe(true);
    expect(isFemaleParticipant("FEMALE", null)).toBe(true);
  });

  it("returns false for explicit MALE even with a female name prefix", () => {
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
});

describe("appliesPerDiemReduction", () => {
  it("never reduces when no president is present", () => {
    expect(
      appliesPerDiemReduction({
        tripType: "overseas",
        tripHasPresident: false,
        isPresident: false,
        isFemale: true,
      }),
    ).toBe(false);
    expect(
      appliesPerDiemReduction({
        tripType: "domestic",
        tripHasPresident: false,
        isPresident: false,
        isFemale: false,
      }),
    ).toBe(false);
  });

  it("overseas: reduces every female (incl. a female president), never males", () => {
    expect(
      appliesPerDiemReduction({
        tripType: "overseas",
        tripHasPresident: true,
        isPresident: false,
        isFemale: true,
      }),
    ).toBe(true);
    expect(
      appliesPerDiemReduction({
        tripType: "overseas",
        tripHasPresident: true,
        isPresident: true,
        isFemale: true,
      }),
    ).toBe(true);
    expect(
      appliesPerDiemReduction({
        tripType: "overseas",
        tripHasPresident: true,
        isPresident: false,
        isFemale: false,
      }),
    ).toBe(false);
  });

  it("domestic: reduces every non-president, gender-independent", () => {
    expect(
      appliesPerDiemReduction({
        tripType: "domestic",
        tripHasPresident: true,
        isPresident: false,
        isFemale: false,
      }),
    ).toBe(true);
    expect(
      appliesPerDiemReduction({
        tripType: "domestic",
        tripHasPresident: true,
        isPresident: true,
        isFemale: false,
      }),
    ).toBe(false);
  });
});

describe("perDiemReductionMultiplier", () => {
  it("returns 0.7 when the reduction applies, else 1", () => {
    expect(
      perDiemReductionMultiplier({
        tripType: "domestic",
        tripHasPresident: true,
        isPresident: false,
        isFemale: false,
      }),
    ).toBe(0.7);
    expect(
      perDiemReductionMultiplier({
        tripType: "domestic",
        tripHasPresident: true,
        isPresident: true,
        isFemale: false,
      }),
    ).toBe(1);
  });
});
