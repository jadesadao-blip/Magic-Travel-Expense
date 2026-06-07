/**
 * Clerk Backend API helpers for the mobile e2e suite.
 *
 * Identical in purpose to the web app's clerk-backend.ts: minting a
 * backend sign-in ticket lets the test exchange it for a real Clerk
 * session in the browser without triggering `needs_client_trust`.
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
