import { Router, type IRouter } from "express";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

const CACHE_TTL_MS = 30 * 60 * 1000;

interface CacheEntry {
  rate: number;
  fetchedAt: number;
}

const rateCache = new Map<string, CacheEntry>();

function cacheKey(from: string, to: string): string {
  return `${from}:${to}`;
}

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

    const key = cacheKey(from, to);
    const cached = rateCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      res.json({ rate: cached.rate, fetchedAt: cached.fetchedAt, cached: true });
      return;
    }

    const rate = await fetchLiveRate(from, to);
    if (rate === null) {
      res.json({ rate: null, fetchedAt: null, cached: false });
      return;
    }

    const entry: CacheEntry = { rate, fetchedAt: Date.now() };
    rateCache.set(key, entry);
    res.json({ rate: entry.rate, fetchedAt: entry.fetchedAt, cached: false });
  },
);

export default router;
