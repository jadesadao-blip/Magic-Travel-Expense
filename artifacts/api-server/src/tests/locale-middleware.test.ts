/**
 * Tests for per-request locale resolution (`lib/locale.ts`).
 *
 * WHY THIS FILE EXISTS
 * ────────────────────
 * The messages catalog carries both `lo` and `en` text, but routes used to
 * always return `.lo`.  The `attachLocale` middleware + `msg()` helper let the
 * API serve English to English-locale clients with zero per-route logic.
 *
 * These tests prove two things:
 *   1. `pickLocale` resolves the right language from raw header values
 *      (X-Locale override, Accept-Language with q-values, default fallback).
 *   2. End-to-end through a real Express app, the `Accept-Language` / `X-Locale`
 *      header toggles the language of an error response built with `msg()`.
 */

import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import { attachLocale, msg, pickLocale } from "../lib/locale";
import { MSG_TRIP_NOT_FOUND } from "../lib/messages";

describe("pickLocale — header resolution", () => {
  it("defaults to Lao when no headers are provided", () => {
    expect(pickLocale(undefined, undefined)).toBe("lo");
    expect(pickLocale(null, null)).toBe("lo");
    expect(pickLocale("", "")).toBe("lo");
  });

  it("resolves English from Accept-Language", () => {
    expect(pickLocale("en-US,en;q=0.9")).toBe("en");
    expect(pickLocale("en")).toBe("en");
  });

  it("resolves Lao from Accept-Language", () => {
    expect(pickLocale("lo-LA,lo;q=0.9")).toBe("lo");
  });

  it("respects q-values when ranking languages", () => {
    // Lao has higher quality than English -> Lao wins.
    expect(pickLocale("en;q=0.5,lo;q=0.9")).toBe("lo");
    // English has higher quality than Lao -> English wins.
    expect(pickLocale("lo;q=0.3,en;q=0.8")).toBe("en");
  });

  it("falls back to the first supported language when q-values are absent", () => {
    expect(pickLocale("fr-FR,en-US,lo")).toBe("en");
  });

  it("falls back to default for unsupported languages only", () => {
    expect(pickLocale("fr-FR,de-DE")).toBe("lo");
  });

  it("X-Locale overrides Accept-Language", () => {
    expect(pickLocale("lo-LA", "en")).toBe("en");
    expect(pickLocale("en-US", "lo")).toBe("lo");
  });

  it("ignores an unsupported X-Locale and falls back to Accept-Language", () => {
    expect(pickLocale("en-US", "fr")).toBe("en");
  });
});

describe("attachLocale + msg — end-to-end through Express", () => {
  const app = express();
  app.use(attachLocale);
  app.get("/probe", (req, res) => {
    res.status(404).json({ error: msg(req, MSG_TRIP_NOT_FOUND) });
  });

  it("returns Lao by default (no Accept-Language)", async () => {
    const res = await request(app).get("/probe");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe(MSG_TRIP_NOT_FOUND.lo);
  });

  it("returns English when Accept-Language is English", async () => {
    const res = await request(app)
      .get("/probe")
      .set("Accept-Language", "en-US,en;q=0.9");
    expect(res.body.error).toBe(MSG_TRIP_NOT_FOUND.en);
  });

  it("returns Lao when Accept-Language is Lao", async () => {
    const res = await request(app)
      .get("/probe")
      .set("Accept-Language", "lo-LA,lo;q=0.9");
    expect(res.body.error).toBe(MSG_TRIP_NOT_FOUND.lo);
  });

  it("X-Locale header toggles the response language", async () => {
    const en = await request(app).get("/probe").set("X-Locale", "en");
    expect(en.body.error).toBe(MSG_TRIP_NOT_FOUND.en);

    const lo = await request(app).get("/probe").set("X-Locale", "lo");
    expect(lo.body.error).toBe(MSG_TRIP_NOT_FOUND.lo);
  });
});
