export type MigrationState = "pending" | "ok" | "failed";

let state: MigrationState = "pending";
let failureError: string | null = null;

export function getMigrationStatus(): { state: MigrationState; error: string | null } {
  return { state, error: failureError };
}

export function setMigrationOk(): void {
  state = "ok";
  failureError = null;
}

export function setMigrationFailed(err: unknown): void {
  state = "failed";
  failureError = err instanceof Error ? err.message : String(err);
}
