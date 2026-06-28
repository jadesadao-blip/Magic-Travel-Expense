/**
 * Unit guards for the mobile participant-name directory formatter.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Mobile expense rows (app/(home)/trip/[id].tsx and .../summary.tsx) and the
 * room-occupant chips (components/AddExpenseSheet.tsx) display people using
 * `formatParticipantName` / `formatRecordedBy`, mirroring the web directory
 * format ("ທ້າວ Name (Nick)"). The recorder's gender/nickName are NOT on the
 * expense payload, so `formatRecordedBy` looks them up among the trip
 * participants. These tests pin both the formatted output and the
 * graceful-degradation behavior so a regression can never silently drop the
 * title/nickname or, worse, render an empty label.
 */
import {
  formatParticipantName,
  formatRecordedBy,
  genderTitle,
  type RecorderParticipant,
} from "@/utils/participantName";

describe("genderTitle", () => {
  it("maps MALE/FEMALE to their Lao titles", () => {
    expect(genderTitle("MALE")).toBe("ທ້າວ");
    expect(genderTitle("FEMALE")).toBe("ນາງ");
  });

  it("returns an empty string for unknown/absent gender", () => {
    expect(genderTitle("UNSPECIFIED")).toBe("");
    expect(genderTitle(null)).toBe("");
    expect(genderTitle(undefined)).toBe("");
  });
});

describe("formatParticipantName", () => {
  it("composes title + name + nickname", () => {
    expect(
      formatParticipantName({ userName: "Somchai", gender: "MALE", nickName: "Chai" })
    ).toBe("ທ້າວ Somchai (Chai)");
    expect(
      formatParticipantName({ userName: "Noy", gender: "FEMALE", nickName: "Noi" })
    ).toBe("ນາງ Noy (Noi)");
  });

  it("omits the title when gender is missing", () => {
    expect(formatParticipantName({ userName: "Alex", nickName: "Al" })).toBe("Alex (Al)");
  });

  it("omits the nickname when blank or missing", () => {
    expect(formatParticipantName({ userName: "Bob", gender: "MALE" })).toBe("ທ້າວ Bob");
    expect(
      formatParticipantName({ userName: "Bob", gender: "MALE", nickName: "   " })
    ).toBe("ທ້າວ Bob");
  });

  it("degrades to the plain name when nothing extra is known", () => {
    expect(formatParticipantName({ userName: "Guest" })).toBe("Guest");
  });
});

describe("formatRecordedBy", () => {
  const participants: RecorderParticipant[] = [
    { userId: 7, userName: "Somchai", gender: "MALE", nickName: "Chai" },
    { userId: 9, userName: "Noy", gender: "FEMALE", nickName: null },
  ];

  it("returns null when there is no recorder", () => {
    expect(formatRecordedBy(null, null, participants)).toBeNull();
    expect(formatRecordedBy(undefined, undefined, participants)).toBeNull();
    expect(formatRecordedBy("", 7, participants)).toBeNull();
  });

  it("enriches via userId match", () => {
    expect(formatRecordedBy("Somchai", 7, participants)).toBe("ທ້າວ Somchai (Chai)");
  });

  it("falls back to a name match when userId is absent", () => {
    expect(formatRecordedBy("Noy", null, participants)).toBe("ນາງ Noy");
  });

  it("degrades to the plain name when the recorder is not a participant", () => {
    expect(formatRecordedBy("Outsider", 999, participants)).toBe("Outsider");
    expect(formatRecordedBy("Outsider", null, undefined)).toBe("Outsider");
  });
});
