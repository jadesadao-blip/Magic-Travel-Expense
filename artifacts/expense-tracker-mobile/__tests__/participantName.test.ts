/**
 * Unit tests for the mobile participant-name formatter.
 *
 * Mirrors the web helper (artifacts/expense-tracker/src/lib/participantName.ts)
 * so trip/expense participant labels read identically across both apps:
 * gender title prefix (ທ້າວ/ນາງ) + full name + "(nickname)" suffix.
 */

import { formatParticipantName, genderTitle } from "../utils/participantName";

describe("genderTitle", () => {
  it("returns the Lao title for MALE", () => {
    expect(genderTitle("MALE")).toBe("ທ້າວ");
  });

  it("returns the Lao title for FEMALE", () => {
    expect(genderTitle("FEMALE")).toBe("ນາງ");
  });

  it("returns an empty string for unknown/missing gender", () => {
    expect(genderTitle(null)).toBe("");
    expect(genderTitle(undefined)).toBe("");
    expect(genderTitle("UNSPECIFIED")).toBe("");
  });
});

describe("formatParticipantName", () => {
  it("renders title + name + nickname when both are present", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: "Chai" }),
    ).toBe("ທ້າວ Somchai (Chai)");
  });

  it("renders title + name when only the gender title is present", () => {
    expect(
      formatParticipantName({ userName: "Noy", gender: "FEMALE", nickName: null }),
    ).toBe("ນາງ Noy");
  });

  it("renders name + nickname when only the nickname is present", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: null, nickName: "Chai" }),
    ).toBe("Somchai (Chai)");
  });

  it("renders just the plain name when gender and nickname are unknown", () => {
    expect(formatParticipantName({ userName: "Somchai" })).toBe("Somchai");
  });

  it("ignores a blank/whitespace nickname", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: "   " }),
    ).toBe("ທ້າວ Somchai");
  });
});
