/**
 * Per-request locale resolution for user-facing API messages.
 *
 * WHY THIS FILE EXISTS
 * ────────────────────
 * The messages catalog (`lib/messages.ts`) carries both `lo` (Lao) and `en`
 * (English) text for every user-facing error.  Historically routes always sent
 * the `.lo` variant, so an English-speaking mobile client received Lao error
 * messages.  This module reads the client's preferred language from the request
 * headers and exposes a `msg(req, MSG_X)` helper that picks the right field —
 * no per-route conditional logic required.
 *
 * RESOLUTION ORDER
 * ────────────────
 *   1. `X-Locale` header   — explicit client override (e.g. "en", "lo").
 *   2. `Accept-Language`   — standard browser/OS header, q-values respected.
 *   3. Default             — Lao (`lo`), the app's primary language.
 *
 * USAGE
 * ─────
 *   app.use(attachLocale);                       // once, in app.ts
 *   res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
 */

import type { Request, Response, NextFunction } from "express";
import type { ApiMessage } from "./messages";

export type Locale = "lo" | "en";

export const DEFAULT_LOCALE: Locale = "lo";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      locale?: Locale;
    }
  }
}

/**
 * Map a raw language tag (e.g. "en-US", "lo", "EN") to a supported `Locale`,
 * or `null` if it does not match any supported language.
 */
function normalizeTag(tag: string): Locale | null {
  const t = tag.trim().toLowerCase();
  if (t.startsWith("en")) return "en";
  if (t.startsWith("lo")) return "lo";
  return null;
}

/**
 * Resolve the preferred locale from the raw header values.  Exposed separately
 * from the middleware so it can be unit-tested without an Express request.
 *
 * `xLocale` (the `X-Locale` header) wins over `acceptLanguage` so a client can
 * force a language regardless of OS settings.
 */
export function pickLocale(
  acceptLanguage?: string | null,
  xLocale?: string | null,
): Locale {
  if (xLocale) {
    const explicit = normalizeTag(xLocale);
    if (explicit) return explicit;
  }

  if (acceptLanguage) {
    const ranked = acceptLanguage
      .split(",")
      .map((part) => {
        const [tag, ...params] = part.trim().split(";");
        let q = 1;
        for (const p of params) {
          const m = p.trim().match(/^q=([0-9.]+)$/);
          if (m) q = Number.parseFloat(m[1]);
        }
        return { tag: tag.trim(), q: Number.isFinite(q) ? q : 0 };
      })
      .sort((a, b) => b.q - a.q);

    for (const { tag } of ranked) {
      const loc = normalizeTag(tag);
      if (loc) return loc;
    }
  }

  return DEFAULT_LOCALE;
}

/**
 * Express middleware: attach the resolved locale to `req.locale`.
 */
export function attachLocale(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  req.locale = pickLocale(req.header("accept-language"), req.header("x-locale"));
  next();
}

/**
 * Pick the correct language field from a catalog message for this request.
 * Falls back to the default locale when no locale was attached.
 */
export function msg(req: Request, message: ApiMessage): string {
  return message[req.locale ?? DEFAULT_LOCALE];
}
