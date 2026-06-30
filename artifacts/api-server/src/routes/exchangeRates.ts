import { Router, type IRouter } from "express";
import { requireAuth } from "../lib/auth";
import { db, exchangeLogsTable } from "@workspace/db";
import { or, eq, desc } from "drizzle-orm";

const router: IRouter = Router();

/**
 * Returns the most recent exchange log rate per foreign currency (against LAK).
 * Rate is expressed as "LAK per 1 unit of foreign currency", which is the same
 * orientation used by the trip exchange-rate inputs.
 */
router.get(
  "/exchange-rates/latest",
  requireAuth,
  async (_req, res): Promise<void> => {
    const logs = await db
      .select()
      .from(exchangeLogsTable)
      .where(
        or(
          eq(exchangeLogsTable.fromCurrency, "LAK"),
          eq(exchangeLogsTable.toCurrency, "LAK"),
        ),
      )
      .orderBy(desc(exchangeLogsTable.exchangeDate), desc(exchangeLogsTable.id));

    const latestByForeignCurrency = new Map<
      string,
      { currency: string; rate: number; loggedAt: string }
    >();

    for (const log of logs) {
      const foreignCur =
        log.fromCurrency === "LAK" ? log.toCurrency : log.fromCurrency;
      if (latestByForeignCurrency.has(foreignCur)) continue;
      if (!(log.fromAmount > 0) || !(log.toAmount > 0)) continue;

      const lakPerUnit =
        log.fromCurrency === "LAK"
          ? log.fromAmount / log.toAmount
          : log.toAmount / log.fromAmount;

      if (!(lakPerUnit > 0)) continue;

      latestByForeignCurrency.set(foreignCur, {
        currency: foreignCur,
        rate: lakPerUnit,
        loggedAt: log.exchangeDate,
      });
    }

    res.json(Array.from(latestByForeignCurrency.values()));
  },
);

export default router;
