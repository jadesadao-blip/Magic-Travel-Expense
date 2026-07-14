// @ts-check
/**
 * Server-health watchdog reporter.
 *
 * Problem: when the dev/api server dies mid-run, every subsequent spec fails
 * instantly with net::ERR_CONNECTION_REFUSED (0 ms failures). A single crash
 * then produces dozens of misleading per-spec failures that bury the real
 * regressions (a July 2026 full run showed 66 failures of which only 3 were
 * real).
 *
 * Fix: after every connection-refused-looking test failure, actively probe
 * the web and API servers. If either is down, print an unambiguous
 * "SERVER DIED" verdict and interrupt the run via SIGINT — Playwright handles
 * SIGINT gracefully (stops scheduling tests, marks the run interrupted, and
 * tears down its webServer processes), so the run ends with ONE clear cause
 * instead of 60 cascading failures.
 *
 * Written as plain CJS (.cjs) for the same reason as global-setup.cjs: the
 * package is "type": "module" and Playwright's TS transform generates
 * conflicting shims for config-adjacent files.
 */

const http = require("http");

const API_PORT = process.env.E2E_API_PORT ?? "8080";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "25762";

const CONNECTION_ERROR_PATTERN =
  /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ECONNREFUSED|ERR_EMPTY_RESPONSE|net::ERR_SOCKET_NOT_CONNECTED/;

/** Probe a URL; resolves true when the server answered (any HTTP status). */
function probe(url, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

class ServerHealthReporter {
  constructor() {
    this.aborting = false;
    /** serialises probes so overlapping failures don't double-abort */
    this.probeChain = Promise.resolve();
  }

  onBegin(config, suite) {
    this.baseURL =
      process.env.E2E_BASE_URL ?? `http://localhost:${WEB_PORT}`;
    this.apiHealthURL = `http://localhost:${API_PORT}/api/healthz`;
  }

  onTestEnd(test, result) {
    if (this.aborting) return;
    if (result.status !== "failed" && result.status !== "timedOut") return;

    const errorText = [
      result.error?.message ?? "",
      ...result.errors.map((e) => e.message ?? ""),
    ].join("\n");

    if (!CONNECTION_ERROR_PATTERN.test(errorText)) return;

    this.probeChain = this.probeChain.then(async () => {
      if (this.aborting) return;
      const [webUp, apiUp] = await Promise.all([
        probe(`${this.baseURL}/`),
        probe(this.apiHealthURL),
      ]);
      if (webUp && apiUp) return; // transient blip — servers are fine

      this.aborting = true;
      const dead = [
        !webUp ? `web dev server (${this.baseURL})` : null,
        !apiUp ? `API server (${this.apiHealthURL})` : null,
      ]
        .filter(Boolean)
        .join(" and ");

      // eslint-disable-next-line no-console
      console.error(
        "\n" +
          "════════════════════════════════════════════════════════════════\n" +
          `  SERVER DIED MID-RUN: ${dead} is not responding.\n` +
          `  Failing spec: ${test.titlePath().join(" › ")}\n` +
          "  Aborting the run now — all failures from this point would be\n" +
          "  ERR_CONNECTION_REFUSED cascade noise, not real regressions.\n" +
          "  Check the webServer logs above (or the api-server/web workflow\n" +
          "  logs) for the crash cause, restart the servers, and rerun.\n" +
          "════════════════════════════════════════════════════════════════\n",
      );

      // SIGINT lets Playwright wind down cleanly (interrupted verdict,
      // webServer teardown) instead of a hard process.exit.
      process.kill(process.pid, "SIGINT");
    });
  }

  async onEnd() {
    await this.probeChain;
    if (this.aborting) {
      return { status: "failed" };
    }
  }

  printsToStdio() {
    return false;
  }
}

module.exports = ServerHealthReporter;
