#!/usr/bin/env node
// @ts-check
/**
 * Guard against hardcoded Lao UI wording in the Playwright e2e suite.
 *
 * The specs reference the shared i18n catalog (`t.*` from `./i18n`) instead of
 * raw Lao literals so a wording change in `constants/strings/*` — or a switch of
 * the default locale — updates the rendered UI and the test selectors at once.
 * See `e2e/i18n.ts` for the rationale.
 *
 * This linter flags raw Lao characters that appear inside a selector or
 * assertion call (getByText / getByRole `name` / getByPlaceholder / getByLabel /
 * getByAltText / getByTitle / toContainText / toHaveText / `hasText` / Playwright
 * `text=` & `:has-text()` engines). Those should reference `t.*` instead.
 *
 * Seeded display-name DATA (category names, user names, etc. that the test
 * itself inserts as fixtures) legitimately needs to match raw Lao. Mark those
 * lines with a trailing `// i18n-data` comment (optionally `// i18n-data: why`)
 * to allow them. The marker may also sit on the line directly above the call,
 * which is handy for multi-line selector blocks.
 *
 * Exit code 0 = clean, 1 = violations found (or a usage error).
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const E2E_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_LABEL_ROOT = join(E2E_DIR, "..");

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
 * Walk the file once and return, per line, the source text with comments
 * removed (string contents are preserved so we can inspect literals) plus
 * whether that line carried an `// i18n-data` allow marker.
 *
 * @param {string} src
 * @returns {{ code: string, hadMarker: boolean }[]}
 */
function stripComments(src) {
  /** @type {{ code: string, hadMarker: boolean }[]} */
  const lines = [];
  let code = "";
  let hadMarker = false;
  let i = 0;
  let state = "code"; // code | line-comment | block-comment | sq | dq | tpl
  let comment = "";

  const pushLine = () => {
    lines.push({ code, hadMarker });
    code = "";
    hadMarker = false;
    comment = "";
  };

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "\n") {
      if (state === "line-comment") {
        if (ALLOW_MARKER.test(comment)) hadMarker = true;
        state = "code";
      }
      pushLine();
      i++;
      continue;
    }

    switch (state) {
      case "code":
        if (ch === "/" && next === "/") {
          state = "line-comment";
          comment = "//";
          i += 2;
        } else if (ch === "/" && next === "*") {
          state = "block-comment";
          comment = "/*";
          i += 2;
        } else if (ch === "'") {
          state = "sq";
          code += ch;
          i++;
        } else if (ch === '"') {
          state = "dq";
          code += ch;
          i++;
        } else if (ch === "`") {
          state = "tpl";
          code += ch;
          i++;
        } else {
          code += ch;
          i++;
        }
        break;

      case "line-comment":
        comment += ch;
        i++;
        break;

      case "block-comment":
        comment += ch;
        if (ch === "*" && next === "/") {
          comment += "/";
          if (ALLOW_MARKER.test(comment)) hadMarker = true;
          state = "code";
          i += 2;
        } else {
          i++;
        }
        break;

      case "sq":
      case "dq":
      case "tpl": {
        code += ch;
        const quote = state === "sq" ? "'" : state === "dq" ? '"' : "`";
        if (ch === "\\") {
          // keep escaped char verbatim
          if (next !== undefined) {
            code += next;
            i += 2;
          } else {
            i++;
          }
        } else if (ch === quote) {
          state = "code";
          i++;
        } else {
          i++;
        }
        break;
      }
    }
  }

  if (state === "line-comment" && ALLOW_MARKER.test(comment)) hadMarker = true;
  pushLine();
  return lines;
}

/** @param {string} dir @returns {Promise<string[]>} */
async function findSpecs(dir) {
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

async function main() {
  const specs = (await findSpecs(E2E_DIR)).sort();
  /** @type {{ file: string, line: number, text: string }[]} */
  const violations = [];

  for (const file of specs) {
    const src = await readFile(file, "utf8");
    const lines = stripComments(src);
    for (let idx = 0; idx < lines.length; idx++) {
      const { code, hadMarker } = lines[idx];
      if (!LAO.test(code)) continue;
      if (!TRIGGERS.some((re) => re.test(code))) continue;
      // Allow marker on the same line or the line directly above.
      const markerAbove = idx > 0 && lines[idx - 1].hadMarker;
      if (hadMarker || markerAbove) continue;
      violations.push({
        file,
        line: idx + 1,
        text: code.trim(),
      });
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
    const rel = relative(REPO_LABEL_ROOT, v.file);
    console.error(`  ${rel}:${v.line}`);
    console.error(`    ${v.text}`);
  }
  console.error(
    "\nUse the shared catalog instead: import { t } from \"./i18n\" and reference t.* " +
      "so wording/locale changes stay in sync.\n" +
      "If this literal is seeded display-name DATA (a fixture the test itself inserts), " +
      "mark the line with a trailing `// i18n-data` comment (or place it on the line above).",
  );
  process.exitCode = 1;
}

main().catch((err) => {
  console.error("e2e i18n guard: unexpected error", err);
  process.exitCode = 1;
});
