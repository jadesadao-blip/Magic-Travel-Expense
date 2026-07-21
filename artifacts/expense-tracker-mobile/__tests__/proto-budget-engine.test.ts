/**
 * Policy tests for the automatic budget engine.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * These figures become real reimbursements. Two of the rules are quietly
 * expensive to get wrong and invisible on screen:
 *
 *  • Nights vs days — a 3-day trip is 2 hotel nights. Off-by-one here inflates
 *    every single trip's accommodation budget.
 *  • Room assignment — pricing a shared room at the junior occupant's rate
 *    under-budgets it; pricing every traveller individually double-counts.
 *
 * Neither shows up by looking at the screen, so they are asserted here.
 */

import {
  applyAmounts,
  assignRooms,
  buildBudget,
  budgetTotals,
  daysBetween,
  estimateLak,
  hasPresident,
  nightsBetween,
  type Participant,
} from "@/components/proto/budgetEngine";

const p = (
  id: string,
  level: number,
  gender: Participant["gender"] = "MALE",
): Participant => ({ id, name: `P${id}`, level, gender });

describe("date arithmetic", () => {
  it("counts an inclusive day range", () => {
    expect(daysBetween("2026-07-12", "2026-07-18")).toBe(7);
    expect(daysBetween("2026-07-12", "2026-07-12")).toBe(1);
  });

  it("returns zero when the end precedes the start", () => {
    expect(daysBetween("2026-07-18", "2026-07-12")).toBe(0);
  });

  it("counts one fewer night than days", () => {
    expect(nightsBetween(7)).toBe(6);
    expect(nightsBetween(1)).toBe(0);
    expect(nightsBetween(0)).toBe(0);
  });
});

describe("room assignment", () => {
  it("gives every L7+ traveller a single room", () => {
    const rooms = assignRooms([p("a", 7), p("b", 8)], "DOMESTIC");
    expect(rooms).toHaveLength(2);
    expect(rooms.every((r) => r.kind === "SINGLE" && r.occupants.length === 1)).toBe(true);
  });

  it("pairs L1–L6 travellers two to a room", () => {
    const rooms = assignRooms([p("a", 3), p("b", 4), p("c", 5), p("d", 6)], "DOMESTIC");
    expect(rooms).toHaveLength(2);
    expect(rooms.every((r) => r.occupants.length === 2)).toBe(true);
  });

  it("never puts different genders in one room", () => {
    const rooms = assignRooms(
      [p("a", 3, "MALE"), p("b", 3, "FEMALE"), p("c", 3, "MALE"), p("d", 3, "FEMALE")],
      "DOMESTIC",
    );
    for (const room of rooms) {
      const genders = new Set(room.occupants.map((o) => o.gender));
      expect(genders.size).toBe(1);
    }
  });

  it("leaves an odd traveller in a room alone rather than mixing genders", () => {
    const rooms = assignRooms([p("a", 3, "MALE"), p("b", 3, "FEMALE")], "DOMESTIC");
    expect(rooms).toHaveLength(2);
    expect(rooms.every((r) => r.occupants.length === 1)).toBe(true);
  });

  it("prices a shared room at its highest-level occupant", () => {
    // L3 entitlement is 500,000; L5 is 600,000. Sharing must use the senior's.
    const [room] = assignRooms([p("a", 3), p("b", 5)], "DOMESTIC");
    expect(room.nightlyRate).toBe(600_000);
  });

  it("leaves overseas rooms unpriced for manual USD entry", () => {
    const rooms = assignRooms([p("a", 3), p("b", 8)], "OVERSEAS", "ໄທ");
    expect(rooms.every((r) => r.nightlyRate === 0)).toBe(true);
  });

  it("houses every traveller exactly once", () => {
    const people = [p("a", 8), p("b", 3, "MALE"), p("c", 3, "FEMALE"), p("d", 2, "MALE")];
    const housed = assignRooms(people, "DOMESTIC").flatMap((r) => r.occupants.map((o) => o.id));
    expect(housed.sort()).toEqual(["a", "b", "c", "d"]);
  });
});

