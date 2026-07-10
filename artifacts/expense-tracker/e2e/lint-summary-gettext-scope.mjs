#!/usr/bin/env node
// @ts-check
/**
 * Guard against unscoped `page.getByText(...)` on the trip summary page.
 *
 * The summary page (`/trips/:id/summary`) permanently renders a HIDDEN
 * PrintableReport whose text duplicates the visible labels and amounts.
 * An unscoped `page.getByText(...).first()` can resolve to one of those
 * hidden print nodes and fail `toBeVisible()` — this has already flaked
 * twice (reserve-remaining, expense-flow).
 *
 * Rule: after a `page.goto(".../summary")`, text lookups must be scoped to a
 * visible container, e.g.
 *
 *   page.getByTestId("trip-summary-content").getByText(...)
 *   card.getByText(...) / dialog.getByText(...)
 *
 * Detection is a lexical state machine per spec file:
 *   - a `.goto("<url containing /summary>")` turns the "on summary page"
 *     state ON; any other `.goto(...)` turns it OFF;
 *   - a `test(...)` / `test.describe(...)` / hook boundary resets it OFF
 *     (each test starts from its own navigation);
 *   - while ON, a direct `page.getByText(` match is a violation.
 *
 * Scoped lookups (`content.getByText`, `card.getByText`,
 * `page.getByTestId(...).getByText(...)`) never match the violation pattern.
 *
 * If a specific lookup is genuinely safe (e.g. it targets text that only
 * exists outside the PrintableReport), mark the line — or the line directly
 * above — with `// summary-print-safe` (optionally `// summary-print-safe: why`).
 *
 * Exit code 0 = clean, 1 = violations found (or a usage error).
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { stripComments, findSpecs } from "./lint-utils.mjs";

const E2E_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_LABEL_ROOT = join(E2E_DIR, "..");

const ALLOW_MARKER =
  /\/\/\s*summary-print-safe\b|\/\*\s*summary-print-safe\b[\s\S]*?\*\//;

// `.goto(` followed by a string literal — captures the URL text so we can
// tell summary navigations apart from any other navigation.
const GOTO_RE = /\.goto\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g;

// A `test(...)` / `test.describe(...)` / `test.beforeEach(...)` boundary:
// each test/hook starts from its own navigation, so the summary state from
// earlier lexical code no longer applies. Deliberately excludes
// `test.step(...)` — a step runs inside the current test, so the summary
// state must survive it.
const TEST_BOUNDARY_RE =
  /\btest\s*(?:\.\s*(?:describe|beforeEach|beforeAll|afterEach|afterAll|only|skip|fixme|fail|serial|parallel|use)\s*)*\(/g;

// Direct, unscoped text lookup on the page object (possibly split across
// lines: `page\n  .getByText(`). Scoped chains like
// `page.getByTestId(...).getByText(...)` do NOT match because another call
// sits between `page` and `.getByText`.
const UNSCOPED_RE = /\bpage\s*\.\s*getByText\s*\(/g;

/**
 * @param {string} text
 * @param {number} offset
 * @returns {number} 1-based line number of `offset` within `text`
 */
function lineAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text[i] === "\n") line++;
  }
  return line;
}

async function main() {
  const specs = (await findSpecs(E2E_DIR)).sort();
  /** @type {{ file: string, line: number, text: string }[]} */
  const violations = [];
  let filesChecked = 0;

  for (const file of specs) {
    const src = await readFile(file, "utf8");
    const strippedLines = stripComments(src, ALLOW_MARKER);
    const stripped = strippedLines.map((l) => l.code).join("\n");

    // Only spec files that actually navigate to a summary page are relevant.
    if (!/\.goto\s*\([^)]*\/summary/.test(stripped)) continue;
    filesChecked++;

    /** @type {{ offset: number, kind: "goto-summary" | "goto-other" | "reset" | "lookup" }[]} */
    const events = [];

    for (const m of stripped.matchAll(GOTO_RE)) {
      events.push({
        offset: m.index,
        kind: m[2].includes("/summary") ? "goto-summary" : "goto-other",
      });
    }
    for (const m of stripped.matchAll(TEST_BOUNDARY_RE)) {
      events.push({ offset: m.index, kind: "reset" });
    }
    for (const m of stripped.matchAll(UNSCOPED_RE)) {
      events.push({ offset: m.index, kind: "lookup" });
    }

    events.sort((a, b) => a.offset - b.offset);

    let onSummary = false;
    for (const ev of events) {
      switch (ev.kind) {
        case "goto-summary":
          onSummary = true;
          break;
        case "goto-other":
        case "reset":
          onSummary = false;
          break;
        case "lookup": {
          if (!onSummary) break;
          const line = lineAt(stripped, ev.offset);
          const idx = line - 1;
          const hadMarker =
            strippedLines[idx]?.hadMarker ||
            (idx > 0 && strippedLines[idx - 1].hadMarker);
          if (hadMarker) break;
          violations.push({
            file,
            line,
            text: strippedLines[idx]?.code.trim() ?? "",
          });
          break;
        }
      }
    }
  }

  if (violations.length === 0) {
    console.log(
      `e2e summary-scope guard: OK — no unscoped page.getByText after a /summary navigation ` +
        `(${filesChecked} summary-visiting spec file(s) of ${specs.length}).`,
    );
    return;
  }

  console.error(
    `e2e summary-scope guard: found ${violations.length} unscoped page.getByText(...) call(s) ` +
      `after navigating to a /summary page.\n`,
  );
  for (const v of violations) {
    const rel = relative(REPO_LABEL_ROOT, v.file);
    console.error(`  ${rel}:${v.line}`);
    console.error(`    ${v.text}`);
  }
  console.error(
    "\nThe trip summary page renders a HIDDEN PrintableReport that duplicates visible " +
      "labels and amounts, so page.getByText(...).first() can resolve to a hidden node " +
      "and fail toBeVisible().\n" +
      'Scope the lookup to a visible container instead, e.g.\n' +
      '  page.getByTestId("trip-summary-content").getByText(...)\n' +
      "or a closer testid-scoped locator (card.getByText, dialog.getByText, ...).\n" +
      "If this lookup is genuinely safe, mark the line (or the line above) with " +
      "`// summary-print-safe: <why>`.",
  );
  process.exitCode = 1;
}

main().catch((err) => {
  console.error("e2e summary-scope guard: unexpected error", err);
  process.exitCode = 1;
});
