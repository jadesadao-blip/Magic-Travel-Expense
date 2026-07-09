/**
 * Unit tests for the accommodation room auto-assignment + nightly-rate
 * calculation in the trip-creation page (`new.tsx`).
 *
 * These guard the subtle hotel-room rules that are easy to break in future
 * edits:
 *  1. Room assignment (`autoAssignRooms`):
 *     - Senior staff (level 7-8) each get their OWN private ("single") room.
 *     - Everyone else (level 1-6 / unknown) shares a ("shared") room, grouped
 *       by gender, max 2 per room. An odd person out gets a shared room alone.
 *  2. Nightly rate (`computeRoomSubItemAmount`):
 *     - DOMESTIC: amount = NIGHTS × the highest-level occupant's
 *       accommodationRate, in LAK.
 *     - OVERSEAS: amount is a MANUAL trip total the planner types — never
 *       auto-filled from a rate. The currency is USD and any typed amount is
 *       preserved across occupant changes.
 *     - When no rate is available (domestic) the manual amount is preserved.
 *
 * The functions under test are pure, so no DOM / network mocking is required.
 */

import { describe, it, expect } from "vitest";
import {
  autoAssignRooms,
  computeRoomSubItemAmount,
} from "../new";
import type { Participant, SubItem } from "../tripTypes";

function makeParticipant(overrides: Partial<Participant> = {}): Participant {
  return {
    id: overrides.id ?? "p1",
    userId: overrides.userId ?? 1,
    userName: overrides.userName ?? "Somchai",
    role: overrides.role ?? "EMPLOYEE",
    perDiemRate: overrides.perDiemRate ?? 100_000,
    accommodationRate: overrides.accommodationRate ?? 0,
    levelNumber: overrides.levelNumber ?? 3,
    isExternalGuest: overrides.isExternalGuest,
    gender: overrides.gender,
  };
}

/** Parse a "1,234.56" formatted amount back into a number. */
function amountOf(item: { rawAmount: string }): number {
  return Number(item.rawAmount.replace(/,/g, ""));
}

