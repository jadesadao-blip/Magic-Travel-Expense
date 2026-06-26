#!/bin/sh
set -e

echo "[start.sh] PORT env = '${PORT:-<unset>}'"
echo "[start.sh] REPLIT_EXPO_DEV_DOMAIN = '${REPLIT_EXPO_DEV_DOMAIN:-<unset>}'"

export EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=${CLERK_PUBLISHABLE_KEY:-}
export EXPO_PUBLIC_DOMAIN=${REPLIT_DEV_DOMAIN:-}
export EXPO_PUBLIC_REPL_ID=${REPL_ID:-}
export REACT_NATIVE_PACKAGER_HOSTNAME=${REPLIT_DEV_DOMAIN:-}
export EXPO_PACKAGER_PROXY_URL="https://${REPLIT_EXPO_DEV_DOMAIN:-${REPLIT_DEV_DOMAIN:-}}"
export EXPO_DEVTOOLS_LISTEN_ADDRESS=0.0.0.0
# Run Expo in offline mode so `expo start` skips the network fetch of bundled
# native-module versions (validateDependenciesVersions). In this sandbox that
# request intermittently returns an empty body, which crashes the CLI with
# "SyntaxError: Unexpected end of JSON input" and kills Metro on startup.
export EXPO_OFFLINE=${EXPO_OFFLINE:-1}

# Run Expo non-interactively. Newer Expo CLI dropped the `--non-interactive`
# flag (it now errors "use $CI=1 instead"); without it, a port conflict drops
# to an interactive "Use port N instead? (Y/n)" prompt that hangs forever in
# this sandbox and leaves Metro unstarted (blank app). CI=1 is Expo's supported
# way to skip all prompts.
export CI=1

# Kill any stale Expo/Metro process holding the target port before starting,
# so a previously crashed run cannot prevent Metro from binding.
# (lsof/fuser are not available in this NixOS sandbox; pkill on the CLI path
# is sufficient because the only process that ever holds this port is expo start.)
pkill -9 -f "expo.*start" 2>/dev/null || true
sleep 0.5

exec pnpm exec expo start --port "${PORT:-8082}"
