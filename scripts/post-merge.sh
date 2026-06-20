#!/bin/bash
set -e

if git --no-optional-locks diff --name-only HEAD~1 HEAD 2>/dev/null | grep -q "pnpm-lock.yaml"; then
  pnpm install --frozen-lockfile --prefer-offline
fi

pnpm --filter db push-force