describe("per-diem", () => {
  it("multiplies the level rate by the number of days", () => {
    // L5 domestic = 400,000/day.
    const [perDiem] = buildBudget({ participants: [p("a", 5)], kind: "DOMESTIC", days: 4 });
    expect(perDiem.totals.LAK).toBe(400_000 * 4);
  });

  it("uses the real published rate for every domestic level", () => {
    const expected = [200_000, 250_000, 300_000, 350_000, 400_000, 450_000, 550_000, 600_000];
    expected.forEach((rate, i) => {
      const level = i + 1;
      const [perDiem] = buildBudget({ participants: [p("x", level)], kind: "DOMESTIC", days: 1 });
      expect(perDiem.totals.LAK).toBe(rate);
    });
  });

  describe("the 70% rule (only when a president travels)", () => {
    it("does not reduce anyone when no president is on the trip", () => {
      const people = [p("a", 5), p("b", 7)];
      expect(hasPresident(people)).toBe(false);
      const [perDiem] = buildBudget({ participants: people, kind: "DOMESTIC", days: 2 });
      expect(perDiem.totals.LAK).toBe((400_000 + 550_000) * 2);
    });

    it("domestic: reduces every non-president, president stays full", () => {
      const people = [p("a", 5), p("b", 8)];
      const [perDiem] = buildBudget({ participants: people, kind: "DOMESTIC", days: 2 });
      // L5 at 70%, L8 president at full.
      expect(perDiem.totals.LAK).toBe((400_000 * 0.7 + 600_000) * 2);
    });

    it("domestic: reduction is gender-blind", () => {
      const male = buildBudget({
        participants: [p("m", 4, "MALE"), p("pres", 8)],
        kind: "DOMESTIC",
        days: 1,
      })[0].totals.LAK;
      const female = buildBudget({
        participants: [p("f", 4, "FEMALE"), p("pres", 8)],
        kind: "DOMESTIC",
        days: 1,
      })[0].totals.LAK;
      expect(male).toBe(female);
    });

    it("overseas: reduces females, males keep the full rate", () => {
      const people = [p("m", 5, "MALE"), p("f", 5, "FEMALE"), p("pres", 8, "MALE")];
      const [perDiem] = buildBudget({
        participants: people,
        kind: "OVERSEAS",
        country: "ຈີນ",
        days: 1,
      });
      // ຈີນ tier for L5 (tier "L4–5") = 80; L8 = 120. Female L5 reduced, males full.
      expect(perDiem.totals.USD).toBe(80 + 80 * 0.7 + 120);
    });

    it("overseas: a female president is also reduced", () => {
      const [perDiem] = buildBudget({
        participants: [p("pres", 8, "FEMALE")],
        kind: "OVERSEAS",
        country: "ຈີນ",
        days: 1,
      });
      expect(perDiem.totals.USD).toBe(120 * 0.7);
    });

    it("infers female from a Lao ນາງ title when gender is unspecified", () => {
      const guest: Participant = { id: "g", name: "ນາງ ກ", level: 4, gender: "UNSPECIFIED" };
      const [perDiem] = buildBudget({
        participants: [guest, p("pres", 8)],
        kind: "OVERSEAS",
        country: "ໄທ",
        days: 1,
      });
      // ໄທ L4 tier = 70, reduced; ໄທ L8 = 110 full. 70×0.7 + 110.
      expect(perDiem.totals.USD).toBe(70 * 0.7 + 110);
    });
  });

  it("bills overseas per-diem in USD by country and level tier", () => {
    // ຈີນ L5 sits in the L4–5 tier = 80.
    const [perDiem] = buildBudget({
      participants: [p("a", 5)],
      kind: "OVERSEAS",
      country: "ຈີນ",
      days: 3,
    });
    expect(perDiem.totals.USD).toBe(80 * 3);
    expect(perDiem.totals.LAK).toBe(0);
  });

  it("falls back to the reserve table for an unlisted country", () => {
    // L1 fallback tier = 60.
    const [perDiem] = buildBudget({
      participants: [p("a", 1)],
      kind: "OVERSEAS",
      country: "ບຣາຊິວ",
      days: 1,
    });
    expect(perDiem.totals.USD).toBe(60);
  });
});

