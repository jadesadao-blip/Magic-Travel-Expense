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
 *      a real key in both locale trees, so stale exemptions are caught.  For
 *      the leaf allowlist this also re-checks that lo and en are still equal:
 *      if a previously-exempted string was later translated differently in the
 *      two locales it is no longer "intentionally shared", and leaving it on
 *      the allowlist would silently mask that real translation — so the test
 *      fails and names the offending path.
 *
 *   5. ALLOWLIST JUSTIFICATION — every entry in both allowlists carries a
 *      non-empty `reason` string, enforced at test time so the schema cannot
 *      be silently bypassed.
 *
 * What is intentionally skipped:
 *   • Function values — template functions are compared structurally (both
 *     locales must have the same key as "function"), but their output is not
 *     asserted here; runtime behaviour is exercised by feature tests.
 *   • Empty strings — both locales intentionally share the empty-string
 *     sentinel (e.g. `actionLabelNone: ""`).
 */

import { strings } from "../constants/strings";

// ── allowlist types ───────────────────────────────────────────────────────────

/**
 * A single allowlist entry.  `reason` is required and must be non-empty —
 * this is enforced by the "allowlist justification" test below so that a
 * developer cannot silence a failing test by adding a path without explaining
 * why the duplication is deliberate.
 */
interface LeafAllowlistEntry {
  /** Dot-separated path to the string leaf (e.g. `"landing.title"`). */
  path: string;
  /** Why this leaf is intentionally identical in lo and en. Must be non-empty. */
  reason: string;
}

interface SubtreeAllowlistEntry {
  /** Dot-separated path to the subtree root (e.g. `"landing.devRoles"`). */
  path: string;
  /** Why every leaf within this subtree is intentionally the same in lo and en. Must be non-empty. */
  reason: string;
}

// ── allowlists ────────────────────────────────────────────────────────────────

/**
 * Full dot-separated paths of string LEAVES whose lo and en values are
 * intentionally identical (brand names, locale self-labels, etc.).
 *
 * Add a new entry here ONLY when the duplication is deliberate.  The `reason`
 * field is required and validated by the "allowlist justification" test — a
 * blank or missing reason will fail CI.
 */
const SHARED_LEAF_ALLOWLIST: readonly LeafAllowlistEntry[] = [
  {
    path: "landing.title",
    reason:
      "Brand name — same across all locales by design.",
  },
  {
    path: "landing.dismissHintA11y",
    reason:
      "Accessibility label for the dismiss action — English-only string shared into the Lao build so screen-reader users always get the expected label.",
  },
  {
    path: "settings.languageLao",
    reason:
      "The Lao locale name written in Lao script — intentionally identical in both locales so settings UI always shows 'ລາວ' regardless of language.",
  },
  {
    path: "settings.languageEnglish",
    reason:
      "The English locale name — always rendered as 'English' regardless of the active language.",
  },
  {
    path: "landing.continueWithApple",
    reason:
      "'Continue with Apple' — Apple's brand-mandated sign-in button copy; kept in English in both locales per Apple's Sign in with Apple guidelines.",
  },
  {
    path: "landing.continueWithGoogle",
    reason:
      "'Continue with Google' — Google's brand-mandated sign-in button copy; kept in English in both locales per Google's sign-in branding guidelines.",
  },
  {
    path: "landing.phonePlaceholder",
    reason:
      "'+856 20 …' — Lao phone-number format example; digits and country code are universal, not localised.",
  },
  {
    path: "summary.brandBadge",
    reason: "Brand abbreviation — not localised.",
  },
  {
    path: "summary.brandName",
    reason: "Product name — not localised.",
  },
  {
    path: "newTrip.appName",
    reason: "App name — not localised.",
  },
  {
    path: "newTrip.badge",
    reason: "Brand badge — not localised.",
  },
  {
    path: "newTrip.datePlaceholder",
    reason: "ISO date format placeholder — universally understood, not localised.",
  },
  {
    path: "external.datePlaceholder",
    reason: "ISO date format placeholder — universally understood, not localised.",
  },
  {
    path: "addExpense.splitAmountPlaceholder",
    reason: "Numeric input placeholder ('0') — digits are universal, not localised.",
  },
  {
    path: "addExpense.attachPdfButton",
    reason: "'PDF' — file-format acronym, universally understood, not localised.",
  },
  {
    path: "perDiem.title",
    reason: "'Per Diem' — the term used untranslated in both locales, mirroring the web app's cardPerDiem.title.",
  },
  {
    path: "external.activitySuggestions.0.key",
    reason: "Identifier key used as a lookup code in the API — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.activitySuggestions.1.key",
    reason: "Identifier key used as a lookup code in the API — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.activitySuggestions.2.key",
    reason: "Identifier key used as a lookup code in the API — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.activitySuggestions.3.key",
    reason: "Identifier key used as a lookup code in the API — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.activitySuggestions.4.key",
    reason: "Identifier key used as a lookup code in the API — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.activitySuggestions.5.key",
    reason: "Identifier key used as a lookup code in the API — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.0.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.1.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.2.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.3.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.4.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.5.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.expenseTypes.6.key",
    reason: "Identifier key used as a lookup code — not a display string, intentionally the same in both locales.",
  },
  {
    path: "external.totalCashPlaceholder",
    reason: "Numeric zero placeholder — universally understood, not localised.",
  },
  {
    path: "tripDetail.usdLabel",
    reason: "Currency symbol + ISO code — not translated by convention.",
  },
  {
    path: "summary.usdLabel",
    reason: "Currency symbol + ISO code — not translated by convention.",
  },
];

