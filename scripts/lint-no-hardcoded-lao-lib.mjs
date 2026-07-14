// @ts-check
/**
 * Shared engine for the hardcoded-Lao-literal e2e guards.
 *
 * The Playwright specs reference the shared i18n catalog (`t.*` from `./i18n`)
 * instead of raw Lao literals so a wording change in the app's string catalog —
 * or a switch of the default locale — updates the rendered UI and the test
 * selectors at once. See each artifact's `e2e/i18n.ts` for the rationale.
 *
 * This linter flags raw Lao characters that appear inside a selector or
 * assertion call (getByText / getByRole `name` / getByPlaceholder / getByLabel /
 * getByAltText / getByTitle / toContainText / toHaveText / `hasText` / Playwright
 * `text=` & `:has-text()` engines). Those should reference `t.*` instead.
 *
 * Comments are stripped before scanning (string contents are preserved), so
 * Lao text in comments never false-flags. Seeded display-name DATA (category
 * names, user names, etc. that the test itself inserts as fixtures)
 * legitimately needs to match raw Lao — mark those lines with a trailing
 * `// i18n-data` comment (optionally `// i18n-data: why`). The marker may also
 * sit on the line directly above the call, which is handy for multi-line
 * selector blocks.
 *
 * Both artifacts consume this module via a thin config wrapper
 * (artifacts/expense-tracker/e2e/lint-no-hardcoded-lao.mjs and
 * artifacts/expense-tracker-mobile/e2e/lint-no-hardcoded-lao.mjs) so parser
 * fixes land in both apps at once. Only paths and catalog-location wording
 * live in the wrappers.
 *
 * Exit code 0 = clean, 1 = violations found (or a usage error).
 */
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { scanComments } from "./lint-comment-scanner.mjs";

const LAO = /[\u0E80-\u0EFF]/;
const ALLOW_MARKER = /\/\/\s*i18n-data\b|\/\*\s*i18n-data\b[\s\S]*?\*\//;

/**
 * Selector / assertion triggers. If one of these appears on a line that also
 * carries a raw Lao string literal, the literal is treated as hardcoded UI copy.
 */
