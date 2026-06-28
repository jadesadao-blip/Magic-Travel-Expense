/**
 * CROSS-PACKAGE per-diem parity test (web budget == server actual).
 *
 * The "70% president reduction" rule lives in one shared package
 * (`@workspace/perdiem-rules`). Two independent call sites consume it:
 *
 *   • WEB    — `getAutoSubItems` (artifacts/expense-tracker/.../trips/new.tsx)
 *              computes the PLANNED per-diem budget shown on the trip form.
 *   • SERVER — `generatePerDiemExpenses` (artifacts/api-server/.../perDiemExpenseGenerator.ts)
 *              generates the ACTUAL auto per-diem expense rows.
 *
 * They only stay equal because both import the shared helper. A future refactor
 * that bypasses the helper on EITHER side — or feeds it different inputs — would
 * silently reintroduce the false "over budget" warning (planned ≠ actual) with
 * no other test failing.
 *
 * This test runs BOTH real functions for the same trip + participants and
 * asserts the per-person amounts match each other AND a fixed golden value
 * derived from the business rule. If either side (or the shared rule) drifts,
 * the golden assertion fails; if only one side drifts, the equality fails too.
 *
 * The server generator is exercised through its built-in `executor` injection
 * seam (a fake in-memory query runner), so no real Postgres / DB mock is needed.
 */

// The server module graph (logger → pino, @workspace/db → pg Pool) is pulled in
// by the dynamic import below. Set these BEFORE that import runs so:
//   • pino uses its plain (worker-less) transport instead of pino-pretty, and
//   • @workspace/db doesn't throw on a missing DATABASE_URL at module load.
// Static imports are hoisted above this block, but the generator is imported
// dynamically inside beforeAll(), after these assignments take effect.
process.env.NODE_ENV = "production";
process.env.LOG_LEVEL = "silent";
process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/parity_test";

import { describe, it, expect, beforeAll } from "vitest";
import { getAutoSubItems, type OverseasAllowanceRow } from "../new";
import type { Participant } from "../tripTypes";

const PER_DIEM_CATEGORY = "ອັດຕາກິນຂອງພະນັກງານ";
const PRESIDENT_REDUCTION = 0.7;

// Loaded dynamically in beforeAll (see env note above).
let generatePerDiemExpenses: (
  tripId: number,
  executor?: unknown,
) => Promise<number>;

beforeAll(async () => {
  const mod = await import(
    "../../../../../api-server/src/lib/perDiemExpenseGenerator"
  );
  generatePerDiemExpenses = mod.generatePerDiemExpenses as typeof generatePerDiemExpenses;
});

// ---------------------------------------------------------------------------
// Scenario definition — one logical traveller, expressed for BOTH sides.
// ---------------------------------------------------------------------------

type TripType = "domestic" | "overseas";

interface Traveller {
  userId: number;
  userName: string;
  levelNumber: number;
  gender: "MALE" | "FEMALE";
  /** Domestic per-diem daily rate (LAK). Used by the domestic branch. */
  perDiemRateLak: number;
  /** Overseas meal daily rate (USD). Used by the overseas branch. */
  mealRateUsd: number;
  /** Expected per-person amount (LAK domestic / USD overseas). */
  expected: number;
}

interface Scenario {
  name: string;
  tripType: TripType;
  destination: string;
  startDate: string;
  endDate: string;
  days: number;
  travellers: Traveller[];
}

// ---------------------------------------------------------------------------
// WEB side — call the real getAutoSubItems and read back per-person amounts.
// ---------------------------------------------------------------------------

