/**
 * Unit tests for isFemaleParticipant() precedence.
 *
 * Stored gender is authoritative: an explicit MALE must never be reclassified
 * as female by the Ms/Mrs/Miss courtesy-title heuristic, and an explicit FEMALE
 * is always female regardless of name. The name-prefix fallback only applies
 * when gender is unset (UNSPECIFIED / null / undefined).
 */

import { describe, it, expect } from "vitest";
import { isFemaleParticipant } from "../lib/perDiem";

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
});
