#!/bin/bash
set -e

if git --no-optional-locks diff --name-only HEAD~1 HEAD 2>/dev/null | grep -q "pnpm-lock.yaml"; then
  pnpm install --frozen-lockfile --prefer-offline
fi

# Sync the dev DB schema to the current drizzle schema.
# drizzle-kit push --force skips drops/truncations but still opens an
# interactive prompt when adding UNIQUE constraints to populated tables.
# In a non-TTY environment (post-merge CI) that prompt errors out immediately.
# Treat that specific error as a warning: the constraint was most likely
# already applied to the task agent's DB before merge, and may have been
# applied to the dev DB manually.  Any other push failure is a real error.
push_output=$(pnpm --filter db push-force 2>&1)
push_exit=$?

if [ $push_exit -ne 0 ]; then
  echo "$push_output"
  if echo "$push_output" | grep -q "Interactive prompts require a TTY"; then
    echo ""
    echo "⚠️  post-merge: drizzle-kit push hit a TTY gate (unique constraint or"
    echo "   similar). The schema change is likely already applied to the dev DB."
    echo "   If the app is misbehaving, run: pnpm --filter db push-force manually."
  else
    exit $push_exit
  fi
fi
