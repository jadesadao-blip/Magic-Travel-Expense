import { describe, expect, it } from "vitest";
import { calculateSplit, InvalidCustomSplitError } from "../lib/roomSplit";

const occupants = [
  { userId: 1, userName: "Mr Phou" },
  { userId: 2, userName: "Ms Noy" },
];

const participants = [
  { userId: 1, userName: "Mr Phou", role: "EMPLOYEE", accommodationRate: 0 },
  { userId: 2, userName: "Ms Noy", role: "EMPLOYEE", accommodationRate: 0 },
];

describe("calculateSplit CUSTOM validation", () => {
  it("accepts a valid custom split matching occupants and total", () => {
    const details = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 0.6, allocatedAmountLak: 300 },
      { userId: 2, userName: "Ms Noy", allocatedRate: 0.4, allocatedAmountLak: 200 },
    ];
    expect(calculateSplit(500, occupants, "CUSTOM", participants, details)).toEqual(details);
  });

  it("matches null-userId occupants by userName", () => {
    const guests = [
      { userId: null, userName: "Guest A" },
      { userId: null, userName: "Guest B" },
    ];
    const details = [
      { userId: null, userName: "Guest B", allocatedRate: 0.5, allocatedAmountLak: 250 },
      { userId: null, userName: "Guest A", allocatedRate: 0.5, allocatedAmountLak: 250 },
    ];
    expect(calculateSplit(500, guests, "CUSTOM", [], details)).toEqual(details);
  });

  it("rejects when row count does not match occupants", () => {
    const details = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 1, allocatedAmountLak: 500 },
    ];
    expect(() => calculateSplit(500, occupants, "CUSTOM", participants, details)).toThrow(
      InvalidCustomSplitError,
    );
  });

  it("rejects when a row does not map to an occupant", () => {
    const details = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 0.6, allocatedAmountLak: 300 },
      { userId: 99, userName: "Stranger", allocatedRate: 0.4, allocatedAmountLak: 200 },
    ];
    expect(() => calculateSplit(500, occupants, "CUSTOM", participants, details)).toThrow(
      InvalidCustomSplitError,
    );
  });

  it("rejects negative or non-finite amounts", () => {
    const negative = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 1.2, allocatedAmountLak: 600 },
      { userId: 2, userName: "Ms Noy", allocatedRate: -0.2, allocatedAmountLak: -100 },
    ];
    expect(() => calculateSplit(500, occupants, "CUSTOM", participants, negative)).toThrow(
      InvalidCustomSplitError,
    );
    const infinite = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 0.5, allocatedAmountLak: Infinity },
      { userId: 2, userName: "Ms Noy", allocatedRate: 0.5, allocatedAmountLak: 250 },
    ];
    expect(() => calculateSplit(500, occupants, "CUSTOM", participants, infinite)).toThrow(
      InvalidCustomSplitError,
    );
  });

  it("rejects when the sum drifts beyond the tolerance", () => {
    const details = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 0.6, allocatedAmountLak: 300 },
      { userId: 2, userName: "Ms Noy", allocatedRate: 0.4, allocatedAmountLak: 150 },
    ];
    expect(() => calculateSplit(500, occupants, "CUSTOM", participants, details)).toThrow(
      InvalidCustomSplitError,
    );
  });

  it("allows tiny rounding drift within tolerance", () => {
    const details = [
      { userId: 1, userName: "Mr Phou", allocatedRate: 0.6, allocatedAmountLak: 300.005 },
      { userId: 2, userName: "Ms Noy", allocatedRate: 0.4, allocatedAmountLak: 200 },
    ];
    expect(calculateSplit(500, occupants, "CUSTOM", participants, details)).toEqual(details);
  });

  it("falls back to non-custom splitting when no custom details are provided", () => {
    const result = calculateSplit(500, occupants, "CUSTOM", participants, null);
    expect(result).toHaveLength(2);
    expect(result[0].allocatedAmountLak + result[1].allocatedAmountLak).toBeCloseTo(500);
  });
});