function amountOf(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

function runWeb(s: Scenario): Map<number, number> {
  const participants: Participant[] = s.travellers.map((t) => ({
    id: String(t.userId),
    userId: t.userId,
    userName: t.userName,
    role: "EMPLOYEE",
    perDiemRate: t.perDiemRateLak,
    accommodationRate: 0,
    levelNumber: t.levelNumber,
    gender: t.gender,
  }));

  const overseasRows: OverseasAllowanceRow[] =
    s.tripType === "overseas"
      ? s.travellers.map((t, i) => ({
          id: i + 1,
          country: s.destination,
          level: t.levelNumber,
          mealRate: t.mealRateUsd,
        }))
      : [];

  const items = getAutoSubItems(
    PER_DIEM_CATEGORY,
    participants,
    s.days,
    s.tripType === "overseas" ? "international" : "domestic",
    s.destination,
    overseasRows,
  );

  const byUser = new Map<number, number>();
  for (const item of items) {
    const userId = Number(item.id.replace(/-auto$/, ""));
    byUser.set(userId, amountOf(item.rawAmount));
  }
  return byUser;
}

// ---------------------------------------------------------------------------
// SERVER side — call the real generatePerDiemExpenses with a fake executor.
// The executor mirrors generatePerDiemExpenses' query sequence:
//   #1 trip  #2 categories  #3 users  #4 overseas  #5 levels  #6 existing
// ---------------------------------------------------------------------------

function makeExecutor(queue: unknown[][]) {
  const inserts: Array<Record<string, unknown>> = [];
  const executor = {
    select: () => ({
      from: () => ({
        where: () => {
          const result = queue.shift() ?? [];
          const p = Promise.resolve(result);
          return Object.assign(p, { limit: () => Promise.resolve(result) });
        },
      }),
    }),
    insert: () => ({
      values: (vals: Array<Record<string, unknown>>) => {
        inserts.push(...vals);
        return Promise.resolve();
      },
    }),
    delete: () => ({ where: () => Promise.resolve() }),
  };
  return { executor, inserts };
}

async function runServer(s: Scenario): Promise<Map<number, number>> {
  const tripRow = {
    id: 1,
    perDiemEnabled: true,
    destination: s.destination,
    startDate: s.startDate,
    endDate: s.endDate,
    exchangeRates: [{ currency: "USD", rate: 21_000 }],
    participants: s.travellers.map((t) => ({
      userId: t.userId,
      userName: t.userName,
      role: "EMPLOYEE",
      accommodationRate: 0,
    })),
  };

  const categories = [
    { id: 99, categoryName: PER_DIEM_CATEGORY, subItem: null },
  ];

  const users = s.travellers.map((t) => ({
    id: t.userId,
    fullName: t.userName,
    employeeLevelId: 100 + t.userId,
    gender: t.gender,
  }));

  const levels = s.travellers.map((t) => ({
    id: 100 + t.userId,
    levelNumber: t.levelNumber,
    perDiemRate: t.perDiemRateLak,
  }));

  // Keyed by level number inside the generator; one row per distinct level.
  const overseas =
    s.tripType === "overseas"
      ? Array.from(
          new Map(
            s.travellers.map((t) => [
              t.levelNumber,
              { level: t.levelNumber, mealRate: t.mealRateUsd },
            ]),
          ).values(),
        )
      : [];

  // Domestic destinations resolve to a null country code, so the generator
  // skips the overseas allowance query entirely — there must be no overseas
  // slot in the queue or the remaining slots misalign.
  const queue: unknown[][] =
    s.tripType === "overseas"
      ? [
          [tripRow], // #1 trip
          categories, // #2 budget categories
          users, // #3 users
          overseas, // #4 overseas allowances
          levels, // #5 employee levels
          [], // #6 existing auto rows
        ]
      : [
          [tripRow], // #1 trip
          categories, // #2 budget categories
          users, // #3 users
          levels, // #4 employee levels
          [], // #5 existing auto rows
        ];

  const { executor, inserts } = makeExecutor(queue);
  await generatePerDiemExpenses(tripRow.id, executor);

  const byUser = new Map<number, number>();
  for (const row of inserts) {
    byUser.set(
      row.participantUserId as number,
      Number((row.amountPaid as number).toFixed(2)),
    );
  }
  return byUser;
}

// ---------------------------------------------------------------------------
// Representative scenarios (per the business rule).
// ---------------------------------------------------------------------------

const DAYS = 4;

const scenarios: Scenario[] = [
  {
    name: "domestic with an L8 president (every non-president reduced to 70%)",
    tripType: "domestic",
    destination: "ຫຼວງພະບາງ", // Luang Prabang — domestic, not Vientiane Capital
    startDate: "2025-06-01",
    endDate: "2025-06-04",
    days: DAYS,
    travellers: [
      {
        userId: 1,
        userName: "President",
        levelNumber: 8,
        gender: "MALE",
        perDiemRateLak: 200_000,
        mealRateUsd: 0,
        // President keeps the full rate.
        expected: 200_000 * DAYS,
      },
      {
        userId: 2,
        userName: "Ms Manivanh",
        levelNumber: 3,
        gender: "FEMALE",
        perDiemRateLak: 150_000,
        mealRateUsd: 0,
        // Domestic reduction is gender-independent: non-president → 70%.
        expected: 150_000 * DAYS * PRESIDENT_REDUCTION,
      },
    ],
  },
  {
    name: "overseas with a female participant and a president (only females reduced)",
    tripType: "overseas",
    destination: "ໄທ (Thailand)",
    startDate: "2025-06-01",
    endDate: "2025-06-04",
    days: DAYS,
    travellers: [
      {
        userId: 1,
        userName: "President",
        levelNumber: 8,
        gender: "MALE",
        perDiemRateLak: 0,
        mealRateUsd: 100,
        expected: 100 * DAYS,
      },
      {
        userId: 2,
        userName: "Mr Bounmy",
        levelNumber: 3,
        gender: "MALE",
        perDiemRateLak: 0,
        mealRateUsd: 80,
        // Male non-president overseas → full rate.
        expected: 80 * DAYS,
      },
      {
        userId: 3,
        userName: "Ms Noy",
        levelNumber: 3,
        gender: "FEMALE",
        perDiemRateLak: 0,
        mealRateUsd: 80,
        // Female + president present → 70%.
        expected: 80 * DAYS * PRESIDENT_REDUCTION,
      },
    ],
  },
  {
    name: "no president present (nobody reduced)",
    tripType: "domestic",
    destination: "ຫຼວງພະບາງ",
    startDate: "2025-06-01",
    endDate: "2025-06-04",
    days: DAYS,
    travellers: [
      {
        userId: 1,
        userName: "Ms Manivanh",
        levelNumber: 3,
        gender: "FEMALE",
        perDiemRateLak: 150_000,
        mealRateUsd: 0,
        expected: 150_000 * DAYS,
      },
      {
        userId: 2,
        userName: "Mr Somchai",
        levelNumber: 4,
        gender: "MALE",
        perDiemRateLak: 180_000,
        mealRateUsd: 0,
        expected: 180_000 * DAYS,
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// The parity assertions.
// ---------------------------------------------------------------------------

describe("per-diem budget (web) == actual (server) parity", () => {
  for (const s of scenarios) {
    it(`matches per person — ${s.name}`, async () => {
      const web = runWeb(s);
      const server = await runServer(s);

      for (const t of s.travellers) {
        const webAmount = web.get(t.userId);
        const serverAmount = server.get(t.userId);

        // Both sides produced a per-person amount for this traveller.
        expect(webAmount, `web amount for ${t.userName}`).toBeDefined();
        expect(serverAmount, `server amount for ${t.userName}`).toBeDefined();

        // Each side independently equals the rule-derived golden amount: if
        // EITHER call site (or the shared rule) drifts, this fails.
        expect(webAmount, `web ${t.userName}`).toBe(t.expected);
        expect(serverAmount, `server ${t.userName}`).toBe(t.expected);

        // …and they equal each other (planned == actual → never falsely
        // flagged over budget).
        expect(webAmount).toBe(serverAmount);
      }
    });
  }
});
