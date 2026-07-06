import { spawn, ChildProcess } from "child_process";
import { EventEmitter } from "events";

export type TestState = "idle" | "running" | "passing" | "failing" | "error";

export interface RunSnapshot {
  state: TestState;
  passed: number;
  failed: number;
  runOutput: string;
}

/**
 * Singleton that runs `vitest --watch` as a long-lived child process and
 * emits `update` events each time a test run begins or finishes.
 *
 * SSE route handlers subscribe here; all connected clients get the same
 * stream without spawning extra processes.
 */
class VitestWatcher extends EventEmitter {
  private child: ChildProcess | null = null;
  private snapshot: RunSnapshot = {
    state: "idle",
    passed: 0,
    failed: 0,
    runOutput: "",
  };

  private lineBuffer = "";
  private runBuffer = "";
  private inRun = false;

  init(vitestBin: string, cwd: string): void {
    if (this.child) return;

    const child = spawn(vitestBin, ["--watch", "--reporter=verbose"], {
      cwd,
      env: {
        ...process.env,
        FORCE_COLOR: "0",
        NO_COLOR: "1",
        TZ: "America/New_York",
        // Scope the in-app dev health pill to the deterministic suite.
        // The DB-dependent e2e/migration tests require a real (cold) Neon
        // database and flake under concurrent load, so they are excluded here
        // (see vitest.config.ts). They still run in full via the dedicated CI
        // workflows (test-api-server, api-migration-test, check-all).
        VITEST_PILL: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.child = child;

    const onChunk = (chunk: Buffer) => this.feed(chunk.toString());
    child.stdout?.on("data", onChunk);
    child.stderr?.on("data", onChunk);

    child.on("error", (err) => {
      this.patch({
        state: "error",
        runOutput:
          this.snapshot.runOutput + `\n[watcher process error: ${err.message}]`,
      });
    });

    child.on("close", () => {
      this.child = null;
    });
  }

  /** Trigger a manual re-run by sending 'r' to vitest's stdin. */
  triggerRerun(): void {
    this.child?.stdin?.write("r\n");
  }

  getSnapshot(): RunSnapshot {
    return this.snapshot;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private feed(raw: string): void {
    // Strip ANSI escape codes
    const text = raw.replace(/\x1b\[[\d;]*[a-zA-Z]/g, "");

    // Buffer until we have complete lines for reliable pattern matching
    this.lineBuffer += text;
    const lines = this.lineBuffer.split("\n");
    this.lineBuffer = lines.pop() ?? "";

    for (const line of lines) {
      this.processLine(line);
    }
  }

  private processLine(line: string): void {
    // ── Detect the start of a new run ──────────────────────────────────────
    // vitest watch mode prints " DEV  vX.Y.Z ..." for the initial run,
    // " RUN  vX.Y.Z ..." in run mode, and " RERUN  <file> x<n>" for
    // watch-mode re-runs triggered by file changes.
    if (/^\s*(DEV|RUN|RERUN)\s/.test(line)) {
      this.inRun = true;
      this.runBuffer = line + "\n";
      this.patch({ state: "running", runOutput: this.runBuffer });
      return;
    }

    if (!this.inRun) return;

    this.runBuffer += line + "\n";

    // Stream intermediate output so the panel updates live
    this.patch({ runOutput: this.runBuffer });

    // ── Detect end of a run ─────────────────────────────────────────────────
    // vitest's summary block ends with a "Duration" line.
    if (/\bDuration\b/.test(line)) {
      this.inRun = false;
      this.parseSummary();
    }
  }

  private parseSummary(): void {
    let passed = 0;
    let failed = 0;

    // "     Tests  5 passed (5)"  or  "     Tests  1 failed | 4 passed (5)"
    const testsLine = this.runBuffer.match(/^\s*Tests\s+(.+)$/m);
    if (testsLine) {
      const pM = testsLine[1].match(/(\d+)\s+passed/);
      const fM = testsLine[1].match(/(\d+)\s+failed/);
      if (pM) passed = parseInt(pM[1], 10);
      if (fM) failed = parseInt(fM[1], 10);
    } else {
      // Fallback: scan whole run buffer
      const pM = this.runBuffer.match(/(\d+)\s+passed/);
      const fM = this.runBuffer.match(/(\d+)\s+failed/);
      if (pM) passed = parseInt(pM[1], 10);
      if (fM) failed = parseInt(fM[1], 10);
    }

    this.patch({
      state: failed > 0 ? "failing" : "passing",
      passed,
      failed,
      runOutput: this.runBuffer,
    });

    this.runBuffer = "";
  }

  /** Merge partial update into snapshot and emit. */
  private patch(partial: Partial<RunSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    this.emit("update", this.snapshot);
  }
}

export const vitestWatcher = new VitestWatcher();
