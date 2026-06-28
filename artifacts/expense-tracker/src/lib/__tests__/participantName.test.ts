/**
 * Unit tests for the participant display-name composer.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Trip and expense participant rows compose a display label out of three
 * optional pieces: a gender title prefix ("ທ້າວ"/"ນາງ"), the full name, and a
 * nickname suffix "(...)". External guests have no user record, so gender and
 * nickName arrive as null/undefined, and older participants may lack these
 * fields entirely.
 *
 * The label must degrade cleanly to the plain name and must NEVER render:
 *   - a stray "undefined"
 *   - empty parentheses "()"
 *   - a leading space (from an absent title)
 *
 * These tests lock that contract in for `genderTitle` and
 * `formatParticipantName`.
 */

import { describe, it, expect } from "vitest";
import { genderTitle, formatParticipantName } from "../participantName";

describe("genderTitle", () => {
  it("returns the Lao male title for MALE", () => {
    expect(genderTitle("MALE")).toBe("ທ້າວ");
  });

  it("returns the Lao female title for FEMALE", () => {
    expect(genderTitle("FEMALE")).toBe("ນາງ");
  });

  it("returns an empty string for null", () => {
    expect(genderTitle(null)).toBe("");
  });

  it("returns an empty string for undefined", () => {
    expect(genderTitle(undefined)).toBe("");
  });

  it("returns an empty string for an unknown gender value", () => {
    expect(genderTitle("OTHER")).toBe("");
    expect(genderTitle("")).toBe("");
  });
});

describe("formatParticipantName", () => {
  it("composes title + name + nickname when all fields are present", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: "Chai" }),
    ).toBe("ທ້າວ Somchai (Chai)");
  });

  it("uses the female title when gender is FEMALE", () => {
    expect(
      formatParticipantName({ userName: "Noy", gender: "FEMALE", nickName: "Nong" }),
    ).toBe("ນາງ Noy (Nong)");
  });

  it("drops the title prefix (no leading space) when gender is missing", () => {
    const label = formatParticipantName({ userName: "Somchai", nickName: "Chai" });
    expect(label).toBe("Somchai (Chai)");
    expect(label.startsWith(" ")).toBe(false);
  });

  it("drops the title prefix when gender is null", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: null, nickName: "Chai" }),
    ).toBe("Somchai (Chai)");
  });

  it("drops the title prefix for an unknown gender value (no stray space)", () => {
    const label = formatParticipantName({ userName: "Somchai", gender: "OTHER", nickName: "Chai" });
    expect(label).toBe("Somchai (Chai)");
    expect(label.startsWith(" ")).toBe(false);
  });

  it("omits the nickname suffix (no empty parens) when nickname is missing", () => {
    const label = formatParticipantName({ userName: "Somchai", gender: "MALE" });
    expect(label).toBe("ທ້າວ Somchai");
    expect(label).not.toContain("()");
  });

  it("omits the nickname suffix when nickname is null", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: null }),
    ).toBe("ທ້າວ Somchai");
  });

  it("omits the nickname suffix when nickname is an empty string", () => {
    const label = formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: "" });
    expect(label).toBe("ທ້າວ Somchai");
    expect(label).not.toContain("()");
  });

  it("omits the nickname suffix when nickname is whitespace-only", () => {
    const label = formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: "   " });
    expect(label).toBe("ທ້າວ Somchai");
    expect(label).not.toContain("()");
  });

  it("degrades to the plain name when both gender and nickname are absent", () => {
    const label = formatParticipantName({ userName: "Bob External" });
    expect(label).toBe("Bob External");
    expect(label.startsWith(" ")).toBe(false);
    expect(label).not.toContain("()");
  });

  it("degrades to the plain name when both fields are explicitly null", () => {
    expect(
      formatParticipantName({ userName: "Bob External", gender: null, nickName: null }),
    ).toBe("Bob External");
  });

  it("never emits the literal string 'undefined' for any combination of missing fields", () => {
    const combos = [
      { userName: "A" },
      { userName: "A", gender: null },
      { userName: "A", nickName: null },
      { userName: "A", gender: undefined, nickName: undefined },
      { userName: "A", gender: "MALE" },
      { userName: "A", nickName: "B" },
    ];
    for (const c of combos) {
      expect(formatParticipantName(c)).not.toContain("undefined");
    }
  });
});