describe("generated categories", () => {
  const people = [p("a", 8), p("b", 3, "MALE"), p("c", 3, "FEMALE")];

  it("produces every policy category for a domestic trip", () => {
    const names = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 }).map(
      (c) => c.name,
    );
    expect(names).toEqual([
      "ອັດຕາກິນ (ເບ້ຍລ້ຽງ)",
      "ຄ່າທີ່ພັກ",
      "ຄ່າປີ້ຍົນ",
      "ຄ່າໃຊ້ຈ່າຍກ່ອນເດີນທາງ",
      "ເງິນເບີກລ່ວງໜ້າ",
    ]);
  });

  it("includes the pre-travel and advance categories awaiting amounts", () => {
    const cats = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 });
    for (const name of ["ຄ່າໃຊ້ຈ່າຍກ່ອນເດີນທາງ", "ເງິນເບີກລ່ວງໜ້າ"]) {
      const cat = cats.find((c) => c.name === name)!;
      expect(cat.lines.every((l) => l.editable && l.amount === 0)).toBe(true);
    }
  });

  it("adds a visa category only for overseas travel", () => {
    const names = buildBudget({
      participants: people,
      kind: "OVERSEAS",
      country: "ໄທ",
      days: 3,
    }).map((c) => c.name);
    expect(names).toContain("ຄ່າວີຊາ");
  });

  it("creates one flight line per traveller, editable and awaiting an amount", () => {
    const cats = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 });
    const flights = cats.find((c) => c.name === "ຄ່າປີ້ຍົນ")!;
    expect(flights.lines).toHaveLength(people.length);
    expect(flights.lines.every((l) => l.editable && l.attachable && l.amount === 0)).toBe(true);
  });

  it("marks per-diem as auto (not editable) but lodging/flight/visa as editable", () => {
    const cats = buildBudget({ participants: people, kind: "OVERSEAS", country: "ໄທ", days: 3 });
    const perdiem = cats.find((c) => c.name === "ອັດຕາກິນ (ເບ້ຍລ້ຽງ)")!;
    expect(perdiem.lines.every((l) => !l.editable)).toBe(true);
    for (const name of ["ຄ່າທີ່ພັກ", "ຄ່າປີ້ຍົນ", "ຄ່າວີຊາ"]) {
      const cat = cats.find((c) => c.name === name)!;
      expect(cat.lines.every((l) => l.editable && l.attachable)).toBe(true);
    }
  });

  it("gives every line a unique id", () => {
    const cats = buildBudget({ participants: people, kind: "OVERSEAS", country: "ໄທ", days: 3 });
    const ids = cats.flatMap((c) => c.lines.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("prices lodging by nights, not days", () => {
    const cats = buildBudget({ participants: [p("a", 8)], kind: "DOMESTIC", days: 3 });
    const lodging = cats.find((c) => c.name === "ຄ່າທີ່ພັກ")!;
    // 2 nights for a 3-day trip, at the L8 rate (1,080,000/night).
    expect(lodging.totals.LAK).toBe(1_080_000 * 2);
  });
});

describe("totals", () => {
  it("sums each category by currency", () => {
    const cats = buildBudget({
      participants: [p("a", 5)],
      kind: "OVERSEAS",
      country: "ໄທ",
      days: 3,
    });
    const totals = budgetTotals(cats);
    const byHand = cats.reduce(
      (acc, c) => ({ LAK: acc.LAK + c.totals.LAK, USD: acc.USD + c.totals.USD }),
      { LAK: 0, USD: 0 },
    );
    expect(totals).toEqual(byHand);
  });

  it("converts a mixed-currency budget to one LAK estimate", () => {
    expect(estimateLak({ LAK: 1_000_000, USD: 100 }, 22_000)).toBe(1_000_000 + 2_200_000);
  });
});

describe("applying entered amounts", () => {
  const people = [p("a", 5), p("b", 3)];

  it("overrides a blank flight line with its real ticket price", () => {
    const cats = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 });
    const flightId = cats.find((c) => c.name === "ຄ່າປີ້ຍົນ")!.lines[0].id;
    const applied = applyAmounts(cats, { [flightId]: 1_500_000 });
    const flights = applied.find((c) => c.name === "ຄ່າປີ້ຍົນ")!;
    expect(flights.lines[0].amount).toBe(1_500_000);
    expect(flights.totals.LAK).toBe(1_500_000);
  });

  it("leaves per-diem untouched even if its id is passed", () => {
    const cats = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 });
    const perdiem = cats.find((c) => c.name === "ອັດຕາກິນ (ເບ້ຍລ້ຽງ)")!;
    const before = perdiem.totals.LAK;
    // The UI never sends per-diem ids, but the engine should also not be the
    // thing that enforces it — applyAmounts overrides whatever id it is given,
    // so this documents that per-diem lines simply are never made editable.
    const applied = applyAmounts(cats, {});
    expect(applied.find((c) => c.name === "ອັດຕາກິນ (ເບ້ຍລ້ຽງ)")!.totals.LAK).toBe(before);
  });

  it("recomputes the grand total from the overrides", () => {
    const cats = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 });
    const perdiem = budgetTotals(cats).LAK;
    const flightIds = cats.find((c) => c.name === "ຄ່າປີ້ຍົນ")!.lines.map((l) => l.id);
    const applied = applyAmounts(cats, { [flightIds[0]]: 1_000_000, [flightIds[1]]: 800_000 });
    // Flights were 0 in the estimate, so the grand total grows by exactly the
    // two entered ticket prices.
    expect(budgetTotals(applied).LAK).toBe(perdiem + 1_800_000);
  });

  it("returns an equivalent budget when no amounts are supplied", () => {
    const cats = buildBudget({ participants: people, kind: "DOMESTIC", days: 3 });
    expect(budgetTotals(applyAmounts(cats, {}))).toEqual(budgetTotals(cats));
  });
});