/**
 * Full dot-separated paths of SUBTREES (arrays or nested objects) that are
 * intentionally identical in both locales and should be skipped entirely.
 *
 * Add a new entry here ONLY when every leaf within the subtree is deliberately
 * the same in lo and en.  The `reason` field is required and validated by the
 * "allowlist justification" test — a blank or missing reason will fail CI.
 */
const SHARED_SUBTREE_ALLOWLIST: readonly SubtreeAllowlistEntry[] = [
  {
    path: "landing.devRoles",
    reason:
      "devRoles is an array of { role, label, lao } objects used exclusively by the dev quick-login panel; its content is the same in both locales by design (role codes and Lao labels are not localised).",
  },
];

// ── derived lookup sets (built from the structured allowlists above) ───────────

const SHARED_LEAF_PATHS = new Set(SHARED_LEAF_ALLOWLIST.map((e) => e.path));
const SHARED_SUBTREE_PATHS = new Set(
  SHARED_SUBTREE_ALLOWLIST.map((e) => e.path),
);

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

/**
 * Audit a set of leaf allowlist paths against the lo/en trees.
 *
 * Returns two independent buckets of problems:
 *   • `missing` — the path no longer resolves to a string leaf in BOTH locales
 *     (the key was renamed or removed), so the exemption is dead.
 *   • `stale`   — the path still resolves, but lo and en have DIVERGED, so the
 *     value is no longer genuinely shared.  A leaf only belongs on the allowlist
 *     while it is deliberately identical in both locales; once it is translated
 *     differently, keeping it exempt would silently mask that real translation
 *     from the "every leaf is translated" content test.
 *
 * Both buckets carry the offending path so a failing assertion points straight
 * at the allowlist entry that must be removed.
 */
function auditLeafAllowlist(
  allowlistPaths: Iterable<string>,
  lo: unknown,
  en: unknown,
): {
  missing: string[];
  stale: Array<{ path: string; lo: string; en: string }>;
} {
  const missing: string[] = [];
  const stale: Array<{ path: string; lo: string; en: string }> = [];

  for (const dotPath of allowlistPaths) {
    const loVal = resolvePath(lo, dotPath);
    const enVal = resolvePath(en, dotPath);

    if (typeof loVal !== "string" || typeof enVal !== "string") {
      missing.push(dotPath);
      continue;
    }

    if (loVal !== enVal) {
      stale.push({ path: dotPath, lo: loVal, en: enVal });
    }
  }

  return { missing, stale };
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

  it("leaf allowlist paths exist, resolve to strings, and are still equal in both locales", () => {
    const { missing, stale } = auditLeafAllowlist(
      SHARED_LEAF_PATHS,
      strings.lo,
      strings.en,
    );

    // Dead exemptions: the path no longer resolves to a string leaf in both
    // locales — the key was renamed or removed, so drop it from the allowlist.
    // The failing diff lists each offending path.
    expect(missing).toEqual([]);

    // Stale exemptions: the leaf was later translated differently in lo and en,
    // so it is no longer "intentionally shared". Leaving it allowlisted would
    // silently mask a real translation from the content test — remove it. The
    // failing diff lists each offending { path, lo, en }.
    expect(stale).toEqual([]);
  });

  it("regression: an allowlisted leaf that was later translated is flagged as stale (and removed/renamed paths as missing)", () => {
    // brand.name is still genuinely shared; brand.tagline was translated after
    // being allowlisted (now divergent); brand.gone no longer exists.
    const lo = { brand: { name: "MagicExpense", tagline: "ຕິດຕາມລາຍຈ່າຍ" } };
    const en = { brand: { name: "MagicExpense", tagline: "Track expenses" } };

    const { missing, stale } = auditLeafAllowlist(
      ["brand.name", "brand.tagline", "brand.gone"],
      lo,
      en,
    );

    expect(missing).toEqual(["brand.gone"]);
    expect(stale).toEqual([
      { path: "brand.tagline", lo: "ຕິດຕາມລາຍຈ່າຍ", en: "Track expenses" },
    ]);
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

  it("every allowlist entry has a non-empty reason — entries without justification are rejected", () => {
    // This test enforces the schema contract: a developer cannot silence a
    // content test by adding a path to an allowlist without explaining why.
    // The TypeScript type requires `reason: string` at compile time; this
    // test ensures the value is actually non-empty at runtime.

    const leafViolations = SHARED_LEAF_ALLOWLIST.filter(
      (e) => typeof e.reason !== "string" || e.reason.trim() === "",
    ).map((e) => e.path);

    const subtreeViolations = SHARED_SUBTREE_ALLOWLIST.filter(
      (e) => typeof e.reason !== "string" || e.reason.trim() === "",
    ).map((e) => e.path);

    expect(leafViolations).toEqual(
      [],
      // Each path listed above has a blank or missing reason — add one.
    );

    expect(subtreeViolations).toEqual(
      [],
      // Each path listed above has a blank or missing reason — add one.
    );
  });
});
