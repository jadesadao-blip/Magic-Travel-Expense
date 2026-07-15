/**
 * End-to-end regression test for the exact user-facing scenario that once broke:
 * a plan edit (dates / destination only) silently wiped the prepaid
 * flight / accommodation / visa deductions.
 *
 * Unlike the mocked integration tests (update-trip-active-*-perdiem.test.ts),
 * this suite drives the FULL stack against the REAL Postgres database:
 *
 *   - Real Drizzle queries via @workspace/db (not mocked)
 *   - Real requireAuth middleware → real getOrCreateAppUser provisioning
 *   - Real POST /api/trips create path (per-diem + pre-trip auto generation)
 *   - Real PATCH /api/trips/:id plan-edit path (the delete/regenerate branch
 *     whose remark-scoping is the crux of the fix)
 *
 * Only the Clerk SDK is mocked, because issuing genuine Clerk session tokens in
 * a headless test is not feasible. The mock lets each request impersonate a
 * chosen clerkUserId; everything downstream hits the real database.
 *
 * What is verified (mirrors the task's "Done looks like"):
 *  - Creating an ACTIVE trip with flight / accommodation / visa / per-diem
 *    budget generates one auto-deducted "already paid" expense per pre-trip
 *    category, plus one per-diem row, and NEVER auto-deducts the reserve (ເງິນແຮ).
 *  - A date-only plan edit leaves all three pre-trip deductions intact (correct
 *    amounts) while regenerating per-diem for the new day count, and still never
 *    touches the reserve.
 *  - A destination-only plan edit likewise preserves all pre-trip deductions and
 *    the reserve.
 *  - A fully-used pre-trip category reports spentAmount === allocatedAmountLak,
 *    so its Spend-by-Category bar (BudgetBar: pct = min(spent/planned*100, 100))
 *    fills to exactly 100%.
 *
 * Every row is created with unique, test-scoped clerkUserIds and cleaned up in
 * afterAll, so the suite is safe to run repeatedly.
 *
 * NOTE: hits a real Postgres instance via DATABASE_URL (the dev/CI database).
 */

import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { and, eq, inArray } from "drizzle-orm";

// ---------------------------------------------------------------------------
// Hoisted shared state — controls which Clerk user the mocked SDK reports.
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  currentClerkUserId: null as string | null,
}));

// ---------------------------------------------------------------------------
// Module mocks — only logging + the Clerk SDK. The DB and auth layer are REAL.
// ---------------------------------------------------------------------------

vi.mock("pino-http", () => ({
  default: () => (req: any, _res: any, next: any) => {
    req.log = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: state.currentClerkUserId }),
  clerkClient: {
    users: {
      getUser: vi.fn().mockRejectedValue(new Error("no clerk in e2e test")),
    },
  },
}));

// ---------------------------------------------------------------------------
// Import the real app + real DB AFTER the mocks above are registered.
// ---------------------------------------------------------------------------

import app from "../app";
import {
  db,
  usersTable,
  tripsTable,
  budgetCategoriesTable,
  dailyExpensesTable,
  tripCollaboratorsTable,
} from "@workspace/db";
import { PRE_TRIP_REMARK } from "../lib/preTripExpenseGenerator";
import { PER_DIEM_REMARK } from "../lib/perDiemExpenseGenerator";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const CLERK_OWNER = `e2e-pretrip-owner-${RUN_ID}`;

// Domestic (non-Vientiane) destination → per-diem uses the domestic/guest path
// (getCountryCode returns null, isVientianeCapital is false), so no overseas
// allowance / employee-level seeding is needed.
const DOMESTIC_DEST = "ຫຼວງພະບາງ";
const DOMESTIC_DEST_2 = "ຄຳມ່ວນ";

const START = "2025-08-01";
const END = "2025-08-03"; // 3 inclusive days
const ORIGINAL_DAYS = 3;

// External guest carries a level-equivalent LAK per-diem rate on the participant
// record, so per-diem = rate × inclusive days with zero extra seeding.
const GUEST_PER_DIEM_RATE = 200_000;

