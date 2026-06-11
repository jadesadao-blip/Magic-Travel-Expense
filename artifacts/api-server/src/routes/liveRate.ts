import { Router, type IRouter } from "express";
import { requireAuth } from "../lib/auth";
import { db, exchangeRateCacheTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const CACHE_TTL_MS = 30 * 60 * 1000;

async function fetchLiveRate(from: string, to: string): Promise<number | null> {
  const base = from.toLowerCase();
  const target = to.toLowerCase();

  const urls = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${base}.min.json`,
    `https://latest.currency-api.pages.dev/v1/currencies/${base}.min.json`,
  ];

  for (const url of urls) {
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) continue;
      const data = (await resp.json()) as Record<string, unknown>;
      const rates = data[base];
      if (rates && typeof rates === "object" && target in (rates as Record<string, unknown>)) {
        const rate = (rates as Record<string, number>)[target];
        if (typeof rate === "number" && rate > 0) return rate;
      }
    } catch {
      // try next URL
    }
  }
  return null;
}

async function getDbCached(from: string, to: string) {
  const rows = await db
    .select()
    .from(exchangeRateCacheTable)
    .where(
      and(
        eq(exchangeRateCacheTable.fromCurrency, from),
        eq(exchangeRateCacheTable.toCurrency, to),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function upsertDbCache(from: string, to: string, rate: number, fetchedAt: Date) {
  await db
    .insert(exchangeRateCacheTable)
    .values({
      fromCurrency: from,
      toCurrency: to,
      rate,
      fetchedAt,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [exchangeRateCacheTable.fromCurrency, exchangeRateCacheTable.toCurrency],
      set: {
        rate,
        fetchedAt,
        updatedAt: new Date(),
      },
    });
}

async function refreshInBackground(from: string, to: string): Promise<void> {
  try {
    const rate = await fetchLiveRate(from, to);
    if (rate === null) {
      logger.warn({ from, to }, "Background rate refresh: external fetch returned null");
      return;
    }
    await upsertDbCache(from, to, rate, new Date());
  } catch (err) {
    logger.error({ from, to, err }, "Background rate refresh failed");
  }
}

router.get(
  "/live-rate",
  requireAuth,
  async (req, res): Promise<void> => {
    const from = String(req.query.from ?? "").toUpperCase().trim();
    const to = String(req.query.to ?? "").toUpperCase().trim();

    if (!from || !to) {
      res.status(400).json({ error: "from and to query params are required" });
      return;
    }
    if (from === to) {
      res.status(400).json({ error: "from and to must differ" });
      return;
    }

    const cached = await getDbCached(from, to);
    const now = Date.now();

    if (cached) {
      const ageMs = now - cached.fetchedAt.getTime();
      const isStale = ageMs >= CACHE_TTL_MS;

      if (isStale) {
        refreshInBackground(from, to).catch(() => {});
      }

      res.json({
        rate: cached.rate,
        fetchedAt: cached.fetchedAt.getTime(),
        cached: true,
      });
      return;
    }

    const rate = await fetchLiveRate(from, to);
    if (rate === null) {
      res.json({ rate: null, fetchedAt: null, cached: false });
      return;
    }

    const fetchedAt = new Date();
    await upsertDbCache(from, to, rate, fetchedAt);

    res.json({ rate, fetchedAt: fetchedAt.getTime(), cached: false });
  },
);

export default router;
