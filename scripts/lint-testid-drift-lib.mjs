// @ts-check
/**
 * Shared engine for the testId-drift e2e guards.
 *
 * When a button is removed or renamed, specs that still reference the old
 * testId keep "passing" until someone happens to run them — and then fail
 * with an opaque timeout. This linter cross-references every testId literal
 * used by the specs against the testId definitions declared in app source,
 * with no dev server or browser needed.
 *
 * Both artifacts consume this module via a thin config wrapper
 * (artifacts/expense-tracker/e2e/lint-testid-drift.mjs and
 * artifacts/expense-tracker-mobile/e2e/lint-testid-drift.mjs) so parser
 * improvements land in both apps at once. Only source roots, allow-lists,
 * definition prop names, and message wording live in the wrappers.
 *
 * What counts as a USE (in e2e/*.spec.ts):
 *   - getByTestId("literal") / getByTestId('literal')
 *   - getByTestId(`prefix-${expr}`)          → checked by its literal prefix
 *   - '[data-testid="literal"]'              → exact
 *   - '[data-testid^="prefix-"]'             → checked as a prefix
 *   getByTestId(identifier) is skipped — the value isn't statically known.
 *
 * What counts as a DEFINITION (in the configured source dirs, .ts/.tsx):
 *   - <prop>="literal" for each configured definition prop
 *     (e.g. data-testid, testID, or the web app's custom testId prop)
 *   - <prop>={`prefix-${expr}`}              → recorded by its literal prefix
 *   - string literals & template prefixes inside any <prop>={ ... }
 *     expression (covers ternaries like testID={cond ? "a" : `b-${id}`})
 *   Templates with no leading literal (e.g. testID={`${prefix}-kip`}) can't
 *   be indexed; uses that resolve to them must be allow-listed.
 *
 * A used id matches when it equals a defined literal, starts with a defined
 * template prefix, or (for prefix uses) shares a prefix relationship with one.
 *
 * Allow-listing: add an entry to the wrapper's ALLOWLIST with a comment
 * explaining why the id can't be statically verified (dynamic composition,
 * third-party DOM, ...). Entries ending in "-" are treated as prefixes.
 *
 * Exit code 0 = clean, 1 = unknown testIds found (or a usage error).
 */
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

/**
 * @typedef {Object} GuardConfig
 * @property {string} e2eDir            directory containing the *.spec.ts files
 * @property {string} appRoot           artifact root, used for relative paths in output
 * @property {string[]} sourceDirs      dirs indexed for testId DEFINITIONS
 * @property {string[]} allowlist       known-dynamic ids; entries ending in "-" match as prefixes
 * @property {string[]} definitionProps prop names that define a testId (e.g. ["testID", "data-testid"])
 * @property {string} sourceLabel       human description of the indexed source roots for error messages
 */

/**
 * Only production-rendered UI source is authoritative for DEFINITIONS.
 * Unit tests also contain testID=/data-testid= strings (mocks, assertions);
 * indexing them would let a stale e2e selector pass because a test file
 * still mentions it.
 * @param {string} path
 */
function isProductionSource(path) {
  if (/(^|\/)(__tests__|__mocks__)(\/|$)/.test(path)) return false;
  if (/\.(test|spec)\.[jt]sx?$/.test(path)) return false;
  return true;
}