// Pre-trip category allocations (LAK). Category names must contain the pre-trip
// keywords (ຄ່າປີ້ຍົນ / ຄ່າທີ່ພັກ / ຄ່າວີຊາ) to be auto-deducted.
const FLIGHT_NAME = "ຄ່າປີ້ຍົນໄປ-ກັບ";
const FLIGHT_LAK = 500_000;
const ACCOM_NAME = "ຄ່າທີ່ພັກ";
const ACCOM_LAK = 300_000;
const VISA_NAME = "ຄ່າວີຊາ";
const VISA_LAK = 150_000;
const PER_DIEM_NAME = "ອັດຕາກິນ";
// Reserve (advance cash) — must NEVER be auto-deducted.
const RESERVE_NAME = "ເງິນແຮ";
const RESERVE_LAK = 1_000_000;

const PRE_TRIP_TOTAL_LAK = FLIGHT_LAK + ACCOM_LAK + VISA_LAK;

let ownerUserId: number;
const createdTripIds: number[] = [];

function createTripBody(overrides: Record<string, unknown> = {}) {
  return {
    tripName: `E2E Pre-trip Deductions ${RUN_ID}`,
    destination: DOMESTIC_DEST,
    startDate: START,
    endDate: END,
    baseCurrency: "LAK",
    status: "ACTIVE",
    participants: [
      {
        userId: null,
        userName: "External Consultant",
        role: "GUEST",
        accommodationRate: 0,
        perDiemRate: GUEST_PER_DIEM_RATE,
        isExternalGuest: true,
      },
    ],
    categories: [
      { categoryName: FLIGHT_NAME, allocatedAmount: FLIGHT_LAK, currency: "LAK" },
      { categoryName: ACCOM_NAME, allocatedAmount: ACCOM_LAK, currency: "LAK" },
      { categoryName: VISA_NAME, allocatedAmount: VISA_LAK, currency: "LAK" },
      { categoryName: PER_DIEM_NAME, allocatedAmount: 0, currency: "LAK" },
      { categoryName: RESERVE_NAME, allocatedAmount: RESERVE_LAK, currency: "LAK" },
    ],
    ...overrides,
  };
}

/**
 * A `replaceCategories` payload for the PATCH plan-edit route. Mirrors the
 * create-time category shape; the route deletes ALL budget rows and re-inserts
 * exactly what is passed here, so callers must send the FULL desired plan.
 */
function replaceCategoriesBody(
  categories: { categoryName: string; allocatedAmount: number; currency?: string }[],
) {
  return {
    replaceCategories: categories.map((c) => ({
      categoryName: c.categoryName,
      allocatedAmount: c.allocatedAmount,
      currency: c.currency ?? "LAK",
    })),
  };
}

/** Create an ACTIVE trip through the real POST route and track it for cleanup. */
async function createActiveTrip(): Promise<number> {
  state.currentClerkUserId = CLERK_OWNER;
  const res = await request(app).post("/api/trips").send(createTripBody());
  expect(res.status).toBe(201);
  const tripId = res.body.id as number;
  createdTripIds.push(tripId);
  return tripId;
}

/** All auto-generated pre-trip (flight/accommodation/visa) expense rows. */
async function preTripExpenses(tripId: number) {
  return db
    .select()
    .from(dailyExpensesTable)
    .where(
      and(
        eq(dailyExpensesTable.tripId, tripId),
        eq(dailyExpensesTable.isAutoGenerated, true),
        eq(dailyExpensesTable.remark, PRE_TRIP_REMARK),
      ),
    );
}

/** All auto-generated per-diem (ອັດຕາກິນ) expense rows. */
async function perDiemExpenses(tripId: number) {
  return db
    .select()
    .from(dailyExpensesTable)
    .where(
      and(
        eq(dailyExpensesTable.tripId, tripId),
        eq(dailyExpensesTable.isAutoGenerated, true),
        eq(dailyExpensesTable.remark, PER_DIEM_REMARK),
      ),
    );
}

/** Reserve budget category id for a trip. */
async function reserveCategoryId(tripId: number): Promise<number> {
  const cats = await db
    .select()
    .from(budgetCategoriesTable)
    .where(eq(budgetCategoriesTable.tripId, tripId));
  const reserve = cats.find((c) => c.categoryName === RESERVE_NAME);
  expect(reserve).toBeDefined();
  return reserve!.id;
}

/** Any auto-generated expense charged to a specific category. */
async function autoExpensesForCategory(tripId: number, categoryId: number) {
  const rows = await db
    .select()
    .from(dailyExpensesTable)
    .where(
      and(
        eq(dailyExpensesTable.tripId, tripId),
        eq(dailyExpensesTable.categoryId, categoryId),
        eq(dailyExpensesTable.isAutoGenerated, true),
      ),
    );
  return rows;
}

