import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@dev": path.resolve(import.meta.dirname, "src/dev"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    // The previous `vmForks` pool keeps a heavyweight VM context alive per
    // worker; across the full ~79-file suite those contexts accumulate heap and
    // get OOM-killed in a single invocation (exit -1, no output). The plain
    // `forks` pool uses lightweight child processes with no persistent VM heap,
    // so peak memory stays bounded. `isolate: true` gives every test file a
    // fresh module registry so reused workers can't leak state across files.
    // A higher worker count keeps wall-time reasonable while plain forks keep
    // per-worker memory modest (~0.5GB each, well within the container budget).
    pool: "forks",
    isolate: true,
    minWorkers: 1,
    maxWorkers: 6,
    testTimeout: 15_000,
  },
});
