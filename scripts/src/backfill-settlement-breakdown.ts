import { db, tripsTable, tripSettlementsTable } from "@workspace/db";
import { calculateTripSettlement } from "@workspace/api-server/src/services/settlementCalculator";
import { eq } from "drizzle-orm";

/**
 * One-off, idempotent backfill of the multi-currency settlement breakdown for
 * trips that were CLEARED before that breakdown was persisted.
 *
 * For every CLEARED trip that has a trip_settlements row we recompute the
 * breakdown with the SAME calculateTripSettlement used by the clearing path
 * and write the multi-currency columns. The single-currency fields
 * (actualTotalLak / advanceAmountLak / settlementAmount) and all other
 * settlement metadata are left untouched.
 *
 * Safe to re-run: it overwrites the multi-currency columns with freshly
 * computed values every time.
 */

const num2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : "0.00");

/**
 * Return the job label to include in Slack notifications.
 * Reads BACKFILL_JOB_NAME from the environment; falls back to a generic label
 * when not set so messages are still meaningful without extra configuration.
 * Exported for unit testing.
 */
export function getJobLabel(): string {
  return process.env.BACKFILL_JOB_NAME || "backfill-settlement-breakdown";
}

/**
 * Parse the BACKFILL_FAILURE_THRESHOLD environment variable.
 * Returns the parsed non-negative integer, or 0 for undefined / invalid values.
 * Exported for unit testing.
 */
export function parseFailureThreshold(raw: string | undefined): number {
  if (raw === undefined) return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    console.warn(
      `BACKFILL_FAILURE_THRESHOLD="${raw}" is not a non-negative integer — falling back to 0.`,
    );
    return 0;
  }
  return n;
}

/**
 * Maximum number of per-trip failures tolerated before the script exits with a
 * non-zero code.  Set BACKFILL_FAILURE_THRESHOLD=N in the environment to
 * override.  Defaults to 0 (any failure is fatal).
 */
const FAILURE_THRESHOLD = parseFailureThreshold(process.env.BACKFILL_FAILURE_THRESHOLD);

/**
 * Send a Slack failure notification via an incoming webhook URL.
 * No-ops silently when BACKFILL_SLACK_WEBHOOK_URL is not set.
 * Exported for unit testing.
 */
