import { and, eq, isNull, lt, inArray } from "drizzle-orm";
import { db, tripsTable, usersTable } from "@workspace/db";
import type { Logger } from "pino";
import { logger as defaultLogger } from "./logger";
import { createNotification } from "./notifications";
import { sendTripStartEmail, sendTripEndEmail } from "./email";

export const TRIP_START = "TRIP_START";
export const TRIP_END = "TRIP_END";

const START_TITLE = "ການເດີນທາງເລີ່ມມື້ນີ້";
const START_MESSAGE = "ການເດີນທາງເລີ່ມມື້ນີ້ — ກະລຸນາບັນທຶກຄ່າໃຊ້ຈ່າຍ";
const END_TITLE = "ການເດີນທາງສິ້ນສຸດແລ້ວ";
const END_MESSAGE = "ການເດີນທາງສິ້ນສຸດແລ້ວ — ກະລຸນາເຄຍເງິນ (ສະສາງ)";

/**
 * Compute "today" as a `YYYY-MM-DD` string in the company's timezone
 * (Asia/Vientiane, UTC+7). Trip start/end dates are stored as date-only
 * strings, so comparisons must use the same calendar day the travellers see —
 * not the server's UTC day.
 */
export function laoToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Vientiane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  // en-CA yields YYYY-MM-DD.
  return parts;
}

export interface TripReminderResult {
  todayStr: string;
  startTripsProcessed: number;
  endTripsProcessed: number;
  notificationsCreated: number;
  emailsSent: number;
  errors: number;
}

interface RecipientRow {
  id: number;
  email: string | null;
}

/** Resolve the unique set of user rows (id + email) for a list of user ids. */
async function resolveUsers(userIds: number[]): Promise<Map<number, RecipientRow>> {
  const map = new Map<number, RecipientRow>();
  const unique = Array.from(new Set(userIds.filter((id): id is number => typeof id === "number")));
  if (unique.length === 0) return map;
  const rows = await db
    .select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable)
    .where(inArray(usersTable.id, unique));
  for (const r of rows) map.set(r.id, r);
  return map;
}

/**
 * Run the trip start/end reminder job once.
 *
 * - TRIP_START: trips whose start_date is today, status ACTIVE, not yet stamped.
 *   Notifies the owner and every participant that maps to a real user.
 * - TRIP_END: trips whose end_date is before today, status still ACTIVE (not
 *   CLEARED), not yet stamped. Notifies the owner only.
 *
 * In-app notifications are the source of truth; emails are best-effort and never
 * block stamping. A trip is stamped only after its in-app notifications are
 * created so a crash mid-run re-processes it on the next run (no silent skips).
 */
export async function runTripReminders(
  now: Date = new Date(),
  log: Logger = defaultLogger,
): Promise<TripReminderResult> {
  const todayStr = laoToday(now);
  const result: TripReminderResult = {
    todayStr,
    startTripsProcessed: 0,
    endTripsProcessed: 0,
    notificationsCreated: 0,
    emailsSent: 0,
    errors: 0,
  };

  log.info({ todayStr }, "Trip reminder job: starting");

  // ── TRIP_START ──────────────────────────────────────────────────────────
  const startTrips = await db
    .select()
    .from(tripsTable)
    .where(
      and(
        eq(tripsTable.status, "ACTIVE"),
        eq(tripsTable.startDate, todayStr),
        isNull(tripsTable.startReminderSentAt),
        isNull(tripsTable.deletedAt),
      ),
    );

  for (const trip of startTrips) {
    try {
      const participantIds = (trip.participants ?? [])
        .map((p) => p.userId)
        .filter((id): id is number => typeof id === "number");
      const recipientIds = Array.from(new Set([trip.ownerId, ...participantIds]));
      const users = await resolveUsers(recipientIds);

      for (const userId of recipientIds) {
        await createNotification(userId, trip.id, TRIP_START, START_TITLE, START_MESSAGE);
        result.notificationsCreated += 1;

        const email = users.get(userId)?.email;
        if (email) {
          const sent = await sendTripStartEmail(email, trip.tripName, trip.id);
          if (sent) result.emailsSent += 1;
        }
      }

      await db
        .update(tripsTable)
        .set({ startReminderSentAt: now })
        .where(eq(tripsTable.id, trip.id));
      result.startTripsProcessed += 1;
    } catch (err) {
      result.errors += 1;
      log.error({ err, tripId: trip.id }, "Trip reminder job: failed to process TRIP_START");
    }
  }

  // ── TRIP_END ────────────────────────────────────────────────────────────
  const endTrips = await db
    .select()
    .from(tripsTable)
    .where(
      and(
        eq(tripsTable.status, "ACTIVE"),
        lt(tripsTable.endDate, todayStr),
        isNull(tripsTable.endReminderSentAt),
        isNull(tripsTable.deletedAt),
      ),
    );

  for (const trip of endTrips) {
    try {
      await createNotification(trip.ownerId, trip.id, TRIP_END, END_TITLE, END_MESSAGE);
      result.notificationsCreated += 1;

      const users = await resolveUsers([trip.ownerId]);
      const email = users.get(trip.ownerId)?.email;
      if (email) {
        const sent = await sendTripEndEmail(email, trip.tripName, trip.id);
        if (sent) result.emailsSent += 1;
      }

      await db
        .update(tripsTable)
        .set({ endReminderSentAt: now })
        .where(eq(tripsTable.id, trip.id));
      result.endTripsProcessed += 1;
    } catch (err) {
      result.errors += 1;
      log.error({ err, tripId: trip.id }, "Trip reminder job: failed to process TRIP_END");
    }
  }

  log.info(result, "Trip reminder job: complete");
  return result;
}
