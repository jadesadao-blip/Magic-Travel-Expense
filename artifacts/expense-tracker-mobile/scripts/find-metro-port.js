// @ts-check
/**
 * Probes localhost ports 8081-8099 for a running Expo/Metro dev server and
 * prints the first port found (lowest wins) to stdout. Prints nothing when no
 * Metro is reachable.
 *
 * A port only counts as "Metro" when GET /status returns 2xx with a body
 * containing "packager-status:running" — the same readiness signal used by
 * scripts/dev-server.js. This avoids false positives from unrelated services
 * that happen to listen in the Metro port range.
 *
 * Used by playwright.config.ts (via execSync) so the e2e suite targets the
 * port the Expo workflow actually started Metro on (the platform-assigned
 * PORT, e.g. 8099) instead of a hardcoded default that silently causes every
 * Metro-gated spec to skip.
 */
const PORT_RANGE_START = 8081;
const PORT_RANGE_END = 8099;
const PROBE_TIMEOUT_MS = 1500;

/** @param {number} port */
async function probeMetro(port) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`http://localhost:${port}/status`, {
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const body = await res.text();
    return body.includes("packager-status:running");
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const ports = [];
  for (let p = PORT_RANGE_START; p <= PORT_RANGE_END; p++) ports.push(p);
  const results = await Promise.all(
    ports.map(async (p) => ((await probeMetro(p)) ? p : null)),
  );
  const found = results.find((p) => p !== null);
  if (found != null) {
    process.stdout.write(String(found));
  }
}

main().catch(() => {
  // Best-effort discovery: any unexpected failure means "not found".
});
