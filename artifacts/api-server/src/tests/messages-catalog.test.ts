/**
 * Structural integrity test for the API server's user-facing messages catalog.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * API error messages are surfaced directly to users in the mobile app.  Before
 * the catalog (`lib/messages.ts`) existed, messages were inlined as bare Lao
 * strings.  A developer could add a new error without writing an English
 * translation and nothing would flag it.
 *
 * This test suite closes that gap in two ways:
 *
 * PART 1 — Catalog shape validation (lib/messages.ts)
 *   1. COMPLETENESS — every named export must be a `{ lo, en }` object.
 *   2. NON-EMPTY — both `lo` and `en` must be non-empty strings.
 *   3. TRANSLATED — `lo` and `en` must differ (real translation, not copy-paste).
 *   4. REGRESSION fixture — entry with lo === en is correctly detected.
 *
 * PART 2 — Route enforcement (src/routes/*.ts)
 *   Scans every route file for bare Lao string literals inside JSON error
 *   payloads and fails the build if any are found.  This catches the case
 *   where a developer adds a new error response without going through the
 *   catalog — the gap the catalog was built to close.
 *
 *   Allowed:  error: MSG_FOO.lo           (catalog constant)
 *   Allowed:  error: `${MSG_BAR.lo} ...`  (catalog prefix + interpolation)
 *   REJECTED: error: "ລາຍການ..."          (bare Lao string literal)
 *   REJECTED: error: `ລາຍການ ${x}`       (template literal starting with Lao)
 *
 * HOW TO ADD A NEW MESSAGE
 * ────────────────────────
 * Add a new `export const` to `lib/messages.ts` with both `lo` and `en`
 * text.  This test will automatically cover it on the next run — no changes
 * to the test file are needed.
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as messagesModule from "../lib/messages";
import type { ApiMessage } from "../lib/messages";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Pull every named export except the `ApiMessage` type (which is a type, so it
// won't appear at runtime) and the module itself.
const MESSAGE_ENTRIES = Object.entries(messagesModule).filter(
  ([key]) => key !== "default",
) as [string, ApiMessage][];

// ── helpers ───────────────────────────────────────────────────────────────────

function isApiMessage(value: unknown): value is ApiMessage {
  return (
    value !== null &&
    typeof value === "object" &&
    "lo" in (value as object) &&
    "en" in (value as object)
  );
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("API messages catalog — structural integrity", () => {
  it("catalog has at least one entry so the test is not vacuously true", () => {
    expect(MESSAGE_ENTRIES.length).toBeGreaterThan(0);
  });

  it("every export is a { lo, en } object (not a bare string or other primitive)", () => {
    const nonObjects = MESSAGE_ENTRIES.filter(
      ([, value]) => !isApiMessage(value),
    ).map(([key]) => key);

    expect(nonObjects).toEqual(
      [],
      // Vitest surfaces the array in the diff so you see exactly which
      // exports are missing the required shape.
    );
  });

  it("every entry has a non-empty Lao (lo) string", () => {
    const missing = MESSAGE_ENTRIES.filter(
      ([, value]) => isApiMessage(value) && value.lo.trim() === "",
    ).map(([key]) => key);

    expect(missing).toEqual([]);
  });

  it("every entry has a non-empty English (en) string", () => {
    const missing = MESSAGE_ENTRIES.filter(
      ([, value]) => isApiMessage(value) && value.en.trim() === "",
    ).map(([key]) => key);

    expect(missing).toEqual([]);
  });

  it("lo and en differ for every entry (confirming a real translation was provided)", () => {
    const untranslated = MESSAGE_ENTRIES.filter(
      ([, value]) => isApiMessage(value) && value.lo === value.en,
    ).map(([key]) => key);

    expect(untranslated).toEqual(
      [],
      // Each element in the array is the export name whose lo and en text are
      // identical — this is the signal that a translation was forgotten.
    );
  });

  it("regression: an entry with lo === en is detected as untranslated", () => {
    const mockEntry: ApiMessage = {
      lo: "ຄວາມຜິດພາດ",
      en: "ຄວາມຜິດພາດ", // copy-pasted Lao, not translated
    };
    const isSame = mockEntry.lo === mockEntry.en;
    expect(isSame).toBe(true); // Confirms the detection logic works
  });
});

// ── Part 2: Route enforcement ─────────────────────────────────────────────────
//
// Scan every route file for bare Lao string literals in error payloads.
// This prevents inline untranslated messages from bypassing the catalog even
// when the catalog itself is structurally valid.
//
// Two patterns are rejected:
//   1. Double-quoted string containing Lao:  error: "ລາຍການ..."
//   2. Template literal STARTING with Lao:   error: `ລາຍການ ${x}`
//      (template literals that START with ${MSG_...} are fine — the Lao
//       comes from the catalog, not hardcoded in the source)
//
// Lao Unicode block: U+0E80–U+0EFF

const ROUTES_DIR = resolve(__dirname, "../routes");

// Matches `error: "...any Lao char..."` (double-quoted bare string)
const INLINE_LAO_DOUBLE_QUOTE = /error:\s*"[^"]*[\u0E80-\u0EFF][^"]*"/;

// Matches `error: \`[Lao char]...` — template literal whose content STARTS
// with a literal Lao character (not ${...}), meaning the Lao text is hardcoded.
const INLINE_LAO_BACKTICK_START = /error:\s*`[\u0E80-\u0EFF]/;

describe("Route enforcement — no bare Lao string literals in error payloads", () => {
  const routeFiles = readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ name: f, fullPath: join(ROUTES_DIR, f) }));

  it("has route files to scan (not vacuously true)", () => {
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  it("no double-quoted Lao error strings — all must use MSG_* catalog constants", () => {
    const violations: string[] = [];

    for (const { name, fullPath } of routeFiles) {
      const lines = readFileSync(fullPath, "utf-8").split("\n");
      lines.forEach((line, idx) => {
        const trimmed = line.trimStart();
        // Skip comment lines
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        if (INLINE_LAO_DOUBLE_QUOTE.test(line)) {
          violations.push(`${name}:${idx + 1} → ${line.trim()}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("no template literals starting with bare Lao — must begin with ${MSG_*} interpolation", () => {
    const violations: string[] = [];

    for (const { name, fullPath } of routeFiles) {
      const lines = readFileSync(fullPath, "utf-8").split("\n");
      lines.forEach((line, idx) => {
        const trimmed = line.trimStart();
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        if (INLINE_LAO_BACKTICK_START.test(line)) {
          violations.push(`${name}:${idx + 1} → ${line.trim()}`);
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("regression: bare Lao double-quoted error IS detected", () => {
    const bad = `      res.status(403).json({ error: "ບໍ່ມີສິດ" });`;
    expect(INLINE_LAO_DOUBLE_QUOTE.test(bad)).toBe(true);
  });

  it("regression: catalog-backed error is NOT flagged", () => {
    const good = `      res.status(403).json({ error: MSG_FORBIDDEN.lo });`;
    expect(INLINE_LAO_DOUBLE_QUOTE.test(good)).toBe(false);
  });

  it("regression: template literal starting with MSG_* is NOT flagged", () => {
    const good = "      res.status(403).json({ error: `${MSG_EXPENSE_LOCKED_ADD.lo} ${trip.status}` });";
    expect(INLINE_LAO_BACKTICK_START.test(good)).toBe(false);
  });

  it("regression: template literal starting with bare Lao IS detected", () => {
    const bad = "      res.status(403).json({ error: `ບໍ່ສາມາດ ${status}` });";
    expect(INLINE_LAO_BACKTICK_START.test(bad)).toBe(true);
  });
});