/** @param {string} dir @param {(name: string) => boolean} keep @returns {Promise<string[]>} */
async function walk(dir, keep) {
  /** @type {string[]} */
  const out = [];
  /** @type {import("node:fs").Dirent[]} */
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walk(full, keep)));
    } else if (entry.isFile() && keep(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Split a template-literal body into its leading literal prefix.
 * Returns null when the template starts with an interpolation.
 * @param {string} body
 * @returns {string | null}
 */
export function templatePrefix(body) {
  const idx = body.indexOf("${");
  if (idx === -1) return body; // no interpolation — actually a full literal
  if (idx === 0) return null;
  return body.slice(0, idx);
}

/** @param {string} prop */
function escapeRegExp(prop) {
  return prop.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
}

/**
 * Collect defined testIds from app source.
 * @param {string[]} files
 * @param {string[]} definitionProps
 * @returns {Promise<{ literals: Set<string>, prefixes: Set<string> }>}
 */
export async function collectDefinitions(files, definitionProps) {
  const literals = new Set();
  const prefixes = new Set();
  const propAlternation = definitionProps.map(escapeRegExp).join("|");
  // <prop>="..."
  const quotedRe = new RegExp(`(?:${propAlternation})\\s*=\\s*"([^"]+)"`, "g");
  // <prop>={ ...expression... }
  const braceRe = new RegExp(`(?:${propAlternation})\\s*=\\s*\\{`, "g");

  /** @param {string} raw template body or quoted literal */
  const addTemplate = (raw) => {
    const prefix = templatePrefix(raw);
    if (prefix === null) return; // no leading literal — not indexable
    if (prefix === raw) literals.add(raw);
    else prefixes.add(prefix);
  };

  for (const file of files) {
    const src = await readFile(file, "utf8");

    for (const m of src.matchAll(quotedRe)) {
      literals.add(m[1]);
    }
    // Pull out every string literal and template prefix inside the braces
    // (handles {"a"}, {'a'}, multi-line ternaries, templates). Uses a
    // balanced-brace scan so `${...}` inside templates and expressions
    // spanning lines are captured too.
    for (const m of src.matchAll(braceRe)) {
      const start = m.index + m[0].length;
      let depth = 1;
      let i = start;
      while (i < src.length && depth > 0) {
        const ch = src[i];
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        i++;
      }
      const expr = src.slice(start, i - 1);
      for (const s of expr.matchAll(/"([^"\n]+)"|'([^'\n]+)'/g)) {
        literals.add(s[1] ?? s[2]);
      }
      for (const t of expr.matchAll(/`([^`]+)`/g)) {
        addTemplate(t[1]);
      }
    }
  }
  return { literals, prefixes };
}

/**
 * Collect testId uses from the specs.
 * @param {string[]} files
 * @returns {Promise<{ file: string, line: number, id: string, isPrefix: boolean }[]>}
 */
async function collectUses(files) {
  /** @type {{ file: string, line: number, id: string, isPrefix: boolean }[]} */
  const uses = [];
  for (const file of files) {
    const src = await readFile(file, "utf8");
    for (const use of parseUses(src)) {
      uses.push({ file, ...use });
    }
  }
  return uses;
}

/**
 * Blank out comment contents while PRESERVING offsets and newlines, so
 * docblocks that mention testids for readability are ignored but the line
 * numbers of real matches stay correct. String contents are kept verbatim.
 * @param {string} src
 * @returns {string}
 */
function blankComments(src) {
  let out = "";
  let state = "code"; // code | line-comment | block-comment | sq | dq | tpl
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === "\n") {
      if (state === "line-comment") state = "code";
      out += "\n";
      i++;
      continue;
    }
    switch (state) {
      case "code":
        if (ch === "/" && next === "/") {
          state = "line-comment";
          out += "  ";
          i += 2;
        } else if (ch === "/" && next === "*") {
          state = "block-comment";
          out += "  ";
          i += 2;
        } else {
          if (ch === "'") state = "sq";
          else if (ch === '"') state = "dq";
          else if (ch === "`") state = "tpl";
          out += ch;
          i++;
        }
        break;
      case "line-comment":
        out += " ";
        i++;
        break;
      case "block-comment":
        if (ch === "*" && next === "/") {
          state = "code";
          out += "  ";
          i += 2;
        } else {
          out += " ";
          i++;
        }
        break;
      case "sq":
      case "dq":
      case "tpl": {
        const quote = state === "sq" ? "'" : state === "dq" ? '"' : "`";
        if (ch === "\\" && next !== undefined) {
          out += ch + next;
          i += 2;
        } else {
          if (ch === quote) state = "code";
          out += ch;
          i++;
        }
        break;
      }
    }
  }
  return out;
}

/**
 * Extract testId uses from one spec file's source. Whole-file scan (regexes
 * tolerate newlines between the call and its argument) with line numbers
 * computed from match offsets, so multiline `getByTestId(\n  "x")` calls and
 * prettier-wrapped selectors are covered too.
 * @param {string} rawSrc
 * @returns {{ line: number, id: string, isPrefix: boolean }[]}
 */
export function parseUses(rawSrc) {
  const src = blankComments(rawSrc);
  /** @type {{ line: number, id: string, isPrefix: boolean }[]} */
  const uses = [];
  /** @param {number} offset */
  const lineAt = (offset) => {
    let line = 1;
    for (let i = 0; i < offset; i++) if (src[i] === "\n") line++;
    return line;
  };

  for (const m of src.matchAll(
    /getByTestId\(\s*(?:"([^"\n]+)"|'([^'\n]+)'|`([^`]+)`)/g,
  )) {
    const line = lineAt(m.index);
    if (m[3] !== undefined) {
      const prefix = templatePrefix(m[3]);
      if (prefix === null) continue; // fully dynamic — nothing to check
      uses.push({ line, id: prefix, isPrefix: prefix !== m[3] });
    } else {
      uses.push({ line, id: m[1] ?? m[2], isPrefix: false });
    }
  }

  for (const m of src.matchAll(/\[data-testid(\^?)=\\?"([^"\\\]]+)\\?"\]/g)) {
    if (m[2].includes("${")) continue; // interpolated selector — dynamic
    uses.push({ line: lineAt(m.index), id: m[2], isPrefix: m[1] === "^" });
  }
  return uses;
}

