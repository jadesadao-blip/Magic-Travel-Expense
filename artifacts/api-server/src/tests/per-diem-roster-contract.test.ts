/**
 * Contract lock for buildPerDiemRoster — the SINGLE shared rule deciding which
 * travellers have a per-diem plan row. Both perDiemExpenseGenerator.ts and
 * reportModel.ts (Section II) import it, so the generator and the printed
 * report can never disagree about who gets a meal rate.
 */

import { describe, it, expect } from "vitest";
import { buildPerDiemRoster } from "../lib/perDiemExpenseGenerator";

describe("buildPerDiemRoster (shared generator/report roster rule)", () => {
  it("named rows are the roster: unnamed fallback stays OFF when any named row exists", () => {
    const roster = buildPerDiemRoster(["Ms Noy", null, "Mr Bounmy · 70%"]);
    expect(roster.unnamedFallbackActive).toBe(false);
    expect(roster.includes("Ms Noy")).toBe(true);
    expect(roster.includes("Mr Bounmy")).toBe(true); // 70% marker stripped
    expect(roster.includes("Deleted Traveller")).toBe(false);
  });

  it("legacy unnamed-only plan keeps everyone", () => {
    const roster = buildPerDiemRoster([null, ""]);
    expect(roster.unnamedFallbackActive).toBe(true);
    expect(roster.includes("Anyone At All")).toBe(true);
    expect(roster.includes(null)).toBe(true);
  });

  it("no rows at all → nobody is on the roster", () => {
    const roster = buildPerDiemRoster([]);
    expect(roster.unnamedFallbackActive).toBe(false);
    expect(roster.includes("Anyone")).toBe(false);
  });

  it("matches on ANY provided alias (current fullName or plan snapshot name)", () => {
    const roster = buildPerDiemRoster(["Ms Noy (Old)"]);
    // "(...)" annotation is stripped by normalisation.
    expect(roster.includes("Ms Noy Phimmasone (New)", "Ms Noy (Old)")).toBe(true);
    expect(roster.includes("Ms Noy Phimmasone (New)")).toBe(false);
    expect(roster.includes(undefined, "ms noy")).toBe(true); // case-insensitive
  });
});
