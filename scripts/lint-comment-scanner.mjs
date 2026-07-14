// @ts-check
/**
 * Shared comment-aware source scanner for the e2e guard engines.
 *
 * Both `lint-no-hardcoded-lao-lib.mjs` (per-line, marker-aware comment
 * stripping) and `lint-testid-drift-lib.mjs` (offset-preserving comment
 * blanking) need the same tokenizer state machine
 * (code / line-comment / block-comment / sq / dq / tpl). Implementing it
 * twice let a fix to string-escape or template handling in one silently miss
 * the other, so the state machine lives here once and each lib supplies a
 * thin adapter via the handler callbacks.
 *
 * Tokenizer rules (shared semantics both guards rely on):
 *   - `//` and `/* ... *\/` open comments only from code state — comment
 *     markers inside string/template literals are treated as string content.
 *   - String contents are emitted verbatim as code so literals can be
 *     inspected by the callers.
 *   - Inside strings, a backslash consumes the next character verbatim
 *     (including a newline), so escapes never terminate the literal early.
 *   - A newline ends a line comment; block comments and template literals
 *     may span lines.
 */

/**
 * @typedef {Object} ScanHandlers
 * @property {(ch: string) => void} code
 *   A code or string-literal character (never a raw newline, except when it
 *   is the second half of an in-string escape pair).
 * @property {(open: "//" | "/*") => void} commentOpen
 *   A comment opener was consumed (2 characters).
 * @property {(ch: string) => void} commentChar
 *   A character inside a comment (never a newline).
 * @property {() => void} commentClose
 *   A block-comment terminator `*​/` was consumed (2 characters).
 * @property {(endedLineComment: boolean) => void} newline
 *   A newline was consumed. `endedLineComment` is true when it terminated a
 *   line comment.
 * @property {(inLineComment: boolean) => void} eof
 *   End of input. `inLineComment` is true when the source ended inside an
 *   unterminated line comment.
 */

/**
 * Walk `src` once, emitting handler events for every consumed character.
 * The concatenation of all consumed characters covers `src` exactly, so
 * offset-preserving adapters can reconstruct positions faithfully.
 *
 * @param {string} src
 * @param {ScanHandlers} h
 */
export function scanComments(src, h) {
  let state = "code"; // code | line-comment | block-comment | sq | dq | tpl
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === "\n") {
      const endedLineComment = state === "line-comment";
      if (endedLineComment) state = "code";
      h.newline(endedLineComment);
      i++;
      continue;
    }

    switch (state) {
      case "code":
        if (ch === "/" && next === "/") {
          state = "line-comment";
          h.commentOpen("//");
          i += 2;
        } else if (ch === "/" && next === "*") {
          state = "block-comment";
          h.commentOpen("/*");
          i += 2;
        } else {
          if (ch === "'") state = "sq";
          else if (ch === '"') state = "dq";
          else if (ch === "`") state = "tpl";
          h.code(ch);
          i++;
        }
        break;

      case "line-comment":
        h.commentChar(ch);
        i++;
        break;

      case "block-comment":
        if (ch === "*" && next === "/") {
          state = "code";
          h.commentClose();
          i += 2;
        } else {
          h.commentChar(ch);
          i++;
        }
        break;

      case "sq":
      case "dq":
      case "tpl": {
        const quote = state === "sq" ? "'" : state === "dq" ? '"' : "`";
        if (ch === "\\" && next !== undefined) {
          // Keep the escaped pair verbatim (may include a newline).
          h.code(ch);
          h.code(next);
          i += 2;
        } else {
          if (ch === quote) state = "code";
          h.code(ch);
          i++;
        }
        break;
      }
    }
  }

  h.eof(state === "line-comment");
}
