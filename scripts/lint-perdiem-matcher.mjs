#!/usr/bin/env node
// @ts-check
/**
 * Guard against re-copying the per-diem name matcher.
 *
 * The per-diem name-normalization rule (stripping the " · 70%" reduction
 * suffix / trailing "(...)" annotation before matching traveller names) and
 * the unnamed-row fallback rule live ONLY in lib/perdiem-rules/src/index.ts
 * (stripPerDiemNameMarkers / normalizePerDiemName / buildPerDiemRoster).
 * The rule was historically copy-pasted three times; when copies diverged,
 * per-diem budget vs actual silently disagreed and trips were falsely
 * flagged over budget.
 *
 * This linter fails the check run when a "70%" marker is used as a MATCHER
 * anywhere outside lib/perdiem-rules — i.e. "70%" appears on a line that
 * also performs string/regex matching (.replace/.match/.test/.split/
 * .endsWith/.startsWith/.includes/.indexOf/new RegExp) or inside a regex
 * literal. Building the label (plain string concat of " · 70%") is fine and
 * is not flagged; comments are stripped before scanning.
 *
 * Fix: import stripPerDiemNameMarkers / normalizePerDiemName /
 * buildPerDiemRoster from @workspace/perdiem-rules instead.
 *
 * Legitimate test fixtures / e2e assertions that must match the raw marker
 * can be allow-listed with a trailing `// perdiem-matcher-allow` comment
 * (optionally `// perdiem-matcher-allow: why`), on the same line or the
 * line directly above.
 *
 * Usage: node lint-perdiem-matcher.mjs <dir> [<dir> ...]
 * Exit code 0 = clean, 1 = violations found (or a usage error).
 */
import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "./lint-no-hardcoded-lao-lib.mjs";

const ALLOW_MARKER =
  /\/\/\s*perdiem-matcher-allow\b|\/\*\s*perdiem-matcher-allow\b[\s\S]*?\*\//;

const MARKER = /70\s*%/;
const MATCHER_OPS =
  /\.\s*(replace|replaceAll|match|matchAll|test|exec|split|endsWith|startsWith|includes|indexOf|lastIndexOf|search)\s*\(|new\s+RegExp\s*\(|RegExp\s*\(/;
// Rough regex-literal detector: a `/.../` span (no spaces right after the
// opening slash, so division doesn't false-flag) containing the 70% marker.
const REGEX_LITERAL_WITH_MARKER = /\/[^/\n ][^\n]*?70\s*%[^\n]*?\/[a-z]*/;

/** Directory subtree that legitimately owns the matcher. */
const CANONICAL_HOME = ["lib", "perdiem-rules"].join(sep);
/** This linter and its own tests mention the pattern by necessity. */
const SELF = /lint-perdiem-matcher/;

/** @param {string} dir @returns {Promise<string[]>} */
async function findSources(dir) {
  /** @type {string[]} */
  const out = [];
  /** @type {import("node:fs").Dirent[]} */
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out; // tolerate missing optional dirs (e.g. an artifact without e2e/)
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === "node_modules" ||
        entry.name === "dist" ||
        entry.name.startsWith(".")
      )
        continue;
      out.push(...(await findSources(full)));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * @param {string} src
 * @returns {{ line: number, text: string }[]}
 */
export function findMatcherViolations(src) {
  const rawLines = src.split("\n");
  const lines = stripComments(src, ALLOW_MARKER);
  /** @type {{ line: number, text: string }[]} */
  const violations = [];
  for (let i = 0; i < lines.length; i++) {
    const { code } = lines[i];
    if (!MARKER.test(code)) continue;
    if (!MATCHER_OPS.test(code) && !REGEX_LITERAL_WITH_MARKER.test(code))
      continue;
    const allowed =
      lines[i].hadMarker || (i > 0 && lines[i - 1].hadMarker);
    if (allowed) continue;
    violations.push({ line: i + 1, text: (rawLines[i] ?? "").trim() });
  }
  return violations;
}

async function main() {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error("Usage: node lint-perdiem-matcher.mjs <dir> [<dir> ...]");
    process.exit(1);
  }

  /** @type {{ file: string, line: number, text: string }[]} */
  const violations = [];

  for (const dir of dirs) {
    const files = (await findSources(dir)).sort();
    for (const file of files) {
      const rel = relative(process.cwd(), file);
      if (rel.includes(CANONICAL_HOME) || SELF.test(rel)) continue;
      const src = await readFile(file, "utf8");
      for (const v of findMatcherViolations(src)) {
        violations.push({ file: rel, ...v });
      }
    }
  }

  if (violations.length > 0) {
    console.error(
      "Per-diem name-matcher copy detected — the \" · 70%\" marker rule must live ONLY in lib/perdiem-rules.",
    );
    console.error(
      "Import stripPerDiemNameMarkers / normalizePerDiemName / buildPerDiemRoster from @workspace/perdiem-rules instead.",
    );
    console.error(
      "Legit test fixtures may be marked with `// perdiem-matcher-allow`.\n",
    );
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  ${v.text}`);
    }
    console.error(`\n${violations.length} violation(s) found.`);
    process.exit(1);
  }

  console.log("No per-diem name-matcher copies found outside lib/perdiem-rules.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
