#!/bin/bash
set -e

if git --no-optional-locks diff --name-only HEAD~1 HEAD 2>/dev/null | grep -q "pnpm-lock.yaml"; then
  pnpm install --frozen-lockfile --prefer-offline
fi

# Build composite lib packages that are consumed via TS project references.
# Their dist/ (gitignored) holds the .d.ts that referencing projects resolve
# against during `tsc --noEmit`; without it, typecheck fails with TS2307.
pnpm --filter @workspace/perdiem-rules run build

pnpm --filter db push-force