beforeAll(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set to run this e2e test");
  }
  // Provision the owner user through the real auth path by making one request.
  await createActiveTrip();
  const [owner] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, CLERK_OWNER));
  expect(owner).toBeDefined();
  ownerUserId = owner!.id;
}, 60_000);

afterAll(async () => {
  // Remove every child row before the trips + owner so FK constraints are happy.
  if (createdTripIds.length > 0) {
    await db
      .delete(dailyExpensesTable)
      .where(inArray(dailyExpensesTable.tripId, createdTripIds));
    await db
      .delete(budgetCategoriesTable)
      .where(inArray(budgetCategoriesTable.tripId, createdTripIds));
    await db
      .delete(tripCollaboratorsTable)
      .where(inArray(tripCollaboratorsTable.tripId, createdTripIds));
    await db.delete(tripsTable).where(inArray(tripsTable.id, createdTripIds));
  }
  if (ownerUserId != null) {
    await db.delete(usersTable).where(eq(usersTable.id, ownerUserId));
  }
}, 60_000);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("prepaid deductions survive a real end-to-end plan edit", () => {
  it("creating an ACTIVE trip auto-deducts flight/accommodation/visa + per-diem, never the reserve", async () => {
    const tripId = await createActiveTrip();

    const preTrip = await preTripExpenses(tripId);
    expect(preTrip).toHaveLength(3);

    const byAmount = preTrip.map((r) => Number(r.amountLak)).sort((a, b) => a - b);
    expect(byAmount).toEqual([VISA_LAK, ACCOM_LAK, FLIGHT_LAK]);
    expect(byAmount.reduce((s, n) => s + n, 0)).toBe(PRE_TRIP_TOTAL_LAK);
    // Pre-trip rows are locked, no-bill, paid on the trip start date.
    for (const r of preTrip) {
      expect(r.isAutoGenerated).toBe(true);
      expect(r.isNoBill).toBe(true);
    }

    const perDiem = await perDiemExpenses(tripId);
    expect(perDiem).toHaveLength(1);
    expect(Number(perDiem[0].amountLak)).toBe(GUEST_PER_DIEM_RATE * ORIGINAL_DAYS);

    // The reserve category must have zero auto-generated expenses.
    const reserveId = await reserveCategoryId(tripId);
    expect(await autoExpensesForCategory(tripId, reserveId)).toHaveLength(0);
  });

  it("date-only plan edit preserves all pre-trip deductions and reserve, regenerates per-diem", async () => {
    const tripId = await createActiveTrip();

    // Snapshot the pre-trip rows created at create-time so we can prove the SAME
    // deductions survive the edit (the bug replaced them with nothing).
    const before = await preTripExpenses(tripId);
    expect(before).toHaveLength(3);

    const reserveId = await reserveCategoryId(tripId);
    expect(await autoExpensesForCategory(tripId, reserveId)).toHaveLength(0);

    // Date-only edit: extend the trip by two days (3 → 5 inclusive days). This
    // is a plan mutation but does NOT replace categories, so the pre-trip batch
    // must be left untouched while per-diem is delete+regenerated.
    const NEW_END = "2025-08-05";
    const NEW_DAYS = 5;
    state.currentClerkUserId = CLERK_OWNER;
    const res = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send({ endDate: NEW_END });
    expect(res.status).toBe(200);

    // All three pre-trip deductions survive with identical amounts.
    const after = await preTripExpenses(tripId);
    expect(after).toHaveLength(3);
    const afterAmounts = after.map((r) => Number(r.amountLak)).sort((a, b) => a - b);
    expect(afterAmounts).toEqual([VISA_LAK, ACCOM_LAK, FLIGHT_LAK]);
    expect(afterAmounts.reduce((s, n) => s + n, 0)).toBe(PRE_TRIP_TOTAL_LAK);

    // Per-diem regenerated for the new inclusive-day count.
    const perDiem = await perDiemExpenses(tripId);
    expect(perDiem).toHaveLength(1);
    expect(Number(perDiem[0].amountLak)).toBe(GUEST_PER_DIEM_RATE * NEW_DAYS);
    expect(NEW_DAYS).not.toBe(ORIGINAL_DAYS); // guards the fixture actually changed days

    // Reserve still never auto-deducted after the edit.
    expect(await autoExpensesForCategory(tripId, reserveId)).toHaveLength(0);
  });

  it("destination-only plan edit preserves all pre-trip deductions and reserve", async () => {
    const tripId = await createActiveTrip();

    expect(await preTripExpenses(tripId)).toHaveLength(3);
    const reserveId = await reserveCategoryId(tripId);

    // Destination-only edit (dates unchanged): still a plan mutation, still must
    // not replace categories, so pre-trip deductions must survive.
    state.currentClerkUserId = CLERK_OWNER;
    const res = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send({ destination: DOMESTIC_DEST_2 });
    expect(res.status).toBe(200);

    const after = await preTripExpenses(tripId);
    expect(after).toHaveLength(3);
    const afterAmounts = after.map((r) => Number(r.amountLak)).sort((a, b) => a - b);
    expect(afterAmounts).toEqual([VISA_LAK, ACCOM_LAK, FLIGHT_LAK]);

    // Per-diem regenerated but unchanged (day count is the same).
    const perDiem = await perDiemExpenses(tripId);
    expect(perDiem).toHaveLength(1);
    expect(Number(perDiem[0].amountLak)).toBe(GUEST_PER_DIEM_RATE * ORIGINAL_DAYS);

    expect(await autoExpensesForCategory(tripId, reserveId)).toHaveLength(0);
  });

  it("fully-used pre-trip category fills the Spend-by-Category bar to 100% after a plan edit", async () => {
    const tripId = await createActiveTrip();

    // Perform a date-only plan edit first, then confirm the bar is still full —
    // proving the deduction was preserved AND drives a fully-filled bar.
    state.currentClerkUserId = CLERK_OWNER;
    const editRes = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send({ endDate: "2025-08-04" });
    expect(editRes.status).toBe(200);

    // Read the trip the way the summary page does (GET computes per-category
    // spent via spentByCategories).
    const getRes = await request(app).get(`/api/trips/${tripId}`);
    expect(getRes.status).toBe(200);

    const categories = getRes.body.categories as {
      categoryName: string;
      spentAmount: number;
      allocatedAmountLak: number;
    }[];

    // BudgetBar renders width = min((actual / planned) * 100, 100). A fully-used
    // pre-trip category (spent === allocated) therefore fills to exactly 100%.
    const barPct = (spent: number, planned: number) =>
      planned > 0 ? Math.min((spent / planned) * 100, 100) : 0;

    for (const name of [FLIGHT_NAME, ACCOM_NAME, VISA_NAME]) {
      const cat = categories.find((c) => c.categoryName === name);
      expect(cat, `category ${name} present`).toBeDefined();
      expect(cat!.spentAmount).toBe(cat!.allocatedAmountLak);
      expect(barPct(cat!.spentAmount, cat!.allocatedAmountLak)).toBe(100);
    }

    // The reserve category is NOT fully used (never auto-deducted): its bar is
    // far below 100%, confirming the reserve float is untouched.
    const reserve = categories.find((c) => c.categoryName === RESERVE_NAME);
    expect(reserve).toBeDefined();
    expect(reserve!.spentAmount).toBe(0);
    expect(barPct(reserve!.spentAmount, reserve!.allocatedAmountLak)).toBe(0);
  });

  it("replaceCategories edit re-syncs pre-trip deductions to the NEW amounts, no duplicates, reserve untouched", async () => {
    const tripId = await createActiveTrip();

    // Prove the create-time batch exists at the original amounts first.
    const before = await preTripExpenses(tripId);
    expect(before).toHaveLength(3);
    expect(before.map((r) => Number(r.amountLak)).sort((a, b) => a - b)).toEqual([
      VISA_LAK,
      ACCOM_LAK,
      FLIGHT_LAK,
    ]);

    // New allocations for every pre-trip category (raise flight, lower
    // accommodation, raise visa). This is the branch that intentionally
    // regenerates the pre-trip deductions from the replaced plan.
    const NEW_FLIGHT_LAK = 900_000;
    const NEW_ACCOM_LAK = 120_000;
    const NEW_VISA_LAK = 275_000;
    const NEW_PRE_TRIP_TOTAL_LAK = NEW_FLIGHT_LAK + NEW_ACCOM_LAK + NEW_VISA_LAK;

    state.currentClerkUserId = CLERK_OWNER;
    const res = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send(
        replaceCategoriesBody([
          { categoryName: FLIGHT_NAME, allocatedAmount: NEW_FLIGHT_LAK },
          { categoryName: ACCOM_NAME, allocatedAmount: NEW_ACCOM_LAK },
          { categoryName: VISA_NAME, allocatedAmount: NEW_VISA_LAK },
          { categoryName: PER_DIEM_NAME, allocatedAmount: 0 },
          { categoryName: RESERVE_NAME, allocatedAmount: RESERVE_LAK },
        ]),
      );
    expect(res.status).toBe(200);

    // Exactly one pre-trip deduction per pre-trip category (no duplicates, no
    // stale rows) at the NEW amounts.
    const after = await preTripExpenses(tripId);
    expect(after).toHaveLength(3);
    const afterAmounts = after.map((r) => Number(r.amountLak)).sort((a, b) => a - b);
    expect(afterAmounts).toEqual([NEW_ACCOM_LAK, NEW_VISA_LAK, NEW_FLIGHT_LAK].sort((a, b) => a - b));
    expect(afterAmounts.reduce((s, n) => s + n, 0)).toBe(NEW_PRE_TRIP_TOTAL_LAK);
    // Old amounts are fully gone — no leftover rows from the previous batch.
    expect(afterAmounts).not.toContain(FLIGHT_LAK);
    expect(afterAmounts).not.toContain(ACCOM_LAK);
    expect(afterAmounts).not.toContain(VISA_LAK);

    // One deduction per replaced pre-trip category id (proves no duplicates
    // charged to the same category).
    const cats = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, tripId));
    for (const [name, amount] of [
      [FLIGHT_NAME, NEW_FLIGHT_LAK],
      [ACCOM_NAME, NEW_ACCOM_LAK],
      [VISA_NAME, NEW_VISA_LAK],
    ] as const) {
      const cat = cats.find((c) => c.categoryName === name);
      expect(cat, `category ${name} present`).toBeDefined();
      const rows = await autoExpensesForCategory(tripId, cat!.id);
      const preTripRows = rows.filter((r) => r.remark === PRE_TRIP_REMARK);
      expect(preTripRows).toHaveLength(1);
      expect(Number(preTripRows[0].amountLak)).toBe(amount);
    }

    // Reserve still never auto-deducted after a category replacement.
    const reserveId = await reserveCategoryId(tripId);
    expect(await autoExpensesForCategory(tripId, reserveId)).toHaveLength(0);
  });

  it("replaceCategories that removes a pre-trip category drops its stale deduction, reserve untouched", async () => {
    const tripId = await createActiveTrip();
    expect(await preTripExpenses(tripId)).toHaveLength(3);

    // Replace the plan, dropping the visa category entirely and keeping flight +
    // accommodation (with a changed flight amount). The removed category must
    // leave NO stale pre-trip deduction behind.
    const NEW_FLIGHT_LAK = 650_000;
    state.currentClerkUserId = CLERK_OWNER;
    const res = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send(
        replaceCategoriesBody([
          { categoryName: FLIGHT_NAME, allocatedAmount: NEW_FLIGHT_LAK },
          { categoryName: ACCOM_NAME, allocatedAmount: ACCOM_LAK },
          { categoryName: PER_DIEM_NAME, allocatedAmount: 0 },
          { categoryName: RESERVE_NAME, allocatedAmount: RESERVE_LAK },
        ]),
      );
    expect(res.status).toBe(200);

    // Only two pre-trip deductions remain (flight + accommodation); the removed
    // visa category left no stale row.
    const after = await preTripExpenses(tripId);
    expect(after).toHaveLength(2);
    const afterAmounts = after.map((r) => Number(r.amountLak)).sort((a, b) => a - b);
    expect(afterAmounts).toEqual([ACCOM_LAK, NEW_FLIGHT_LAK].sort((a, b) => a - b));
    expect(afterAmounts).not.toContain(VISA_LAK);

    // No pre-trip deduction charged to a since-removed visa category name.
    const cats = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, tripId));
    expect(cats.find((c) => c.categoryName === VISA_NAME)).toBeUndefined();

    // Reserve still never auto-deducted after removing a pre-trip category.
    const reserveId = await reserveCategoryId(tripId);
    expect(await autoExpensesForCategory(tripId, reserveId)).toHaveLength(0);
  });

  it("recorded manual expenses keep their category across a replaceCategories edit (reserve ledger survives)", async () => {
    const tripId = await createActiveTrip();
    const reserveIdBefore = await reserveCategoryId(tripId);

    // Record a manual reserve expense (what the user logs as ເງິນແຮ spending).
    const RESERVE_SPEND_LAK = 350_000;
    const [manual] = await db
      .insert(dailyExpensesTable)
      .values({
        tripId,
        categoryId: reserveIdBefore,
        expenseDate: "2025-08-02",
        description: "ຄ່າແທັກຊີ",
        amountPaid: RESERVE_SPEND_LAK,
        currency: "LAK",
        exchangeRate: 1,
        amountLak: RESERVE_SPEND_LAK,
        isAutoGenerated: false,
      })
      .returning({ id: dailyExpensesTable.id });

    // Plan edit that replaces every category (the form always sends the full
    // plan). Before the fix, the FK's ON DELETE SET NULL orphaned the manual
    // expense — the reserve ledger and category "spent" figures went to zero.
    state.currentClerkUserId = CLERK_OWNER;
    const res = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send(
        replaceCategoriesBody([
          { categoryName: FLIGHT_NAME, allocatedAmount: FLIGHT_LAK },
          { categoryName: ACCOM_NAME, allocatedAmount: ACCOM_LAK },
          { categoryName: VISA_NAME, allocatedAmount: VISA_LAK },
          { categoryName: PER_DIEM_NAME, allocatedAmount: 0 },
          { categoryName: RESERVE_NAME, allocatedAmount: RESERVE_LAK + 500_000 },
        ]),
      );
    expect(res.status).toBe(200);

    const reserveIdAfter = await reserveCategoryId(tripId);
    expect(reserveIdAfter).not.toBe(reserveIdBefore); // rows really were replaced

    const [row] = await db
      .select({ categoryId: dailyExpensesTable.categoryId })
      .from(dailyExpensesTable)
      .where(eq(dailyExpensesTable.id, manual.id));
    expect(row.categoryId).toBe(reserveIdAfter);
  });

  it("manual expense of a category REMOVED from the plan falls back to null, others still remap", async () => {
    const tripId = await createActiveTrip();
    const cats = await db
      .select()
      .from(budgetCategoriesTable)
      .where(eq(budgetCategoriesTable.tripId, tripId));
    const visaCat = cats.find((c) => c.categoryName === VISA_NAME)!;
    const reserveCat = cats.find((c) => c.categoryName === RESERVE_NAME)!;

    const inserted = await db
      .insert(dailyExpensesTable)
      .values([
        {
          tripId,
          categoryId: visaCat.id,
          expenseDate: "2025-08-02",
          description: "visa extra",
          amountPaid: 10_000,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: 10_000,
          isAutoGenerated: false,
        },
        {
          tripId,
          categoryId: reserveCat.id,
          expenseDate: "2025-08-02",
          description: "reserve spend",
          amountPaid: 20_000,
          currency: "LAK",
          exchangeRate: 1,
          amountLak: 20_000,
          isAutoGenerated: false,
        },
      ])
      .returning({ id: dailyExpensesTable.id });

    // Drop visa from the plan entirely; keep the rest.
    state.currentClerkUserId = CLERK_OWNER;
    const res = await request(app)
      .patch(`/api/trips/${tripId}`)
      .send(
        replaceCategoriesBody([
          { categoryName: FLIGHT_NAME, allocatedAmount: FLIGHT_LAK },
          { categoryName: ACCOM_NAME, allocatedAmount: ACCOM_LAK },
          { categoryName: PER_DIEM_NAME, allocatedAmount: 0 },
          { categoryName: RESERVE_NAME, allocatedAmount: RESERVE_LAK },
        ]),
      );
    expect(res.status).toBe(200);

    const rows = await db
      .select({
        id: dailyExpensesTable.id,
        categoryId: dailyExpensesTable.categoryId,
      })
      .from(dailyExpensesTable)
      .where(
        inArray(
          dailyExpensesTable.id,
          inserted.map((r) => r.id),
        ),
      );
    const visaRow = rows.find((r) => r.id === inserted[0].id)!;
    const reserveRow = rows.find((r) => r.id === inserted[1].id)!;
    // Removed category → orphaned by design.
    expect(visaRow.categoryId).toBeNull();
    // Kept category → re-pointed at the replacement row.
    const reserveIdAfter = await reserveCategoryId(tripId);
    expect(reserveRow.categoryId).toBe(reserveIdAfter);
  });
});