export async function notifySlack(
  total: number,
  failed: number,
  logsUrl: string,
): Promise<void> {
  const webhookUrl = process.env.BACKFILL_SLACK_WEBHOOK_URL;
  if (!webhookUrl) return;

  const text =
    `:warning: *Backfill settlement-breakdown exceeded failure threshold*\n` +
    `• Job: ${getJobLabel()}\n` +
    `• Trips processed: ${total}\n` +
    `• Failures: ${failed} (threshold: ${FAILURE_THRESHOLD})\n` +
    `• <${logsUrl}|View logs>`;

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      console.warn(
        `Slack notification failed: HTTP ${res.status} ${res.statusText}`,
      );
    }
  } catch (err) {
    console.warn(
      `Slack notification error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Send a Slack success-summary notification via an incoming webhook URL.
 * No-ops silently when BACKFILL_SLACK_WEBHOOK_URL is not set or when
 * BACKFILL_NOTIFY_ON_SUCCESS is not set to "true".
 * Exported for unit testing.
 */
export async function notifySlackSuccess(
  updated: number,
  failed: number,
  logsUrl: string,
): Promise<void> {
  const webhookUrl = process.env.BACKFILL_SLACK_WEBHOOK_URL;
  if (!webhookUrl) return;
  if (process.env.BACKFILL_NOTIFY_ON_SUCCESS !== "true") return;

  const failureLine =
    failed === 0
      ? `• No failures`
      : `• Failures: ${failed} (within threshold — tolerated)`;

  const text =
    `:white_check_mark: *Backfill settlement-breakdown completed successfully*\n` +
    `• Job: ${getJobLabel()}\n` +
    `• Trips updated: ${updated}\n` +
    `${failureLine}\n` +
    `• <${logsUrl}|View logs>`;

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      console.warn(
        `Slack success notification failed: HTTP ${res.status} ${res.statusText}`,
      );
    }
  } catch (err) {
    console.warn(
      `Slack success notification error: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Check that all expected environment variables are present and emit a single
 * consolidated warning block for any that are missing.
 *
 * Only warns in non-development environments (NODE_ENV !== "development").
 * Does NOT abort the run — callers continue regardless.
 * Exported for unit testing.
 */
export function checkEnvVars(): void {
  if (process.env.NODE_ENV === "development") return;

  const missing: { name: string; hint: string }[] = [];

  if (!process.env.BACKFILL_SLACK_WEBHOOK_URL) {
    missing.push({
      name: "BACKFILL_SLACK_WEBHOOK_URL",
      hint: "Slack failure/success alerts will be silently skipped",
    });
  }

  if (!process.env.BACKFILL_LOGS_URL) {
    missing.push({
      name: "BACKFILL_LOGS_URL",
      hint: "Slack alerts will contain a placeholder link",
    });
  }

  if (process.env.BACKFILL_FAILURE_THRESHOLD === undefined) {
    missing.push({
      name: "BACKFILL_FAILURE_THRESHOLD",
      hint: "defaults to 0 — any single trip failure will be fatal",
    });
  } else {
    const raw = process.env.BACKFILL_FAILURE_THRESHOLD;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) {
      missing.push({
        name: "BACKFILL_FAILURE_THRESHOLD",
        hint: `"${raw}" is not a non-negative integer — falling back to 0`,
      });
    }
  }

  if (!process.env.BACKFILL_JOB_NAME) {
    missing.push({
      name: "BACKFILL_JOB_NAME",
      hint: "Slack messages will use the generic fallback label",
    });
  }

  if (missing.length === 0) return;

  const lines = [
    `[backfill] Missing environment variable${missing.length > 1 ? "s" : ""} (non-development):`,
    ...missing.map((v) => `  • ${v.name} — ${v.hint}`),
  ];
  console.warn(lines.join("\n"));
}

export interface BackfillResult {
  updated: number;
  failed: number;
}

/**
 * Core backfill logic — exported for unit testing.
 * Returns counts of rows updated vs skipped due to errors.
 */
export async function backfill(): Promise<BackfillResult> {
  const rows = await db
    .select({
      tripId: tripsTable.id,
      settlementId: tripSettlementsTable.id,
    })
    .from(tripSettlementsTable)
    .innerJoin(tripsTable, eq(tripSettlementsTable.tripId, tripsTable.id))
    .where(eq(tripsTable.status, "CLEARED"));

  console.log(`Found ${rows.length} CLEARED trip(s) with a settlement row.`);

  let updated = 0;
  let failed = 0;
  for (const { tripId } of rows) {
    try {
      const mc = await calculateTripSettlement(tripId);

      // Closing rate = USD obtained per unit of FCY when converting leftover FCY
      // back to USD (IN exchanges). Null when no FCY was returned. Mirrors the
      // CLEARED block in routes/trips.ts.
      const closingRate =
        mc.returned_fcy_amount > 0
          ? (mc.returned_fcy_as_usd / mc.returned_fcy_amount).toFixed(4)
          : null;

      await db
        .update(tripSettlementsTable)
        .set({
          advanceUsd: num2(mc.advance_usd),
          exchangedUsd: num2(mc.exchanged_usd),
          remainingUsd: num2(mc.remaining_usd),
          advanceFcy: num2(mc.advance_fcy),
          spentFcy: num2(mc.spent_fcy),
          remainingFcy: num2(mc.remaining_fcy),
          returnedFcyAsUsd: num2(mc.returned_fcy_as_usd),
          returnedFcy: num2(mc.returned_fcy_amount),
          returnedUsd: num2(mc.total_returned_usd),
          netExpenseUsd: num2(mc.net_expense_usd),
          fcyCode: mc.fcy_code,
          closingRate,
        })
        .where(eq(tripSettlementsTable.tripId, tripId));

      updated += 1;
      console.log(
        `  trip #${tripId}: advanceUsd=${num2(mc.advance_usd)} fcy=${mc.fcy_code ?? "-"} ` +
          `spentFcy=${num2(mc.spent_fcy)} netExpenseUsd=${num2(mc.net_expense_usd)} ` +
          `closingRate=${closingRate ?? "-"}`,
      );
    } catch (err) {
      failed += 1;
      console.error(`  trip #${tripId}: SKIPPED — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { updated, failed };
}

/**
 * Main backfill flow with exit-code logic — exported for unit testing.
 * Calls backfill(), logs summary, and exits non-zero when failures exceed the
 * supplied threshold.
 */
export async function runBackfill(failureThreshold: number): Promise<void> {
  checkEnvVars();
  const { updated, failed } = await backfill();
  const total = updated + failed;
  console.log(
    `Backfill complete. Updated ${updated} settlement row(s), skipped ${failed} due to errors.`,
  );

  // Placeholder fallback — ops should set BACKFILL_LOGS_URL to point at
  // their real log aggregator (Datadog, CloudWatch, etc.) so the Slack
  // alert links somewhere useful.
  const logsUrl =
    process.env.BACKFILL_LOGS_URL ??
    "https://replit.com/@workspace/expense-tracker";

  if (failed > failureThreshold) {
    console.error(
      `ERROR: ${failed} trip(s) failed, which exceeds the allowed threshold of ${failureThreshold}. ` +
        `Set BACKFILL_FAILURE_THRESHOLD=${failed} to suppress this exit code.`,
    );

    await notifySlack(total, failed, logsUrl);

    process.exit(1);
    return;
  }

  await notifySlackSuccess(updated, failed, logsUrl);

  process.exit(0);
}

async function main() {
  await runBackfill(parseFailureThreshold(process.env.BACKFILL_FAILURE_THRESHOLD));
}

// Only run when executed directly (not imported by tests or other modules).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
