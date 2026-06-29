/**
 * Structural integrity tests for the mobile app's i18n string catalog.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The language-toggle test only samples a few representative strings per
 * screen.  A developer could add a new English string that still contains Lao
 * text (or vice-versa), or add an entire screen module to one locale without
 * adding it to the other, and nothing would flag it.
 *
 * These tests close that gap structurally:
 *
 *   1. SHAPE — lo and en trees must have identical key structures at every
 *      level, including inside arrays.  A missing module key, missing leaf
 *      key, extra array element, or key that exists in one locale only will
 *      fail this test.
 *
 *   2. CONTENT — every string-valued leaf must differ between lo and en,
 *      confirming the text was actually translated.  The traversal descends
 *      into arrays using numeric index paths so string elements inside arrays
 *      (e.g., `tripDetail.menuOptions.0`) are validated too.  Intentionally-
 *      shared values (brand names, locale labels) are excluded via a leaf-
 *      level allowlist.  Intentionally-shared subtrees (the devRoles array
 *      which is identical in both locales) are excluded via a subtree-level
 *      allowlist.
 *
 *   3. REGRESSION — a focused fixture proves that an identical lo/en string
 *      inside an array is correctly flagged as untranslated, so the traversal
 *      cannot silently miss copy-pasted array entries.
 *
 *   4. ALLOWLIST INTEGRITY — every path in both allowlists still resolves to
 *      a real key in both locale trees, so stale exemptions are caught.
 *
 * What is intentionally skipped:
 *   • Function values — template functions are compared structurally (both
 *     locales must have the same key as "function"), but their output is not
 *     asserted here; runtime behaviour is exercised by feature tests.
 *   • Empty strings — both locales intentionally share the empty-string
 *     sentinel (e.g. `actionLabelNone: ""`).
 */

import { strings } from "../constants/strings";

// ── allowlists ────────────────────────────────────────────────────────────────

/**
 * Full dot-separated paths of string LEAVES whose lo and en values are
 * intentionally identical (brand names, locale self-labels, etc.).
 *
 * Add a new entry here ONLY when the duplication is deliberate — and leave a
 * short comment explaining why.
 */
const SHARED_LEAF_PATHS = new Set<string>([
  // Brand name — same across all locales by design.
  "landing.title",
  // Accessibility label for the dismiss action — English-only string shared
  // into the Lao build so screen-reader users always get the expected label.
  "landing.dismissHintA11y",
  // The Lao locale name written in Lao script — intentionally identical in
  // both locales so settings UI always shows "ລາວ" regardless of language.
  "settings.languageLao",
  // The English locale name — always rendered as "English" regardless of the
  // active language.
  "settings.languageEnglish",
  // Brand abbreviation and product name — not localised.
  "summary.brandBadge",
  "summary.brandName",
  "newTrip.appName",
  "newTrip.badge",
  // ISO date format placeholder — universally understood, not localised.
  "newTrip.datePlaceholder",
  "external.datePlaceholder",
  // Currency symbol + ISO code — not translated by convention.
  "tripDetail.usdLabel",
  "summary.usdLabel",
]);

/**
 * Full dot-separated paths of SUBTREES (arrays or nested objects) that are
 * intentionally identical in both locales and should be skipped entirely.
 *
 * Add a new entry here ONLY when every leaf within the subtree is
 * deliberately the same in lo and en — and leave a short comment explaining
 * why.
 */
const SHARED_SUBTREE_PATHS = new Set<string>([
  // devRoles is an array of { role, label, lao } objects used exclusively by
  // the dev quick-login panel; its content is the same in both locales by
  // design (role codes and Lao labels are not localised).
  "landing.devRoles",
]);

// ── helpers ───────────────────────────────────────────────────────────────────

type ShapePrimitive = "string" | "function" | "empty-string";
type Shape = ShapePrimitive | Shape[] | { [key: string]: Shape };

/**
 * Reduce a value to its structural shape — type tag for primitives/functions,
 * array of element shapes for arrays, recursive key-map for plain objects.
 * The shape of two trees can be compared with `toEqual` to assert identical
 * key structures including array lengths and element types.
 */
