import { useCallback, useMemo, useState } from "react";

import { TRIPS, type MockExpense, type MockTrip, type Status } from "@/components/proto/mockData";

/**
 * In-memory state for the prototype.
 *
 * WHY THIS EXISTS
 * ───────────────
 * The first prototype rendered fixtures and nothing more: saving an expense
 * showed a toast but changed no data, so the reviewer's verdict — "there is no
 * logic, it only switches tabs" — was correct. Real state means a saved expense
 * appears in the list, the trip total moves, the budget bar advances, and the
 * over-budget warning can actually trigger. Those consequences are the thing
 * being evaluated.
 *
 * Deliberately a plain hook, not context or a store library: one owner at the
 * root, passed down. A prototype should not out-engineer the app it proposes.
 */

export interface NewExpenseInput {
  tripId: string;
  title: string;
  category: string;
  icon: MockExpense["icon"];
  amountLak: number;
  paid: MockExpense["paid"];
}

export interface NewTripInput {
  name: string;
  place: string;
  dates: string;
  budgetLak: number;
  advanceLak: number;
  days: number;
  people: number;
}

export function useProtoStore() {
  const [trips, setTrips] = useState<MockTrip[]>(() => TRIPS.map((t) => ({ ...t })));

  const addExpense = useCallback((input: NewExpenseInput) => {
    setTrips((prev) =>
      prev.map((trip) => {
        if (trip.id !== input.tripId) return trip;

        // New entries land on the latest day already recorded, or day 1 for an
        // empty trip — matching how someone files an expense as it happens.
        const day = trip.expenses.length
          ? Math.max(...trip.expenses.map((e) => e.day))
          : 1;
        const sameDay = trip.expenses.find((e) => e.day === day);

        const expense: MockExpense = {
          id: `e${Date.now()}`,
          title: input.title || input.category,
          category: input.category,
          icon: input.icon,
          amountLak: input.amountLak,
          paid: input.paid,
          day,
          date: sameDay?.date ?? "ມື້ນີ້",
        };

        const spentLak = trip.spentLak + input.amountLak;
        return {
          ...trip,
          spentLak,
          expenses: [expense, ...trip.expenses],
        };
      }),
    );
  }, []);

  const addTrip = useCallback((input: NewTripInput) => {
    const trip: MockTrip = {
      id: `t${Date.now()}`,
      ...input,
      status: "ACTIVE",
      spentLak: 0,
      expenses: [],
    };
    setTrips((prev) => [trip, ...prev]);
    return trip.id;
  }, []);

  const setStatus = useCallback((tripId: string, status: Status, note?: string) => {
    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId
          ? { ...t, status, note: status === "REJECTED" ? note : undefined }
          : t,
      ),
    );
  }, []);

  const deleteExpense = useCallback((tripId: string, expenseId: string) => {
    setTrips((prev) =>
      prev.map((trip) => {
        if (trip.id !== tripId) return trip;
        const gone = trip.expenses.find((e) => e.id === expenseId);
        if (!gone) return trip;
        return {
          ...trip,
          spentLak: trip.spentLak - gone.amountLak,
          expenses: trip.expenses.filter((e) => e.id !== expenseId),
        };
      }),
    );
  }, []);

  /** Trips a manager still has to act on — drives the tab badge. */
  const pendingCount = useMemo(
    () => trips.filter((t) => t.status === "SUBMITTED").length,
    [trips],
  );

  /** Trips the traveller still has to act on. */
  const myActionCount = useMemo(
    () => trips.filter((t) => t.status === "ACTIVE" || t.status === "REJECTED").length,
    [trips],
  );

  return { trips, addExpense, addTrip, setStatus, deleteExpense, pendingCount, myActionCount };
}

export type ProtoStore = ReturnType<typeof useProtoStore>;
