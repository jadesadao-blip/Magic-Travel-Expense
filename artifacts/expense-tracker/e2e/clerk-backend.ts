/**
 * Clerk Backend API helpers for e2e tests.
 *
 * The DEV quick-login panel signs in via Clerk's front-end password flow. That
 * flow returns `needs_client_trust` (Clerk's device/anti-automation check) in a
 * headless browser and cannot complete in CI. So instead of driving the panel's
 * UI, these tests reproduce the *same outcome* programmatically using Clerk's
 * sanctioned backend path: mint a single-use sign-in token (ticket) with the
 * secret key, then exchange it in the browser for a real session. Backend-issued
 * sessions bypass `needs_client_trust`.
 */
const CLERK_API = "https://api.clerk.com/v1";

function secretKey(): string {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) {
    throw new Error(
      "CLERK_SECRET_KEY is required to mint Clerk sign-in tokens for the e2e suite.",
    );
  }
  return key;
}

async function clerkFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${CLERK_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new Error(
      `Clerk API ${path} failed: ${res.status} ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

/** Resolve a Clerk user id from an email address (test users must be seeded). */
export async function getUserIdByEmail(email: string): Promise<string> {
  const users = await clerkFetch<Array<{ id: string }>>(
    `/users?email_address=${encodeURIComponent(email)}`,
  );
  const id = Array.isArray(users) ? users[0]?.id : undefined;
  if (!id) {
    throw new Error(
      `No Clerk user found for ${email}. Run the seed-test-users script first.`,
    );
  }
  return id;
}

/** Mint a single-use sign-in token (ticket) for the given Clerk user id. */
export async function createSignInTicket(userId: string): Promise<string> {
  const { token } = await clerkFetch<{ token: string }>(`/sign_in_tokens`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });
  if (!token) {
    throw new Error("Clerk did not return a sign-in token.");
  }
  return token;
}

/**
 * Create a temporary Clerk user for e2e tests.
 *
 * The caller is responsible for calling `deleteTestUser(id)` in `afterAll`
 * to clean up the account and avoid polluting the Clerk tenant.
 */
export async function createTestUser(opts: {
  email: string;
  firstName: string;
  lastName: string;
}): Promise<string> {
  const user = await clerkFetch<{ id: string }>(`/users`, {
    method: "POST",
    body: JSON.stringify({
      email_address: [opts.email],
      first_name: opts.firstName,
      last_name: opts.lastName,
      skip_password_checks: true,
      skip_password_requirement: true,
    }),
  });
  if (!user.id) {
    throw new Error(`Failed to create Clerk test user for ${opts.email}`);
  }
  return user.id;
}

/** Delete a Clerk user created by createTestUser. */
export async function deleteTestUser(userId: string): Promise<void> {
  await clerkFetch(`/users/${userId}`, { method: "DELETE" });
}