function shapeOf(value: unknown): Shape {
  if (typeof value === "function") return "function";
  if (Array.isArray(value)) return (value as unknown[]).map(shapeOf);
  if (typeof value === "string") {
    return value === "" ? "empty-string" : "string";
  }
  if (value !== null && typeof value === "object") {
    const result: { [key: string]: Shape } = {};
    for (const key of Object.keys(value as object).sort()) {
      result[key] = shapeOf((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  return "string";
}

/**
 * Walk lo and en in parallel, collecting every string-valued leaf that must
 * differ between the two locales.
 *
 * Arrays are descended into using numeric index path segments so that string
 * elements inside arrays (e.g. `tripDetail.menuOptions.0`) are validated.
 *
 * Skips: functions, empty strings, subtrees listed in SHARED_SUBTREE_PATHS.
 * Allowlisted leaf paths (SHARED_LEAF_PATHS) are collected into `shared`.
 */
function collectStringLeaves(
  loNode: unknown,
  enNode: unknown,
  path: string,
  mustDiffer: Array<{ path: string; lo: string; en: string }>,
  shared: Array<{ path: string; value: string }>,
): void {
  // Skip entire allowlisted subtrees (arrays or nested objects).
  if (SHARED_SUBTREE_PATHS.has(path)) return;

  if (typeof loNode === "function" || typeof enNode === "function") return;

  // Descend into arrays element-by-element using numeric index paths.
  if (Array.isArray(loNode) && Array.isArray(enNode)) {
    for (let i = 0; i < loNode.length; i++) {
      collectStringLeaves(
        loNode[i],
        enNode[i],
        `${path}.${i}`,
        mustDiffer,
        shared,
      );
    }
    return;
  }

  if (typeof loNode === "string" && typeof enNode === "string") {
    if (loNode === "") return; // empty-string sentinel — intentionally shared
    if (SHARED_LEAF_PATHS.has(path)) {
      shared.push({ path, value: loNode });
    } else {
      mustDiffer.push({ path, lo: loNode, en: enNode });
    }
    return;
  }

  if (loNode !== null && typeof loNode === "object") {
    for (const key of Object.keys(loNode as object)) {
      collectStringLeaves(
        (loNode as Record<string, unknown>)[key],
        (enNode as Record<string, unknown>)[key],
        path === "" ? key : `${path}.${key}`,
        mustDiffer,
        shared,
      );
    }
  }
}

/** Resolve a dot-separated path against a value; returns undefined if missing. */
function resolvePath(root: unknown, dotPath: string): unknown {
  return dotPath.split(".").reduce<unknown>(
    (node, key) =>
      node !== null && typeof node === "object"
        ? (node as Record<string, unknown>)[key]
        : undefined,
    root,
  );
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("strings catalog — structural integrity", () => {
  it("lo and en trees have identical key shapes (including array lengths)", () => {
    expect(shapeOf(strings.lo)).toEqual(shapeOf(strings.en));
  });

  it("every string-valued leaf is translated (lo !== en) except allowlisted shared values", () => {
    const mustDiffer: Array<{ path: string; lo: string; en: string }> = [];
    const shared: Array<{ path: string; value: string }> = [];

    for (const module of Object.keys(strings.lo) as Array<
      keyof typeof strings.lo
    >) {
      collectStringLeaves(
        strings.lo[module],
        strings.en[module],
        module,
        mustDiffer,
        shared,
      );
    }

    // Every non-allowlisted leaf must differ between lo and en.
    const untranslated = mustDiffer.filter((leaf) => leaf.lo === leaf.en);

    expect(untranslated).toEqual(
      [],
      // Vitest surfaces the actual array in the diff, making it easy to see
      // exactly which keys still have the same text in both locales.
    );

    // Sanity: at least one leaf was inspected so the test isn't vacuously true.
    expect(mustDiffer.length).toBeGreaterThan(0);

    // Sanity: array-element paths are actually reached by the traversal.
    const paths = mustDiffer.map((l) => l.path);
    expect(paths.some((p) => /\.\d+$/.test(p))).toBe(true);
  });

  it("regression: a copy-pasted Lao string inside an array is detected as untranslated", () => {
    // Simulate a developer accidentally leaving Lao text in an English array.
    const mockLo = { opts: ["ສະຫຼຸບ", "ຍົກເລີກ"] };
    const mockEn = { opts: ["ສະຫຼຸບ", "Cancel"] }; // first element still Lao

    const mustDiffer: Array<{ path: string; lo: string; en: string }> = [];
    const shared: Array<{ path: string; value: string }> = [];

    collectStringLeaves(mockLo, mockEn, "", mustDiffer, shared);

    const untranslated = mustDiffer.filter((l) => l.lo === l.en);
    expect(untranslated).toHaveLength(1);
    expect(untranslated[0]).toMatchObject({
      path: "opts.0",
      lo: "ສະຫຼຸບ",
      en: "ສະຫຼຸບ",
    });
  });

  it("leaf allowlist paths exist, resolve to strings, and are equal in both locales", () => {
    for (const dotPath of SHARED_LEAF_PATHS) {
      const loVal = resolvePath(strings.lo, dotPath);
      const enVal = resolvePath(strings.en, dotPath);

      // Stale entries (path no longer exists) should be removed from the allowlist.
      expect(typeof loVal).toBe("string"); // lo path: "${dotPath}"
      expect(typeof enVal).toBe("string"); // en path: "${dotPath}"
      expect(loVal).toBe(enVal);           // must still be equal: "${dotPath}"
    }
  });

  it("subtree allowlist paths exist and are deeply equal in both locales", () => {
    for (const dotPath of SHARED_SUBTREE_PATHS) {
      const loVal = resolvePath(strings.lo, dotPath);
      const enVal = resolvePath(strings.en, dotPath);

      // Stale entries (path no longer exists) should be removed from the allowlist.
      expect(loVal).toBeDefined();   // lo path: "${dotPath}"
      expect(enVal).toBeDefined();   // en path: "${dotPath}"
      // The subtree must be structurally and deeply equal in both locales — that
      // is the definition of "intentionally shared".
      expect(loVal).toEqual(enVal); // must still be equal: "${dotPath}"
    }
  });
});
