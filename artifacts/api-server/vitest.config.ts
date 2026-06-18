import { defineConfig } from "vitest/config";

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
  },
});
