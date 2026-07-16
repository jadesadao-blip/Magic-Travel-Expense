// @ts-check
/**
 * Preflight for the Playwright webServer wrappers: kill stale listeners on a
 * port before booting our own server.
 *
 * Why this is safe: Playwright only runs a webServer command when the health
 * URL is NOT responding. So when this script executes, any process still
 * holding the port is a stale/broken leftover (typically from a previously
 * interrupted e2e run whose restart-loop wrapper and node server were never
 * cleaned up). Healthy already-running workflows are reused by Playwright and
 * never reach this code path.
 *
 * For each listener PID we also inspect its parent: if the parent is one of
 * our own "for attempt in 1 2 3" restart-loop bash wrappers, the parent is
 * killed first so it cannot respawn the server the moment we kill the child.
 *
 * Usage: node ensure-port-free.cjs <port> [label]
 */
const { execSync } = require("child_process");
const fs = require("fs");

const port = process.argv[2];
const label = process.argv[3] || `port ${port}`;

if (!port || !/^\d+$/.test(port)) {
  console.error("[ensure-port-free] Usage: node ensure-port-free.cjs <port>");
  process.exit(2);
}

// Marker present in the playwright.config.ts restart-loop wrapper commands.
const RESTART_LOOP_MARKER = "for attempt in 1 2 3";

function listenerPids() {
  try {
    const out = execSync(`lsof -t -iTCP:${port} -sTCP:LISTEN 2>/dev/null`, {
      encoding: "utf8",
    });
    return out
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number)
      .filter((pid) => pid > 0 && pid !== process.pid);
  } catch {
    return []; // lsof exits non-zero when nothing listens — port is free
  }
}

function cmdlineOf(pid) {
  try {
    return fs
      .readFileSync(`/proc/${pid}/cmdline`, "utf8")
      .replace(/\0/g, " ")
      .trim();
  } catch {
    return "";
  }
}

function parentOf(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    // /proc/<pid>/stat: pid (comm) state ppid ...  comm may contain spaces,
    // so parse after the last ")".
    const after = stat.slice(stat.lastIndexOf(")") + 2);
    return Number(after.split(" ")[1]);
  } catch {
    return 0;
  }
}

function kill(pid, sig) {
  try {
    process.kill(pid, sig);
    return true;
  } catch {
    return false;
  }
}

function sleepMs(ms) {
  execSync(`sleep ${ms / 1000}`);
}

function ownAncestors() {
  const set = new Set();
  let pid = process.pid;
  let hops = 0;
  while (pid > 1 && hops < 15) {
    set.add(pid);
    pid = parentOf(pid);
    hops += 1;
  }
  return set;
}

function killStaleListeners() {
  // Never kill our own ancestry: the preflight itself runs inside the current
  // run's restart-loop wrapper (whose cmdline contains the marker), so a
  // naive marker match on ancestors could kill the run we are booting.
  const selfChain = ownAncestors();
  const pids = listenerPids();
  if (pids.length === 0) {
    console.log(`[ensure-port-free] ${label}: port ${port} already free.`);
    return;
  }

  for (const pid of pids) {
    const cmd = cmdlineOf(pid) || "<unknown>";
    console.warn(
      `[ensure-port-free] ${label}: stale listener on port ${port} — ` +
        `pid ${pid} (${cmd.slice(0, 160)}). Killing it.`,
    );

    // Walk up: if a parent (or grandparent) is a leftover restart-loop
    // wrapper, kill it first so it cannot respawn the server.
    let ancestor = parentOf(pid);
    let hops = 0;
    while (ancestor > 1 && hops < 3) {
      const acmd = cmdlineOf(ancestor);
      if (acmd.includes(RESTART_LOOP_MARKER) && !selfChain.has(ancestor)) {
        console.warn(
          `[ensure-port-free] ${label}: killing leftover restart-loop ` +
            `wrapper pid ${ancestor} first.`,
        );
        kill(ancestor, "SIGKILL");
        break;
      }
      ancestor = parentOf(ancestor);
      hops += 1;
    }

    kill(pid, "SIGTERM");
  }

  // Give SIGTERM up to 5 s to release the port, then escalate to SIGKILL.
  for (let i = 0; i < 10; i += 1) {
    if (listenerPids().length === 0) {
      console.log(`[ensure-port-free] ${label}: port ${port} released.`);
      return;
    }
    sleepMs(500);
  }

  for (const pid of listenerPids()) {
    console.warn(
      `[ensure-port-free] ${label}: pid ${pid} ignored SIGTERM — SIGKILL.`,
    );
    kill(pid, "SIGKILL");
  }
  sleepMs(500);

  if (listenerPids().length > 0) {
    console.error(
      `[ensure-port-free] ${label}: FAILED to free port ${port} — a stale ` +
        `listener survived SIGKILL. Refusing to start a server on top of it.`,
    );
    process.exit(1);
  }
  console.log(`[ensure-port-free] ${label}: port ${port} released (forced).`);
}

killStaleListeners();
