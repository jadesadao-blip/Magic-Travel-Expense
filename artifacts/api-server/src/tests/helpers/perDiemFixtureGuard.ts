/**
 * Shared fixture-sanity guard for per-diem regeneration tests.
 *
 * generatePerDiemExpenses (src/lib/perDiemExpenseGenerator.ts) early-returns
 * (inserts ZERO rows) for several conditions:
 *   - perDiemEnabled is false
 *   - destination is Vientiane Capital (no per-diem domestically)
 *   - the participants array is empty
 *   - the inclusive day span is non-positive (end before start / bad dates)
 *
 * Any per-diem regeneration test whose base fixture accidentally trips one of
 * these branches would stop exercising the insert path entirely — yet could
 * still pass trivially against an empty result, silently voiding its
 * assertions. Calling this helper from a guard test fails loudly the moment a
 * fixture drifts into a generator-skipped state, so the regeneration
 * assertions always run against real generated rows.
 */
import { expect } from "vitest";
import { isVientianeCapital } from "../../constants/destinations";
import { inclusiveDays } from "../../lib/perDiemExpenseGenerator";

type FixtureTripLike = {
  destination?: string | null;
  perDiemEnabled?: boolean | null;
  startDate?: string;
  endDate?: string;
  participants?: unknown[] | null;
};

/**
 * Assert that a base trip fixture will NOT trip any of the per-diem
 * generator's early-return branches, so the test exercises real row
 * generation rather than passing against an empty insert.
 */
export function assertPerDiemFixtureWillGenerate(trip: FixtureTripLike): void {
  expect(
    trip.perDiemEnabled,
    "fixture perDiemEnabled must be true, or the generator skips all rows",
  ).toBe(true);

  expect(
    isVientianeCapital(trip.destination ?? ""),
    "fixture destination must NOT be a generator-skipped (Vientiane Capital) destination",
  ).toBe(false);

  expect(
    Array.isArray(trip.participants) && trip.participants.length > 0,
    "fixture participants must be a non-empty array, or the generator skips all rows",
  ).toBe(true);

  expect(
    inclusiveDays(trip.startDate ?? "", trip.endDate ?? ""),
    "fixture inclusive day span must be positive, or the generator skips all rows",
  ).toBeGreaterThan(0);
}