const TRIGGERS = [
  /\bgetByText\s*\(/,
  /\bgetByPlaceholder\s*\(/,
  /\bgetByLabel\s*\(/,
  /\bgetByAltText\s*\(/,
  /\bgetByTitle\s*\(/,
  /\bgetByRole\s*\(/,
  /\btoContainText\s*\(/,
  /\btoHaveText\s*\(/,
  /\bname\s*:/,
  /\bhasText\s*:/,
  /\btext\s*=/,
  /:has-text\s*\(/,
];

/**
 * Walk the source once and return, per line, the source text with comments
 * removed (string contents are preserved so literals can be inspected) plus
 * whether that line carried a comment matching `markerRe` (defaults to the
 * `i18n-data` allow marker).
 *
 * The tokenizer state machine itself lives in `lint-comment-scanner.mjs`
 * (shared with the testId-drift guard); this is a thin per-line, marker-aware
 * adapter over it.
 *
 * @param {string} src
 * @param {RegExp} [markerRe] pattern matched against each comment's text
 * @returns {{ code: string, hadMarker: boolean }[]}
 */
export function stripComments(src, markerRe = ALLOW_MARKER) {
  /** @type {{ code: string, hadMarker: boolean }[]} */
  const lines = [];
  let code = "";
  let hadMarker = false;
  let comment = "";

  const checkMarker = () => {
    if (markerRe && markerRe.test(comment)) hadMarker = true;
  };

  const pushLine = () => {
    lines.push({ code, hadMarker });
    code = "";
    hadMarker = false;
    comment = "";
  };

  scanComments(src, {
    code: (ch) => {
      code += ch;
    },
    commentOpen: (open) => {
      comment = open;
    },
    commentChar: (ch) => {
      comment += ch;
    },
    commentClose: () => {
      comment += "*/";
      checkMarker();
    },
    newline: (endedLineComment) => {
      if (endedLineComment) checkMarker();
      pushLine();
    },
    eof: (inLineComment) => {
      if (inLineComment) checkMarker();
      pushLine();
    },
  });

  return lines;
}

/**
 * Recursively collect `*.spec.ts` files under `dir`.
 *
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function findSpecs(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await findSpecs(full)));
    } else if (entry.isFile() && entry.name.endsWith(".spec.ts")) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Scan one spec file's source and return the violating lines.
 *
 * @param {string} src
 * @returns {{ line: number, text: string }[]}
 */
export function scanSource(src) {
  /** @type {{ line: number, text: string }[]} */
  const violations = [];
  const lines = stripComments(src);
  for (let idx = 0; idx < lines.length; idx++) {
    const { code, hadMarker } = lines[idx];
    if (!LAO.test(code)) continue;
    if (!TRIGGERS.some((re) => re.test(code))) continue;
    // Allow marker on the same line or the line directly above.
    const markerAbove = idx > 0 && lines[idx - 1].hadMarker;
    if (hadMarker || markerAbove) continue;
    violations.push({ line: idx + 1, text: code.trim() });
  }
  return violations;
}

/**
 * Built-in parser self-test, run on every invocation (fast). If a future
 * edit breaks comment stripping or the `i18n-data` marker mechanism, the
 * guard fails loudly instead of silently passing (or false-flagging) specs.
 */
export function selfTest() {
  const fixture = [
    'await page.getByText("ບັນທຶກ").click();', // 1: violation
    "// ຄຳອະທິບາຍພາສາລາວໃນຄອມເມັນ getByText(", // 2: comment only — clean
    '/* getByText("ຂໍ້ຄວາມ") in block comment */', // 3: clean
    'await page.getByText("ໝວດທົດສອບ"); // i18n-data: seeded fixture', // 4: allowed
    "// i18n-data: fixture name below", // 5
    'await page.getByText("ຊື່ຜູ້ໃຊ້ທົດສອບ");', // 6: allowed via line above
    'const label = "ຂໍ້ຄວາມລອຍໆ";', // 7: Lao but no trigger — clean
    'await expect(row).toHaveText("ອະນຸມັດ");', // 8: violation
  ].join("\n");

  const got = scanSource(fixture).map((v) => v.line);
  const want = [1, 8];

  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(
      "e2e i18n guard: parser self-test FAILED — scanning logic regressed.",
    );
    console.error("  expected violations on lines:", want);
    console.error("  got:                          ", got);
    return false;
  }
  return true;
}

/**
 * @typedef {Object} GuardConfig
 * @property {string} e2eDir       directory containing the *.spec.ts files
 * @property {string} appRoot      artifact root, used for relative paths in output
 * @property {string} catalogLabel human description of where the string catalog lives (e.g. "src/i18n/strings/*")
 */

/**
 * Run the guard for one artifact. Sets process.exitCode (0 clean, 1 failure).
 * @param {GuardConfig} config
 */
export async function runGuard(config) {
  const { e2eDir, appRoot, catalogLabel } = config;

  if (!selfTest()) {
    process.exitCode = 1;
    return;
  }

  const specs = (await findSpecs(e2eDir)).sort();
  if (specs.length === 0) {
    console.error(
      "e2e i18n guard: no spec files found — refusing to pass vacuously.",
    );
    process.exitCode = 1;
    return;
  }

  /** @type {{ file: string, line: number, text: string }[]} */
  const violations = [];
  for (const file of specs) {
    const src = await readFile(file, "utf8");
    for (const v of scanSource(src)) {
      violations.push({ file, ...v });
    }
  }

  if (violations.length === 0) {
    console.log(
      `e2e i18n guard: OK — no hardcoded Lao literals in ${specs.length} spec file(s).`,
    );
    return;
  }

  console.error(
    `e2e i18n guard: found ${violations.length} hardcoded Lao literal(s) in selector/assertion calls.\n`,
  );
  for (const v of violations) {
    const rel = relative(appRoot, v.file);
    console.error(`  ${rel}:${v.line}`);
    console.error(`    ${v.text}`);
  }
  console.error(
    "\nUse the shared catalog instead: import { t } from \"./i18n\" and reference t.* " +
      `so wording/locale changes in ${catalogLabel} stay in sync.\n` +
      "If this literal is seeded display-name DATA (a fixture the test itself inserts), " +
      "mark the line with a trailing `// i18n-data` comment (or place it on the line above).",
  );
  process.exitCode = 1;
}