/**
 * Built-in parser self-test, run on every invocation (fast). If a future
 * edit re-introduces the "multiline getByTestId is skipped" class of bug the
 * guard fails loudly instead of silently passing stale specs.
 */
export function selfTest() {
  const fixture = [
    'await page.getByTestId("single-line-id").click();',
    "await page",
    "  .getByTestId(",
    '    "multi-line-id",',
    "  )",
    "  .click();",
    "await page.getByTestId(`tpl-prefix-${id}`).click();",
    "await page.getByTestId(`tpl-literal-only`).click();",
    "await page.getByTestId(`${fullyDynamic}`).click();",
    "await page.getByTestId(someVariable).click();",
    'page.locator(\'[data-testid="attr-exact"]\');',
    'page.locator(\'[data-testid^="attr-prefix-"]\');',
    '// page.getByTestId("commented-out-id")',
    "/* [data-testid=\"block-commented-id\"] */",
  ].join("\n");

  const got = parseUses(fixture)
    .map((u) => `${u.id}${u.isPrefix ? "*" : ""}@${u.line}`)
    .sort();
  const want = [
    "single-line-id@1",
    "multi-line-id@3",
    "tpl-prefix-*@7",
    "tpl-literal-only@8",
    "attr-exact@11",
    "attr-prefix-*@12",
  ].sort();

  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error(
      "e2e testid guard: parser self-test FAILED — extraction logic regressed.",
    );
    console.error("  expected:", want);
    console.error("  got:     ", got);
    return false;
  }
  return true;
}

/**
 * @param {{ id: string, isPrefix: boolean }} use
 * @param {{ literals: Set<string>, prefixes: Set<string> }} defs
 * @param {string[]} allowlist
 */
export function isKnown(use, defs, allowlist) {
  const { id, isPrefix } = use;

  for (const entry of allowlist) {
    if (entry.endsWith("-") ? id.startsWith(entry) || entry.startsWith(id) : id === entry) {
      return true;
    }
  }

  if (!isPrefix) {
    if (defs.literals.has(id)) return true;
    for (const p of defs.prefixes) {
      if (id.startsWith(p)) return true;
    }
    return false;
  }

  // Prefix use (`expense-row-${x}` or [data-testid^="..."]): match if any
  // defined literal starts with it, or any defined template prefix shares a
  // prefix relationship with it.
  for (const lit of defs.literals) {
    if (lit.startsWith(id)) return true;
  }
  for (const p of defs.prefixes) {
    if (p.startsWith(id) || id.startsWith(p)) return true;
  }
  return false;
}

/**
 * Run the guard for one artifact. Sets process.exitCode (0 clean, 1 failure).
 * @param {GuardConfig} config
 */
export async function runGuard(config) {
  const { e2eDir, appRoot, sourceDirs, allowlist, definitionProps, sourceLabel } = config;

  if (!selfTest()) {
    process.exitCode = 1;
    return;
  }

  const specFiles = (
    await walk(e2eDir, (name) => name.endsWith(".spec.ts"))
  ).sort();
  const sourceFiles = (
    await Promise.all(
      sourceDirs.map((d) =>
        walk(d, (name) => name.endsWith(".ts") || name.endsWith(".tsx")),
      ),
    )
  )
    .flat()
    .filter(isProductionSource);

  if (specFiles.length === 0 || sourceFiles.length === 0) {
    console.error(
      `e2e testid guard: nothing to check (specs: ${specFiles.length}, sources: ${sourceFiles.length}) — refusing to pass vacuously.`,
    );
    process.exitCode = 1;
    return;
  }

  const defs = await collectDefinitions(sourceFiles, definitionProps);
  const uses = await collectUses(specFiles);

  const violations = uses.filter((use) => !isKnown(use, defs, allowlist));

  if (violations.length === 0) {
    console.log(
      `e2e testid guard: OK — ${uses.length} testId reference(s) across ${specFiles.length} spec file(s) all resolve to app source (${defs.literals.size} literal / ${defs.prefixes.size} template testIds indexed).`,
    );
    return;
  }

  console.error(
    `e2e testid guard: found ${violations.length} testId reference(s) with no matching definition in ${sourceLabel}.\n`,
  );
  for (const v of violations) {
    const rel = relative(appRoot, v.file);
    console.error(
      `  ${rel}:${v.line}  ${v.isPrefix ? `\`${v.id}\${...}\`` : `"${v.id}"`}`,
    );
  }
  console.error(
    "\nThe app likely removed or renamed this element (the spec would time out at runtime).\n" +
      "Update the spec to the current testId, or — if the id is genuinely dynamic and\n" +
      "cannot be statically indexed — add it to ALLOWLIST in e2e/lint-testid-drift.mjs\n" +
      "with a comment explaining why.",
  );
  process.exitCode = 1;
}
