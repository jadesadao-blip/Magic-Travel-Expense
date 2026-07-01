/**
 * Integration test: the daily trip-reminder job runs end-to-end against a real
 * PostgreSQL database (not the mocked DB used by trip-reminders.test.ts).
 *
 * Strategy
 * --------
 * 1. CREATE a disposable database (trip_reminders_e2e_<timestamp>) and run the
 *    full drizzle migration chain against it so it has the real schema.
 * 2. Point DATABASE_URL at the disposable database BEFORE importing
 *    `@workspace/db` and `../lib/tripReminders`, so the singleton `db` the job
 *    uses connects to the disposable database rather than the dev database.
 * 3. Seed: a trip starting today (Asia/Vientiane) with an owner + a participant
 *    user, and a trip that already ended. Both ACTIVE and not yet stamped.
 * 4. Run `runTripReminders()` and assert it:
 *      - creates the in-app notifications (owner + participant for START,
 *        owner only for END),
 *      - stamps trips.start_reminder_sent_at / end_reminder_sent_at.
 * 5. Run it a SECOND time and assert it is a no-op: no new notifications and no
 *    re-stamp.
 * 6. DROP the disposable database on teardown.
 *
 * Email sending is mocked so the job never makes a network call to Resend; the
 * job treats email as best-effort, so this does not change notification/stamp
 * behavior.
 *
 * NOTE: This test hits a real Postgres instance via DATABASE_URL and requires
 * CREATEDB privilege (which the postgres superuser has).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "path";
import { fileURLToPath } from "url";

const { Client, Pool } = pg;

// Mock email so the job never calls Resend. Email is best-effort in the job, so
// this leaves notification creation and stamping behavior unchanged.
const emailMocks = vi.hoisted(() => ({
  sendTripStartEmail: vi.fn(() => Promise.resolve(true)),
  sendTripEndEmail: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("../lib/email", () => ({
  sendTripStartEmail: emailMocks.sendTripStartEmail,
  sendTripEndEmail: emailMocks.sendTripEndEmail,
}));

// Resolve the migrations folder relative to this source file:
//   src/tests/ → src/ → artifacts/api-server/ → artifacts/ → workspace root
//   → lib/db/drizzle/
const MIGRATIONS_FOLDER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../lib/db/drizzle",
);

const DB_NAME = `trip_reminders_e2e_${Date.now()}`;

/** Build a connection string pointed at the maintenance `postgres` database. */
function parseBaseUrl(connectionString: string): string {
  const u = new URL(connectionString);
  return `${u.protocol}//${u.username}:${u.password}@${u.host}/postgres${u.search}`;
}

// Modules imported dynamically AFTER DATABASE_URL is repointed.
type ReminderModule = typeof import("../lib/tripReminders");
type DbModule = typeof import("@workspace/db");

