/**
 * Build-time guard: pin the WEB app's Clerk SDK to the major that implements
 * Clerk's new-device email verification flow (`needs_client_trust`).
 *
 * Background: `needs_client_trust` is Clerk's "Client Trust" security step —
 * on a new device with a valid password and no MFA, Clerk requires an
 * emailed one-time code. clerk-js v5 (loaded by `@clerk/react` v5 / the old
 * `@clerk/clerk-react`) does NOT implement this flow and throws
 * "needs_client_trust not supported yet", locking legitimate users out of any
 * new browser/device. It is only handled in @clerk/react Core 3 (clerk-js v6).
 * See `.agents/memory/clerk-client-trust.md`.
 *
 * The existing sign-in-client-trust.test.tsx guards that the app still MOUNTS
 * Clerk's <SignIn> drop-in (which owns the flow). This test guards the other
 * silent-regression vector: a routine dependency bump/downgrade that drops
 * `@clerk/react` below v6 would reintroduce the crash with no test failing.
 * This assertion fails such a downgrade in CI instead of on a user's new device.
 */

import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// Resolve relative to this test file so the path stays correct regardless of cwd.
const pkg = require("../../package.json") as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** Lowest @clerk/react major that implements `needs_client_trust` (Core 3). */
const MIN_CLERK_REACT_MAJOR = 6;

/** Extract the leading major version number from a semver range like "^6.7.3". */
function majorOf(range: string): number {
  const match = range.match(/(\d+)/);
  expect(match, `could not parse a major version from "${range}"`).not.toBeNull();
  return Number(match![1]);
}

describe("web Clerk SDK version guard (needs_client_trust support)", () => {
  it("declares @clerk/react as a dependency", () => {
    const declared =
      pkg.dependencies?.["@clerk/react"] ??
      pkg.devDependencies?.["@clerk/react"];
    // If the package is renamed/removed the web app loses the drop-in that owns
    // the new-device email-code flow entirely — fail loudly rather than silently.
    expect(
      declared,
      "@clerk/react must remain the web app's Clerk SDK; the deprecated " +
        "@clerk/clerk-react (v5) does not implement needs_client_trust",
    ).toBeTruthy();
  });

  it(`pins @clerk/react to v${MIN_CLERK_REACT_MAJOR} (Core 3) or newer`, () => {
    const declared =
      pkg.dependencies?.["@clerk/react"] ??
      pkg.devDependencies?.["@clerk/react"];
    const major = majorOf(declared!);
    expect(
      major,
      `@clerk/react is pinned to "${declared}" (major ${major}). Clerk's ` +
        "new-device email verification (needs_client_trust) is only handled " +
        `in clerk-js v6 / @clerk/react Core 3; anything below v${MIN_CLERK_REACT_MAJOR} ` +
        'throws "needs_client_trust not supported yet" and locks legitimate ' +
        "users out on a new device. Do not downgrade.",
    ).toBeGreaterThanOrEqual(MIN_CLERK_REACT_MAJOR);
  });

  it("has the installed @clerk/react resolve to v6+ at runtime", () => {
    // Guards the lockfile/node_modules too, not just the declared range: a
    // resolved install below v6 would ship the crashing clerk-js to users.
    const installed = require("@clerk/react/package.json") as {
      version: string;
    };
    const major = majorOf(installed.version);
    expect(
      major,
      `installed @clerk/react is ${installed.version} (major ${major}); ` +
        `must be >= ${MIN_CLERK_REACT_MAJOR} to support needs_client_trust`,
    ).toBeGreaterThanOrEqual(MIN_CLERK_REACT_MAJOR);
  });
});
