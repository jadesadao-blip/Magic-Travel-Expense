/**
 * Integration test: the *built* standalone reminder binary actually runs and
 * exits cleanly.
 *
 * Why this exists
 * ---------------
 * `trip-reminders.e2e.test.ts` calls `runTripReminders()` in-process, but the
 * production Scheduled Deployment invokes the bundled entry point:
 *
 *     node artifacts/api-server/dist/jobs/sendTripReminders.mjs
 *
 * That binary is produced by esbuild (`build.mjs`), which bundles its own
 * pino/pino-pretty worker transport and ends with `process.exit`. A regression
 * in the bundling, the pino transport worker, or the exit handling would not be
 * caught by the in-process test, yet would silently break the daily job in
 * production. This test exercises the real binary.
 *
 * Strategy
 * --------
 * 1. Build the api-server (esbuild) so `dist/jobs/sendTripReminders.mjs` exists.
 * 2. CREATE a disposable database and migrate it to the real schema.
 * 3. Seed: a trip starting today (Asia/Vientiane) with an owner + participant,
 *    and a trip that already ended. Both ACTIVE and not yet stamped.
 * 4. Spawn the built binary as a child process with DATABASE_URL pointed at the
 *    disposable database. Assert it exits with code 0.
 * 5. Assert in-app notifications were created and the dedupe columns stamped.
 * 6. Spawn it a SECOND time and assert it still exits 0 and is a no-op.
 * 7. DROP the disposable database on teardown.
 *
 * Email is disabled by clearing RESEND_API_KEY in the child env, so the job
 * never makes a network call (email is best-effort and does not affect
 * notification/stamp behavior).
 *
 * NOTE: requires a real Postgres via DATABASE_URL with CREATEDB privilege.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { Client, Pool } = pg;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
// src/tests/ → src/ → artifacts/api-server/
const API_SERVER_DIR = path.resolve(TEST_DIR, "../..");
const BUILD_SCRIPT = path.resolve(API_SERVER_DIR, "build.mjs");
const BINARY = path.resolve(API_SERVER_DIR, "dist/jobs/sendTripReminders.mjs");
// artifacts/api-server/ → artifacts/ → workspace root → lib/db/drizzle/
const MIGRATIONS_FOLDER = path.resolve(API_SERVER_DIR, "../../lib/db/drizzle");

const DB_NAME = `trip_reminders_bin_e2e_${Date.now()}`;

/** Build a connection string pointed at the maintenance `postgres` database. */
function parseBaseUrl(connectionString: string): string {
  const u = new URL(connectionString);
  return `${u.protocol}//${u.username}:${u.password}@${u.host}/postgres${u.search}`;
}

/**
 * Compute "today" as YYYY-MM-DD in Asia/Vientiane, mirroring tripReminders'
 * `laoToday`. Inlined so importing the job module (and its db singleton) is not
 * needed in the parent test process.
 */
function laoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Vientiane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Spawn the built binary against the disposable DB and resolve its exit code. */
function runBinary(databaseUrl: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BINARY], {
      cwd: API_SERVER_DIR,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        // Disable email so the job makes no network call (best-effort anyway).
        RESEND_API_KEY: "",
        // Exercise the bundled pino-pretty worker transport (non-production
        // path) — the part most prone to bundling regressions.
        NODE_ENV: "development",
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("trip reminder binary — built dist entry point runs and exits 0", () => {
  let originalDbUrl: string | undefined;
  let freshDbUrl: string;
  let migrationPool: pg.Pool;
  let ownerId: number;
  let participantId: number;
  let startTripId: number;
  let endTripId: number;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL must be set to run trip-reminder binary e2e tests");
    }
    originalDbUrl = process.env.DATABASE_URL;

    // 1. Build the api-server so the bundled binary exists. Run the same
    //    build.mjs the deployment uses; fail loudly if the binary is missing.
    await new Promise<void>((resolve, reject) => {
      const build = spawn(process.execPath, [BUILD_SCRIPT], {
        cwd: API_SERVER_DIR,
        stdio: "inherit",
      });
      build.on("error", reject);
      build.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`build.mjs exited with code ${code}`)),
      );
    });
    if (!existsSync(BINARY)) {
      throw new Error(`Built binary not found at ${BINARY}`);
    }

    // 2. CREATE the disposable database (must run outside a transaction).
    const adminClient = new Client({ connectionString: parseBaseUrl(originalDbUrl) });
    await adminClient.connect();
    await adminClient.query(`CREATE DATABASE "${DB_NAME}"`);
    await adminClient.end();

    freshDbUrl = originalDbUrl.replace(/\/[^/?]+(\?|$)/, `/${DB_NAME}$1`);

    // 3. Migrate the disposable database to the real schema.
    migrationPool = new Pool({ connectionString: freshDbUrl });
    await migrate(drizzle(migrationPool), { migrationsFolder: MIGRATIONS_FOLDER });

    // 4. Seed two users (owner + participant), both with an email on file.
    const usersRes = await migrationPool.query<{ id: number }>(
      `INSERT INTO users (clerk_user_id, full_name, email)
       VALUES ($1, $2, $3), ($4, $5, $6)
       RETURNING id`,
      [
        "bin_e2e_owner",
        "Bin E2E Owner",
        "owner@example.com",
        "bin_e2e_participant",
        "Bin E2E Participant",
        "participant@example.com",
      ],
    );
    ownerId = usersRes.rows[0].id;
    participantId = usersRes.rows[1].id;

    const todayStr = laoToday();
    const participantsJson = JSON.stringify([
      {
        userId: participantId,
        userName: "Bin E2E Participant",
        role: "PARTICIPANT",
        accommodationRate: 0,
      },
    ]);

    // Trip starting today → TRIP_START candidate.
    const startRes = await migrationPool.query<{ id: number }>(
      `INSERT INTO trips (owner_id, trip_name, start_date, end_date, status, participants)
       VALUES ($1, $2, $3, $4, 'ACTIVE', $5::jsonb)
       RETURNING id`,
      [ownerId, "Bin Trip Starting Today", todayStr, todayStr, participantsJson],
    );
    startTripId = startRes.rows[0].id;

    // Trip that already ended → TRIP_END candidate.
    const endRes = await migrationPool.query<{ id: number }>(
      `INSERT INTO trips (owner_id, trip_name, start_date, end_date, status, participants)
       VALUES ($1, $2, '2020-01-01', '2020-01-05', 'ACTIVE', $3::jsonb)
       RETURNING id`,
      [ownerId, "Bin Trip Already Ended", participantsJson],
    );
    endTripId = endRes.rows[0].id;
  }, 120_000);

  afterAll(async () => {
    if (migrationPool) await migrationPool.end();
    if (originalDbUrl) process.env.DATABASE_URL = originalDbUrl;

    const adminClient = new Client({ connectionString: parseBaseUrl(originalDbUrl!) });
    await adminClient.connect();
    try {
      await adminClient.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
    } finally {
      await adminClient.end();
    }
  });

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

  it("first run: built binary exits 0, creates notifications, stamps dedupe columns", async () => {
    const before = await getStamps();
    expect(before.start).toBeNull();
    expect(before.end).toBeNull();

    const run = await runBinary(freshDbUrl);
    // If the binary crashed, surface its output to make the failure debuggable.
    expect(run.code, `binary exited ${run.code}\nstdout:\n${run.stdout}\nstderr:\n${run.stderr}`).toBe(0);

    // START → owner + participant (2). END → owner only (1).
    const counts = await countNotifications();
    expect(counts.start).toBe(2);
    expect(counts.end).toBe(1);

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

    const after = await getStamps();
    expect(after.start).not.toBeNull();
    expect(after.end).not.toBeNull();
  }, 60_000);

  it("second run: built binary exits 0 and is a no-op (no dupes, no re-stamp)", async () => {
    const stampsBefore = await getStamps();

    const run = await runBinary(freshDbUrl);
    expect(run.code, `binary exited ${run.code}\nstdout:\n${run.stdout}\nstderr:\n${run.stderr}`).toBe(0);

    const counts = await countNotifications();
    expect(counts.start).toBe(2);
    expect(counts.end).toBe(1);

    const stampsAfter = await getStamps();
    expect(stampsAfter.start?.getTime()).toBe(stampsBefore.start?.getTime());
    expect(stampsAfter.end?.getTime()).toBe(stampsBefore.end?.getTime());
  }, 60_000);
});
