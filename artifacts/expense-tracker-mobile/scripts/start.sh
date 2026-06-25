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

exec pnpm exec expo start --non-interactive --port "${PORT:-8082}"
