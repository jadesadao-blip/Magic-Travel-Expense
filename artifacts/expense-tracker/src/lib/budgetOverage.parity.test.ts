import { describe, it, expect } from "vitest";
import {
  OVER_BUDGET_TOLERANCE as webTolerance,
  isOverBudget as webIsOverBudget,
} from "./budgetOverage";
import {
  OVER_BUDGET_TOLERANCE as serverTolerance,
  isOverBudget as serverIsOverBudget,
} from "../../../api-server/src/lib/budgetOverage";

// The over-budget rounding tolerance is defined twice: once in the web client
// (./budgetOverage.ts, consumed by pages/trips/detail.tsx) and once in the
// server (artifacts/api-server/src/lib/budgetOverage.ts). They MUST agree, or a
// category could read "over budget" in the UI but not in the report (or vice
// versa). This test fails if either constant — or either helper — drifts.

describe("over-budget threshold parity between web and server", () => {
  it("uses the identical tolerance constant on both sides", () => {
    expect(webTolerance).toBe(serverTolerance);
  });

  // A spread of allocated/actual pairs, deliberately including values that
  // straddle the 1% rounding boundary so a tolerance change on one side alone
  // would flip a result and break this test.
  const pairs: Array<[allocated: number, actual: number]> = [
    [0, 0],
    [0, 1], // zero allocation, any positive actual => over budget
    [1000, 1000], // exactly equal => not over
    [1000, 1009], // +0.9%, within 1% tolerance => not over
    [1000, 1010], // +1.0% exactly, NOT strictly greater => not over
    [1000, 1011], // +1.1%, exceeds tolerance => over
    [1000, 999], // under budget
    [1_000_000, 1_009_999], // +0.9999%, just under tolerance => not over
    [1_000_000, 1_010_001], // +1.0001%, just over tolerance => over
    [250_000, 252_500], // exactly +1% => not over
    [250_000, 252_501], // just past +1% => over
  ];

  it.each(pairs)(
    "matches server result for allocated=%d actual=%d",
    (allocated, actual) => {
      expect(webIsOverBudget(allocated, actual)).toBe(
        serverIsOverBudget(allocated, actual),
      );
    },
  );
});
