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

TARGET_PORT="${PORT:-8082}"

# ---------------------------------------------------------------------------
# kill_port: find the exact PID holding TARGET_PORT via /proc/net/tcp and
# send SIGKILL to it.  This is narrower than `pkill -f "expo.*start"` which
# could match unrelated processes that happen to have "expo" and "start" in
# their argv (e.g. npx commands running alongside).
# /proc/net/tcp uses upper-case hex for ports; tcp6 covers IPv6 listeners.
# ---------------------------------------------------------------------------
kill_port() {
  local port_num="$1"
  local hex_port
  hex_port=$(printf '%04X' "$port_num")

  # /proc/net/tcp columns (1-indexed, awk):
  #   $2 = local_address  (ADDR:PORT in hex, e.g. 00000000:1F92)
  #   $3 = rem_address
  #   $4 = state          (0A = LISTEN)
  #   $10 = inode
  # We match $2 ending with ":PPPP" (just the hex port, no leading colon in p).
  # tcp6 uses the same column layout with wider IPv6 address fields.
  local inode
  inode=$(awk -v p="${hex_port}" '
    NR > 1 && $2 ~ (":" p "$") { print $10 }
  ' /proc/net/tcp /proc/net/tcp6 2>/dev/null | head -1)

  if [ -z "$inode" ]; then
    # Double-check: if the port still appears occupied, warn so the operator
    # knows cleanup silently failed (the port column check above may miss it
    # on unusual kernel builds).
    if grep -qsi ":${hex_port} " /proc/net/tcp /proc/net/tcp6 2>/dev/null; then
      echo "[start.sh] WARNING: port $port_num appears occupied but inode not found — proceeding anyway."
    fi
    return 0
  fi

  # Walk every open file descriptor across all processes to find which PID
  # owns a socket with this inode.
  local fd_path pid target="socket:[${inode}]"
  for fd_path in /proc/[0-9]*/fd/*; do
    if [ "$(readlink "$fd_path" 2>/dev/null)" = "$target" ]; then
      pid=$(printf '%s' "$fd_path" | cut -d/ -f3)
      echo "[start.sh] Killing PID $pid which holds port $port_num (inode $inode)"
      kill -9 "$pid" 2>/dev/null || true
      sleep 0.3
      return 0
    fi
  done
}

# ---------------------------------------------------------------------------
# kill_stale_expo: find and kill any process whose argv contains "expo" and
# which holds a listening socket on a known Metro port range (8081-8099).
# This handles the case where the platform reassigns PORT on restart, leaving
# the old Metro instance alive on a different port than TARGET_PORT.
# Falls back to pkill by process name if /proc/net/tcp is unavailable.
# ---------------------------------------------------------------------------
kill_stale_expo() {
  if ! [ -r /proc/net/tcp ] && ! [ -r /proc/net/tcp6 ]; then
    echo "[start.sh] /proc/net/tcp unavailable — falling back to pkill for stale expo processes."
    pkill -9 -f "expo" 2>/dev/null || true
    sleep 0.3
    return 0
  fi

  # Collect all inodes listening on any port in the Metro range 8081-8099.
  local metro_inodes=""
  local port hex_port inode
  for port in $(seq 8081 8099); do
    hex_port=$(printf '%04X' "$port")
    inode=$(awk -v p="${hex_port}" '
      NR > 1 && $2 ~ (":" p "$") { print $10 }
    ' /proc/net/tcp /proc/net/tcp6 2>/dev/null | head -1)
    if [ -n "$inode" ]; then
      metro_inodes="$metro_inodes $inode"
    fi
  done

  if [ -z "$metro_inodes" ]; then
    return 0
  fi

  # Walk all open fds to find which PIDs own sockets with these inodes, then
  # kill any that have "expo" in their argv (cmdline).
  local fd_path pid link cmdline matched
  for fd_path in /proc/[0-9]*/fd/*; do
    link=$(readlink "$fd_path" 2>/dev/null) || continue
    matched=""
    for inode in $metro_inodes; do
      if [ "$link" = "socket:[${inode}]" ]; then
        matched="$inode"
        break
      fi
    done
    [ -z "$matched" ] && continue

    pid=$(printf '%s' "$fd_path" | cut -d/ -f3)
    # tr converts NUL-separated argv into spaces for pattern matching.
    cmdline=$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null) || continue
    case "$cmdline" in
      *expo*)
        echo "[start.sh] Killing stale expo PID $pid (socket inode $matched)"
        kill -9 "$pid" 2>/dev/null || true
        ;;
    esac
  done
  sleep 0.3
}

# First sweep: kill any expo process holding any Metro port (8081-8099),
# regardless of which PORT value the platform assigned this run.
kill_stale_expo

# Targeted fallback: ensure TARGET_PORT is clear even if the holder wasn't
# an expo process or if /proc traversal missed it (e.g. very short-lived fd).
kill_port "$TARGET_PORT"

# ---------------------------------------------------------------------------
# launch_metro: start Expo Metro in the background and watch for early exit.
# If Metro exits within the first STABLE_SECS seconds we consider it a crash
# and return a non-zero status so the caller can retry.  If it survives that
# window we hand over and wait for natural termination.
# ---------------------------------------------------------------------------
STABLE_SECS=10
MAX_RETRIES=3

launch_metro() {
  pnpm exec expo start --port "$TARGET_PORT" &
  local expo_pid=$!
  echo "[start.sh] Metro started (PID $expo_pid), waiting ${STABLE_SECS}s stability window..."

  local elapsed=0
  while [ "$elapsed" -lt "$STABLE_SECS" ]; do
    sleep 1
    elapsed=$((elapsed + 1))
    if ! kill -0 "$expo_pid" 2>/dev/null; then
      echo "[start.sh] Metro (PID $expo_pid) exited after ${elapsed}s — considered a crash."
      return 1
    fi
  done

  echo "[start.sh] Metro is stable after ${STABLE_SECS}s, handing over (PID $expo_pid)."
  # Forward SIGTERM/SIGINT to Metro so the workflow manager can stop it cleanly.
  trap "kill -TERM $expo_pid 2>/dev/null; wait $expo_pid" TERM INT
  wait "$expo_pid"
  return $?
}

attempt=0
while [ "$attempt" -lt "$MAX_RETRIES" ]; do
  attempt=$((attempt + 1))
  echo "[start.sh] Metro startup attempt $attempt / $MAX_RETRIES..."

  if launch_metro; then
    echo "[start.sh] Metro exited cleanly."
    exit 0
  fi

  echo "[start.sh] Attempt $attempt failed. Cleaning up port $TARGET_PORT before retry..."
  kill_port "$TARGET_PORT"
  sleep 1
done

echo "[start.sh] Metro failed to reach stable state after $MAX_RETRIES attempts."
exit 1