describe("trip reminder job — end-to-end against a real database", () => {
  let originalDbUrl: string | undefined;
  let migrationPool: pg.Pool;
  let reminders: ReminderModule;
  let dbm: DbModule;
  let ownerId: number;
  let participantId: number;
  let startTripId: number;
  let endTripId: number;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL must be set to run trip-reminder e2e tests");
    }
    originalDbUrl = process.env.DATABASE_URL;

    // 1. CREATE the disposable database (must run outside a transaction).
    const adminClient = new Client({ connectionString: parseBaseUrl(originalDbUrl) });
    await adminClient.connect();
    await adminClient.query(`CREATE DATABASE "${DB_NAME}"`);
    await adminClient.end();

    const freshDbUrl = originalDbUrl.replace(/\/[^/?]+(\?|$)/, `/${DB_NAME}$1`);

    // 2. Migrate the disposable database to the real schema.
    migrationPool = new Pool({ connectionString: freshDbUrl });
    await migrate(drizzle(migrationPool), { migrationsFolder: MIGRATIONS_FOLDER });

    // 3. Repoint DATABASE_URL, THEN import the job + db singleton so the job's
    //    `db` connects to the disposable database.
    process.env.DATABASE_URL = freshDbUrl;
    reminders = await import("../lib/tripReminders");
    dbm = await import("@workspace/db");

    // 4. Seed two users (owner + participant), both with an email on file.
    const usersRes = await migrationPool.query<{ id: number }>(
      `INSERT INTO users (clerk_user_id, full_name, email)
       VALUES ($1, $2, $3), ($4, $5, $6)
       RETURNING id`,
      [
        "e2e_owner",
        "E2E Owner",
        "owner@example.com",
        "e2e_participant",
        "E2E Participant",
        "participant@example.com",
      ],
    );
    ownerId = usersRes.rows[0].id;
    participantId = usersRes.rows[1].id;

    // 5. Compute "today" exactly as the job does so the seed lines up regardless
    //    of the host timezone.
    const todayStr = reminders.laoToday();

    const participantsJson = JSON.stringify([
      {
        userId: participantId,
        userName: "E2E Participant",
        role: "PARTICIPANT",
        accommodationRate: 0,
      },
    ]);

    // Trip starting today → TRIP_START candidate.
    const startRes = await migrationPool.query<{ id: number }>(
      `INSERT INTO trips (owner_id, trip_name, start_date, end_date, status, participants)
       VALUES ($1, $2, $3, $4, 'ACTIVE', $5::jsonb)
       RETURNING id`,
      [ownerId, "Trip Starting Today", todayStr, todayStr, participantsJson],
    );
    startTripId = startRes.rows[0].id;

    // Trip that already ended (end_date well before today) → TRIP_END candidate.
    const endRes = await migrationPool.query<{ id: number }>(
      `INSERT INTO trips (owner_id, trip_name, start_date, end_date, status, participants)
       VALUES ($1, $2, '2020-01-01', '2020-01-05', 'ACTIVE', $3::jsonb)
       RETURNING id`,
      [ownerId, "Trip Already Ended", participantsJson],
    );
    endTripId = endRes.rows[0].id;
  }, 120_000);

  afterAll(async () => {
    // Close every pool against the disposable DB before dropping it, otherwise
    // DROP DATABASE fails with "database is being accessed by other users".
    if (dbm?.pool) await dbm.pool.end();
    if (migrationPool) await migrationPool.end();
    if (originalDbUrl) process.env.DATABASE_URL = originalDbUrl;

    const adminClient = new Client({ connectionString: parseBaseUrl(originalDbUrl!) });
    await adminClient.connect();
    try {
      await adminClient.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
    } finally {
      await adminClient.end();
    }
  }, 60_000);

  async function countNotifications(): Promise<{ start: number; end: number }> {
    const startRes = await migrationPool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notifications WHERE type = 'TRIP_START' AND trip_id = $1`,
      [startTripId],
    );
    const endRes = await migrationPool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notifications WHERE type = 'TRIP_END' AND trip_id = $1`,
      [endTripId],
    );
    return { start: Number(startRes.rows[0].n), end: Number(endRes.rows[0].n) };
  }

  async function getStamps(): Promise<{ start: Date | null; end: Date | null }> {
    const s = await migrationPool.query<{ start_reminder_sent_at: Date | null }>(
      `SELECT start_reminder_sent_at FROM trips WHERE id = $1`,
      [startTripId],
    );
    const e = await migrationPool.query<{ end_reminder_sent_at: Date | null }>(
      `SELECT end_reminder_sent_at FROM trips WHERE id = $1`,
      [endTripId],
    );
    return {
      start: s.rows[0].start_reminder_sent_at,
      end: e.rows[0].end_reminder_sent_at,
    };
  }

  it("first run: creates notifications and stamps the dedupe columns", async () => {
    // Pre-conditions: nothing sent yet.
    const before = await getStamps();
    expect(before.start).toBeNull();
    expect(before.end).toBeNull();

    const result = await reminders.runTripReminders();

    expect(result.startTripsProcessed).toBe(1);
    expect(result.endTripsProcessed).toBe(1);
    // START → owner + participant (2). END → owner only (1).
    expect(result.notificationsCreated).toBe(3);
    expect(result.errors).toBe(0);

    // In-app notifications actually persisted in the real DB.
    const counts = await countNotifications();
    expect(counts.start).toBe(2);
    expect(counts.end).toBe(1);

    // Owner received notifications for both trips; participant only for START.
    const ownerNotifs = await migrationPool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notifications WHERE user_id = $1`,
      [ownerId],
    );
    const participantNotifs = await migrationPool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notifications WHERE user_id = $1`,
      [participantId],
    );
    expect(Number(ownerNotifs.rows[0].n)).toBe(2);
    expect(Number(participantNotifs.rows[0].n)).toBe(1);

    // Dedupe columns stamped.
    const after = await getStamps();
    expect(after.start).not.toBeNull();
    expect(after.end).not.toBeNull();
  });

  it("second run: no-op (no duplicate notifications, no re-stamp)", async () => {
    const stampsBefore = await getStamps();

    const result = await reminders.runTripReminders();

    expect(result.startTripsProcessed).toBe(0);
    expect(result.endTripsProcessed).toBe(0);
    expect(result.notificationsCreated).toBe(0);
    expect(result.errors).toBe(0);

    // Notification counts unchanged.
    const counts = await countNotifications();
    expect(counts.start).toBe(2);
    expect(counts.end).toBe(1);

    // Stamps unchanged (not re-written).
    const stampsAfter = await getStamps();
    expect(stampsAfter.start?.getTime()).toBe(stampsBefore.start?.getTime());
    expect(stampsAfter.end?.getTime()).toBe(stampsBefore.end?.getTime());
  });
});
