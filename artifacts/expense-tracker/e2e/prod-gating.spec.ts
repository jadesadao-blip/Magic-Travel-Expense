import { test, expect } from "@playwright/test";
import { spawn, execSync, type ChildProcess } from "node:child_process";
import path from "node:path";

/**
 * Proves the DEV-only quick-login panel is gated out of production builds.
 *
 * The panel renders behind `import.meta.env.DEV`, which is `false` in a
 * production build. This builds the real production bundle, serves it with
 * `vite preview`, and asserts the panel and its role buttons are absent — so the
 * dev login can never reach end users.
 *
 * This describe block runs its own static server (not the dev server the rest of
 * the suite targets), so it is independent of `baseURL`.
 */
const PREVIEW_PORT = 4823;
const PREVIEW_ORIGIN = `http://localhost:${PREVIEW_PORT}`;
const appDir = path.resolve(import.meta.dirname, "..");

let preview: ChildProcess | undefined;

async function waitForServer(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // server not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Preview server did not become ready at ${url}`);
}

test.describe("production gating", () => {
  // Building + serving a production bundle is slower than a normal test.
  test.describe.configure({ timeout: 200_000 });

  test.beforeAll(async () => {
    const env = {
      ...process.env,
      PORT: String(PREVIEW_PORT),
      BASE_PATH: "/",
      NODE_ENV: "production",
    };
    execSync("pnpm build", { cwd: appDir, env, stdio: "ignore", timeout: 180_000 });
    preview = spawn(
      "pnpm",
      ["serve", "--port", String(PREVIEW_PORT), "--strictPort"],
      { cwd: appDir, env, stdio: "ignore" },
    );
    await waitForServer(`${PREVIEW_ORIGIN}/sign-in`);
  });

  test.afterAll(() => {
    preview?.kill("SIGKILL");
  });

  test("DEV quick-login panel is absent from the production build", async ({
    page,
  }) => {
    await page.goto(`${PREVIEW_ORIGIN}/sign-in`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle");

    await expect(page.getByText(/DEV ·/)).toHaveCount(0);
    for (const role of ["EMPLOYEE", "PRESIDENT", "FINANCE"]) {
      await expect(page.getByRole("button", { name: role })).toHaveCount(0);
    }
  });
});
