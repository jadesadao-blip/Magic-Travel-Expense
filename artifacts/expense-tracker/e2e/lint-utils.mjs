// @ts-check
/**
 * Shared helpers for the e2e lint scripts (`lint-no-hardcoded-lao.mjs`,
 * `lint-summary-gettext-scope.mjs`).
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";

/**
 * Walk the source once and return, per line, the source text with comments
 * removed (string contents are preserved so literals can be inspected) plus
 * whether that line carried a comment matching `markerRe`.
 *
 * @param {string} src
 * @param {RegExp} [markerRe] pattern matched against each comment's text
 * @returns {{ code: string, hadMarker: boolean }[]}
 */
export function stripComments(src, markerRe) {
  /** @type {{ code: string, hadMarker: boolean }[]} */
  const lines = [];
  let code = "";
  let hadMarker = false;
  let i = 0;
  let state = "code"; // code | line-comment | block-comment | sq | dq | tpl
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

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "\n") {
      if (state === "line-comment") {
        checkMarker();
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
          checkMarker();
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

  if (state === "line-comment") checkMarker();
  pushLine();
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
