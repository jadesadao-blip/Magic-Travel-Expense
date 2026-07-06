import { defineConfig, configDefaults } from "vitest/config";

// The in-app dev health pill (vitest-watcher) sets VITEST_PILL=1 so it only
// runs the deterministic suite. The DB-dependent e2e/migration tests require a
// real (cold) Neon database and flake under concurrent load, producing false
// "N failed" noise in the pill. They still run in full via the dedicated CI
// workflows (test-api-server, api-migration-test, check-all), which invoke
// `vitest run` without VITEST_PILL set.
const pillExclude =
  process.env.VITEST_PILL === "1"
    ? ["**/*.e2e.test.ts", "**/migrations.test.ts"]
    : [];

export default defineConfig({
  test: {
    environment: "node",
    env: {
      LOG_LEVEL: "silent",
      NODE_ENV: "test",
    },
    pool: "vmForks",
    maxWorkers: 3,
    testTimeout: 15_000,
    exclude: [...configDefaults.exclude, ...pillExclude],
  },
});
