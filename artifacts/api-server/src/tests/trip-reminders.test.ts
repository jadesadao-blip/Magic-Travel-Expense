/**
 * Unit tests for the trip start/end reminder job (`runTripReminders`).
 *
 * What is verified:
 *  - TRIP_START fires for ACTIVE trips whose start_date is "today" (Asia/
 *    Vientiane) and notifies the owner + every participant that maps to a user;
 *    emails go only to recipients with an email on file; the trip is stamped.
 *  - TRIP_END fires for ACTIVE trips whose end_date is before today and
 *    notifies the owner only.
 *  - laoToday() computes the calendar day in Asia/Vientiane (UTC+7), so a UTC
 *    instant late in the day still resolves to the next local day.
 *
 * All DB and helper-module interactions are stubbed — no real Postgres calls.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, beforeEach } from "vitest";

const sentinels = vi.hoisted(() => ({
  tripsTable: {} as object,
  usersTable: {} as object,
}));

const state = vi.hoisted(() => ({
  startTrips: [] as Array<Record<string, unknown>>,
  endTrips: [] as Array<Record<string, unknown>>,
  users: [] as Array<{ id: number; email: string | null }>,
  updates: [] as Array<{ table: object; vals: Record<string, unknown> }>,
  tripsSelectCount: 0,
}));

const mocks = vi.hoisted(() => ({
  createNotification: vi.fn(() => Promise.resolve()),
  sendTripStartEmail: vi.fn(() => Promise.resolve(true)),
  sendTripEndEmail: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ _and: a }),
  eq: (...a: unknown[]) => ({ _eq: a }),
  isNull: (...a: unknown[]) => ({ _isNull: a }),
  lt: (...a: unknown[]) => ({ _lt: a }),
  inArray: (...a: unknown[]) => ({ _inArray: a }),
}));

vi.mock("@workspace/db", () => {
  const db = {
    select: vi.fn(() => ({
      from: (table: object) => ({
        where: () => {
          if (table === sentinels.tripsTable) {
            state.tripsSelectCount += 1;
            return Promise.resolve(
              state.tripsSelectCount === 1 ? state.startTrips : state.endTrips,
            );
          }
          return Promise.resolve(state.users);
        },
      }),
    })),
    update: (table: object) => ({
      set: (vals: Record<string, unknown>) => ({
        where: () => {
          state.updates.push({ table, vals });
          return Promise.resolve();
        },
      }),
    }),
  };
  return {
    db,
    tripsTable: sentinels.tripsTable,
    usersTable: sentinels.usersTable,
    dailyExpensesTable: { __name: "dailyExpensesTable" },
    attachmentsTable: { __name: "attachmentsTable" },
    employeeLevelsTable: { __name: "employeeLevelsTable" },
    masterCategoriesTable: { __name: "masterCategoriesTable" },
    budgetCategoriesTable: { __name: "budgetCategoriesTable" },
    activitiesTable: {},
    advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
    advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
    overseasAllowancesTable: { __name: "overseasAllowancesTable" },
    perDiemRecordsTable: { __name: "perDiemRecordsTable" },
    tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
    tripSettlementsTable: { __name: "tripSettlementsTable" },
    tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
    tripTemplatesTable: { __name: "tripTemplatesTable" },
    tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
    exchangeLogsTable: { __name: "exchangeLogsTable" },
    exchangeRateCacheTable: { __name: "exchangeRateCacheTable" },
    exportLogsTable: { __name: "exportLogsTable" },
    notificationsTable: { __name: "notificationsTable" },
    aiJobsTable: { __name: "aiJobsTable" },
    companySettingsTable: { __name: "companySettingsTable" },
    externalExchangesTable: {},
  } satisfies DbMockModule;
});

const { createNotification, sendTripStartEmail, sendTripEndEmail } = mocks;

vi.mock("../lib/notifications", () => ({ createNotification: mocks.createNotification }));
vi.mock("../lib/email", () => ({
  sendTripStartEmail: mocks.sendTripStartEmail,
  sendTripEndEmail: mocks.sendTripEndEmail,
}));

import { runTripReminders, laoToday } from "../lib/tripReminders";

const silentLogger = {
  info: () => {},
  error: () => {},
  warn: () => {},
  debug: () => {},
  fatal: () => {},
} as unknown as import("pino").Logger;

beforeEach(() => {
  state.startTrips = [];
  state.endTrips = [];
  state.users = [];
  state.updates = [];
  state.tripsSelectCount = 0;
  createNotification.mockClear();
  sendTripStartEmail.mockClear();
  sendTripEndEmail.mockClear();
});

describe("laoToday", () => {
  it("resolves a late-UTC instant to the next Asia/Vientiane calendar day", () => {
    // 2026-06-28 23:30 UTC is 2026-06-29 06:30 in Vientiane (UTC+7).
    expect(laoToday(new Date("2026-06-28T23:30:00Z"))).toBe("2026-06-29");
  });

  it("formats as YYYY-MM-DD", () => {
    expect(laoToday(new Date("2026-01-05T03:00:00Z"))).toBe("2026-01-05");
  });
});

describe("runTripReminders — TRIP_START", () => {
  it("notifies owner + participant-users and stamps the trip", async () => {
    state.startTrips = [
      {
        id: 7,
        tripName: "Vientiane Field Visit",
        ownerId: 1,
        status: "ACTIVE",
        participants: [{ userId: 2 }, { userId: null }, { userId: 1 }],
      },
    ];
    state.users = [
      { id: 1, email: "owner@example.com" },
      { id: 2, email: null },
    ];

    const now = new Date("2026-06-28T03:00:00Z");
    const result = await runTripReminders(now, silentLogger);

    // Owner (1) + participant (2); participant null skipped; owner deduped.
    expect(createNotification).toHaveBeenCalledTimes(2);
    expect(createNotification).toHaveBeenCalledWith(1, 7, "TRIP_START", expect.any(String), expect.any(String));
    expect(createNotification).toHaveBeenCalledWith(2, 7, "TRIP_START", expect.any(String), expect.any(String));

    // Only owner has an email on file.
    expect(sendTripStartEmail).toHaveBeenCalledTimes(1);
    expect(sendTripStartEmail).toHaveBeenCalledWith("owner@example.com", "Vientiane Field Visit", 7);

    // Trip stamped with startReminderSentAt.
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].vals).toHaveProperty("startReminderSentAt", now);

    expect(result.startTripsProcessed).toBe(1);
    expect(result.notificationsCreated).toBe(2);
    expect(result.emailsSent).toBe(1);
    expect(result.errors).toBe(0);
  });

  it("does not stamp the trip when notification creation throws", async () => {
    state.startTrips = [
      { id: 9, tripName: "Broken", ownerId: 1, status: "ACTIVE", participants: [] },
    ];
    state.users = [{ id: 1, email: "owner@example.com" }];
    createNotification.mockRejectedValueOnce(new Error("db down"));

    const result = await runTripReminders(new Date("2026-06-28T03:00:00Z"), silentLogger);

    expect(state.updates).toHaveLength(0);
    expect(result.startTripsProcessed).toBe(0);
    expect(result.errors).toBe(1);
  });
});

describe("runTripReminders — TRIP_END", () => {
  it("notifies the owner only and stamps endReminderSentAt", async () => {
    state.endTrips = [
      {
        id: 11,
        tripName: "Past Trip",
        ownerId: 5,
        status: "ACTIVE",
        participants: [{ userId: 6 }],
      },
    ];
    state.users = [{ id: 5, email: "boss@example.com" }];

    const now = new Date("2026-06-28T03:00:00Z");
    const result = await runTripReminders(now, silentLogger);

    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(createNotification).toHaveBeenCalledWith(5, 11, "TRIP_END", expect.any(String), expect.any(String));
    expect(sendTripEndEmail).toHaveBeenCalledTimes(1);
    expect(sendTripEndEmail).toHaveBeenCalledWith("boss@example.com", "Past Trip", 11);

    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].vals).toHaveProperty("endReminderSentAt", now);

    expect(result.endTripsProcessed).toBe(1);
    expect(result.errors).toBe(0);
  });
});
