#!/usr/bin/env bash
#
# check-no-inline-lao.sh
# ──────────────────────
# Static guard that fails the build if any route file contains a bare Lao
# string literal inside a JSON error payload instead of a catalog constant
# from lib/messages.ts.
#
# WHY: API error messages are surfaced directly to users in the mobile app.
# Every user-facing string must live in the bilingual catalog (`lib/messages.ts`)
# so it always ships with an English translation. A developer who inlines a new
# Lao error (e.g. `res.json({ error: "ບໍ່ມີສິດ" })`) bypasses that guarantee.
# This grep catches the regression at PR / validation time.
#
# Allowed:  error: MSG_FOO.lo            (catalog constant)
# Allowed:  error: `${MSG_BAR.lo} ...`   (catalog prefix + interpolation)
# REJECTED: error: "ລາຍການ..."           (bare Lao double-quoted literal)
# REJECTED: error: 'ລາຍການ...'           (bare Lao single-quoted literal)
# REJECTED: error: `ລາຍການ ${x}`         (template literal starting with Lao)
#
# Lao Unicode block: U+0E80–U+0EFF
#
# Exit codes:
#   0 — no violations
#   1 — one or more violations found (build should fail)

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROUTES_DIR="${SCRIPT_DIR}/../src/routes"

if [ ! -d "${ROUTES_DIR}" ]; then
  echo "error: routes directory not found at ${ROUTES_DIR}" >&2
  exit 1
fi

# Strip line comments (lines beginning with // or *) before scanning so that
# documentation examples of the rejected patterns do not trip the guard.
# Matches `error: "...Lao..."` (double-quoted) or `error: \`Lao` (backtick start).
DOUBLE_QUOTE_PATTERN='error:[[:space:]]*"[^"]*[\x{0E80}-\x{0EFF}][^"]*"'
SINGLE_QUOTE_PATTERN="error:[[:space:]]*'[^']*[\\x{0E80}-\\x{0EFF}][^']*'"
BACKTICK_PATTERN='error:[[:space:]]*`[\x{0E80}-\x{0EFF}]'

violations=""
for file in "${ROUTES_DIR}"/*.ts; do
  [ -e "${file}" ] || continue
  match="$(
    grep -vP '^[[:space:]]*(//|\*)' "${file}" \
      | grep -nP "(${DOUBLE_QUOTE_PATTERN})|(${SINGLE_QUOTE_PATTERN})|(${BACKTICK_PATTERN})" \
      || true
  )"
  if [ -n "${match}" ]; then
    while IFS= read -r line; do
      violations="${violations}$(basename "${file}"):${line}"$'\n'
    done <<< "${match}"
  fi
done

if [ -n "${violations}" ]; then
  echo "✗ Inline Lao error string(s) found in route files." >&2
  echo "  Move the text into lib/messages.ts and reference MSG_*.lo instead." >&2
  echo "" >&2
  printf '%s' "${violations}" >&2
  exit 1
fi

echo "✓ No inline Lao error strings in route files — all use the messages catalog."
exit 0
