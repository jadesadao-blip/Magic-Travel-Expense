#!/usr/bin/env node
/**
 * Stress-test runner for the concurrent-edit safeguard tests.
 *
 * Runs the race / lock-guard describe blocks from:
 *   - src/tests/create-expense.test.ts
 *   - src/tests/update-expense.test.ts
 *   - src/tests/update-trip.test.ts
 *
 * each N times under parallel vitest worker load to surface any
 * timing-based flakiness that a single run would miss.
 *
 * Usage:
 *   node stress-concurrent.mjs            # 50 runs (default)
 *   STRESS_RUNS=100 node stress-concurrent.mjs
 *   pnpm run test:stress                  # shorthand via package.json
 *   STRESS_RUNS=20 pnpm run test:stress
 */

import { execSync } from "node:child_process";

const RUNS = parseInt(process.env.STRESS_RUNS ?? "50", 10);

if (Number.isNaN(RUNS) || RUNS < 1) {
  console.error("STRESS_RUNS must be a positive integer");
  process.exit(1);
}

// Test files that contain the concurrent-edit describe blocks.
const FILES = [
  "src/tests/create-expense.test.ts",
  "src/tests/update-expense.test.ts",
  "src/tests/update-trip.test.ts",
].join(" ");

// Pattern matches:
//   "… concurrent-request race-condition guard > …"
//   "… in-memory lock guard > …"
//   "… simultaneous PATCH requests …"  (inline test in update-trip)
const PATTERN = "concurrent|lock guard|simultaneous";

const CMD = `pnpm exec vitest run --reporter=verbose --pool=forks --testNamePattern="${PATTERN}" ${FILES}`;

console.log(`\nConcurrent-edit stress test — ${RUNS} run(s)`);
console.log(`Pattern : ${PATTERN}`);
console.log(`Files   : ${FILES}`);
console.log(`Command : ${CMD}\n`);
console.log("=".repeat(60));

let passed = 0;
let failed = 0;

for (let i = 1; i <= RUNS; i++) {
  process.stdout.write(`Run ${String(i).padStart(3)} / ${RUNS} … `);
  const start = Date.now();
  try {
    execSync(CMD, { stdio: "pipe" });
    const ms = Date.now() - start;
    console.log(`PASS  (${ms} ms)`);
    passed++;
  } catch (err) {
    const ms = Date.now() - start;
    console.log(`FAIL  (${ms} ms)`);
    failed++;

    // Print captured output so the failure is actionable.
    const stdout = err.stdout?.toString() ?? "";
    const stderr = err.stderr?.toString() ?? "";
    if (stdout) console.error("\n--- stdout ---\n" + stdout);
    if (stderr) console.error("\n--- stderr ---\n" + stderr);

    console.error(`\nStress test aborted at run ${i}/${RUNS} (${passed} passed, ${failed} failed)`);
    process.exit(1);
  }
}

console.log("=".repeat(60));
console.log(`\nAll ${RUNS} runs passed. Concurrent-edit safeguards are stable.\n`);