describe("autoAssignRooms — room assignment rules", () => {
  it("gives each L7 and L8 participant their own private (single) room", () => {
    const participants = [
      makeParticipant({ id: "a", userName: "Director", levelNumber: 8 }),
      makeParticipant({ id: "b", userName: "Deputy", levelNumber: 7 }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(2);
    for (const room of rooms) {
      expect(room.roomType).toBe("single");
      expect(room.roomOccupantIds).toHaveLength(1);
    }
    expect(rooms.map((r) => r.roomOccupantIds?.[0]).sort()).toEqual(["a", "b"]);
  });

  it("shares L1-L6 participants of the same gender, max 2 per room", () => {
    const participants = [
      makeParticipant({ id: "m1", userName: "Man1", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "m2", userName: "Man2", levelNumber: 4, gender: "MALE" }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(1);
    expect(rooms[0].roomType).toBe("shared");
    expect(rooms[0].roomOccupantIds).toEqual(["m1", "m2"]);
  });

  it("splits three same-gender sharers into a full room + an odd person alone", () => {
    const participants = [
      makeParticipant({ id: "m1", userName: "Man1", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "m2", userName: "Man2", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "m3", userName: "Man3", levelNumber: 3, gender: "MALE" }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(2);
    expect(rooms.every((r) => r.roomType === "shared")).toBe(true);
    expect(rooms[0].roomOccupantIds).toEqual(["m1", "m2"]);
    // The odd person out gets a shared room to themselves.
    expect(rooms[1].roomOccupantIds).toEqual(["m3"]);
  });

  it("groups sharers by gender so a man and a woman never share a room", () => {
    const participants = [
      makeParticipant({ id: "m1", userName: "Man1", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "f1", userName: "Woman1", levelNumber: 3, gender: "FEMALE" }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(2);
    expect(rooms.every((r) => r.roomOccupantIds?.length === 1)).toBe(true);
    expect(rooms.map((r) => r.roomOccupantIds?.[0]).sort()).toEqual(["f1", "m1"]);
  });

  it("treats participants with unknown gender as their own sharing group", () => {
    const participants = [
      makeParticipant({ id: "u1", userName: "Guest1", levelNumber: 2, gender: undefined }),
      makeParticipant({ id: "u2", userName: "Guest2", levelNumber: 2, gender: "UNSPECIFIED" }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(1);
    expect(rooms[0].roomType).toBe("shared");
    expect(rooms[0].roomOccupantIds).toEqual(["u1", "u2"]);
  });

  it("pairs two Ms-titled women whose gender field is unset (courtesy-title fallback)", () => {
    const participants = [
      makeParticipant({ id: "f1", userName: "Ms Nunu Khodyotha", levelNumber: 2, gender: undefined }),
      makeParticipant({ id: "f2", userName: "Ms Boutthida Saysitthideth", levelNumber: 4, gender: undefined }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(1);
    expect(rooms[0].roomType).toBe("shared");
    expect(rooms[0].roomOccupantIds).toEqual(["f1", "f2"]);
  });

  it("pairs a FEMALE-gender woman with a Ms-titled unset-gender woman into one room", () => {
    const participants = [
      makeParticipant({ id: "f1", userName: "Ms Nunu", levelNumber: 2, gender: "FEMALE" }),
      makeParticipant({ id: "f2", userName: "Ms Boutthida", levelNumber: 4, gender: undefined }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(1);
    expect(rooms[0].roomType).toBe("shared");
    expect(rooms[0].roomOccupantIds).toEqual(["f1", "f2"]);
  });

  it("never treats an explicit MALE with a Ms-like name as female", () => {
    const participants = [
      makeParticipant({ id: "m1", userName: "Man1", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "f1", userName: "Ms Woman", levelNumber: 3, gender: undefined }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    // MALE and a courtesy-title female stay in separate rooms.
    expect(rooms).toHaveLength(2);
    expect(rooms.every((r) => r.roomOccupantIds?.length === 1)).toBe(true);
    expect(rooms.map((r) => r.roomOccupantIds?.[0]).sort()).toEqual(["f1", "m1"]);
  });

  it("treats a participant with a null level as a sharer (not private)", () => {
    const participants = [
      makeParticipant({ id: "x", userName: "Unknown", levelNumber: null, gender: "MALE" }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    expect(rooms).toHaveLength(1);
    expect(rooms[0].roomType).toBe("shared");
    expect(rooms[0].roomOccupantIds).toEqual(["x"]);
  });

  it("mixes private and shared rooms across all levels and genders", () => {
    const participants = [
      makeParticipant({ id: "boss", userName: "Boss", levelNumber: 8 }),
      makeParticipant({ id: "m1", userName: "Man1", levelNumber: 3, gender: "MALE" }),
      makeParticipant({ id: "m2", userName: "Man2", levelNumber: 5, gender: "MALE" }),
      makeParticipant({ id: "f1", userName: "Woman1", levelNumber: 4, gender: "FEMALE" }),
    ];
    const rooms = autoAssignRooms(participants, 2, "domestic");
    const singles = rooms.filter((r) => r.roomType === "single");
    const shared = rooms.filter((r) => r.roomType === "shared");
    expect(singles).toHaveLength(1);
    expect(singles[0].roomOccupantIds).toEqual(["boss"]);
    // Two males share one room; the lone female gets a shared room to herself.
    expect(shared).toHaveLength(2);
    expect(shared.map((r) => r.roomOccupantIds)).toContainEqual(["m1", "m2"]);
    expect(shared.map((r) => r.roomOccupantIds)).toContainEqual(["f1"]);
  });

  it("returns no rooms when there are no named participants", () => {
    const participants = [makeParticipant({ id: "blank", userName: "" })];
    expect(autoAssignRooms(participants, 2, "domestic")).toEqual([]);
  });
});

describe("computeRoomSubItemAmount — nightly rate calculation", () => {
  function room(ids: string[], overrides: Partial<SubItem> = {}): SubItem {
    return {
      id: "room-x",
      description: "",
      rawAmount: overrides.rawAmount ?? "",
      currency: overrides.currency ?? "LAK",
      roomType: "shared",
      roomOccupantIds: ids,
    };
  }

  it("computes amount = nights × highest occupant's accommodationRate (domestic LAK)", () => {
    const participants = [
      makeParticipant({ id: "a", levelNumber: 3, accommodationRate: 200_000 }),
      makeParticipant({ id: "b", levelNumber: 5, accommodationRate: 350_000 }),
    ];
    const result = computeRoomSubItemAmount(room(["a", "b"]), participants, 2, "domestic");
    // 2 nights × the HIGHER rate (350,000), not the lower one.
    expect(amountOf(result)).toBe(700_000);
    expect(result.currency).toBe("LAK");
  });

  it("leaves overseas room amounts blank/manual (no rate × nights auto-fill)", () => {
    const participants = [
      makeParticipant({ id: "a", levelNumber: 4, accommodationRate: 120 }),
    ];
    // A fresh overseas room (no typed amount) must stay blank — the planner
    // enters the whole-trip total per room by hand. Currency is still USD.
    const result = computeRoomSubItemAmount(room(["a"]), participants, 3, "international");
    expect(result.rawAmount).toBe("");
    expect(result.currency).toBe("USD");
  });

  it("preserves a manually-entered overseas amount when occupants change", () => {
    const participants = [
      makeParticipant({ id: "a", levelNumber: 4, accommodationRate: 120 }),
      makeParticipant({ id: "b", levelNumber: 6, accommodationRate: 999 }),
    ];
    // Even with occupants that have a rate, an overseas room never recomputes —
    // the typed total survives untouched.
    const result = computeRoomSubItemAmount(
      room(["a", "b"], { rawAmount: "1,500.00" }),
      participants,
      3,
      "international",
    );
    expect(result.rawAmount).toBe("1,500.00");
    expect(result.currency).toBe("USD");
  });

  it("preserves the manual amount when no occupant has a rate", () => {
    const participants = [
      makeParticipant({ id: "a", levelNumber: 3, accommodationRate: 0 }),
    ];
    const result = computeRoomSubItemAmount(
      room(["a"], { rawAmount: "999,999.00" }),
      participants,
      2,
      "domestic",
    );
    expect(result.rawAmount).toBe("999,999.00");
    expect(result.currency).toBe("LAK");
  });

  it("preserves the manual amount when the room has no occupants", () => {
    const result = computeRoomSubItemAmount(
      room([], { rawAmount: "123,456.00", currency: "USD" }),
      [],
      2,
      "international",
    );
    expect(result.rawAmount).toBe("123,456.00");
    // Currency always follows the destination, regardless of the saved value.
    expect(result.currency).toBe("USD");
  });

  it("ignores empty occupant ids and unmatched participants", () => {
    const participants = [
      makeParticipant({ id: "a", levelNumber: 3, accommodationRate: 150_000 }),
    ];
    const result = computeRoomSubItemAmount(
      room(["", "a", "missing"]),
      participants,
      2,
      "domestic",
    );
    expect(amountOf(result)).toBe(300_000);
    expect(result.currency).toBe("LAK");
  });
});
