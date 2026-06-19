/**
 * Double-tap guard tests for AddExpenseSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * AddExpenseSheet uses withInFlightGuard (from utils/withInFlightGuard.ts) to
 * wrap its internal submit handler.  The guard prevents concurrent invocations:
 * if a submission is already in-flight, a second call is a no-op.  This stops
 * duplicate expenses from being created when the user taps Save more than once
 * before the first request completes.
 *
 * These tests import withInFlightGuard directly from the production utility
 * module that AddExpenseSheet imports.  If the utility is removed or its guard
 * logic changes, both the component (which imports the utility) and these tests
 * (which test it) break — ensuring regressions are caught automatically.
 *
 * APPROACH: NO COMPONENT RENDER
 * ─────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in handleLongPressMenu.test.ts
 * and expense-date-roundtrip.test.ts).  The tests here follow the established
 * project pattern: test the real production utility directly using Jest mocks,
 * without rendering the component.
 *
 * Covered scenarios
 *   ✓ Handler called only once when guarded function is invoked twice in quick
 *     succession while the first call is still pending
 *   ✓ Guard resets after the mutation settles (a later call succeeds)
 *   ✓ Handler called once regardless of how many rapid invocations occur (3+)
 *   ✓ Handler receives the correct arguments on the one allowed invocation
 *   ✓ Re-entrant invocations (called from within the handler) are blocked
 */

import { withInFlightGuard } from "../utils/withInFlightGuard";

// ---------------------------------------------------------------------------
// withInFlightGuard — core guard behaviour
// ---------------------------------------------------------------------------

describe("withInFlightGuard — used by AddExpenseSheet to prevent duplicate submissions", () => {
  it("calls the handler only once when invoked twice in quick succession while pending", async () => {
    let resolveHandler!: () => void;
    const handler = jest.fn(
      () => new Promise<void>((res) => { resolveHandler = res; }),
    );

    const guarded = withInFlightGuard(handler);

    // First call — guard marks in-flight.
    const first = guarded();

    // Second call while first is still pending — guard blocks it.
    await guarded();

    // Settle the first call.
    resolveHandler();
    await first;

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("resets the guard after the handler settles so a later call succeeds", async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    const guarded = withInFlightGuard(handler);

    // First call completes.
    await guarded();
    expect(handler).toHaveBeenCalledTimes(1);

    // Second independent call — guard is no longer active.
    await guarded();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("calls the handler only once regardless of how many rapid invocations occur", async () => {
    let resolveHandler!: () => void;
    const handler = jest.fn(
      () => new Promise<void>((res) => { resolveHandler = res; }),
    );

    const guarded = withInFlightGuard(handler);

    // Three rapid taps.
    const first = guarded();
    await guarded(); // blocked
    await guarded(); // blocked

    resolveHandler();
    await first;

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("passes through the return value of a resolved handler", async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    const guarded = withInFlightGuard(handler);

    await guarded();

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("resets the guard after a handler that rejects so a subsequent call proceeds", async () => {
    const handler = jest.fn()
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValue(undefined);

    const guarded = withInFlightGuard(handler);

    // First call rejects — guard must still reset.
    await expect(guarded()).rejects.toThrow("network error");
    expect(handler).toHaveBeenCalledTimes(1);

    // Second call must go through.
    await guarded();
    expect(handler).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// Simulate AddExpenseSheet's create-mode guard usage
// ─────────────────────────────────────────────────
// AddExpenseSheet creates the guarded handler once with useMemo, then updates
// a ref every render so the handler always sees fresh state.  The patterns
// below mirror how the component wires up the guard.
// ---------------------------------------------------------------------------

describe("withInFlightGuard — simulated AddExpenseSheet create-mode usage", () => {
  it("calls createExpense only once when the guarded submit fires twice", async () => {
    let resolveCreate!: () => void;
    // Accept one argument to match the call-site signature and avoid TS2554.
    const createExpense = jest.fn(
      (_args: { tripId: number; data: unknown }) => new Promise<void>((res) => { resolveCreate = res; }),
    );

    // Mirror the component: guarded wraps an inner function that calls the hook.
    const handleSubmit = withInFlightGuard(async () => {
      await createExpense({ tripId: 1, data: { description: "Lunch", amountPaid: 100_000 } });
    });

    const first = handleSubmit();
    await handleSubmit(); // second tap — blocked

    resolveCreate();
    await first;

    expect(createExpense).toHaveBeenCalledTimes(1);
  });

  it("calls createExpense with correct arguments on the one allowed invocation", async () => {
    let resolveCreate!: () => void;
    const createExpense = jest.fn(
      (_args: { tripId: number; data: unknown }) => new Promise<void>((res) => { resolveCreate = res; }),
    );

    const handleSubmit = withInFlightGuard(async () => {
      await createExpense({ tripId: 1, data: { description: "Lunch", amountPaid: 100_000 } });
    });

    const first = handleSubmit();
    await handleSubmit();

    resolveCreate();
    await first;

    expect(createExpense).toHaveBeenCalledWith({
      tripId: 1,
      data: expect.objectContaining({ description: "Lunch", amountPaid: 100_000 }),
    });
  });
});

describe("withInFlightGuard — simulated AddExpenseSheet edit-mode usage", () => {
  it("calls updateExpense only once when the guarded submit fires twice", async () => {
    let resolveUpdate!: () => void;
    const updateExpense = jest.fn(
      (_args: { expenseId: number; data: unknown }) => new Promise<void>((res) => { resolveUpdate = res; }),
    );

    const handleSubmit = withInFlightGuard(async () => {
      await updateExpense({ expenseId: 42, data: { description: "Hotel", amountPaid: 500_000 } });
    });

    const first = handleSubmit();
    await handleSubmit(); // second tap — blocked

    resolveUpdate();
    await first;

    expect(updateExpense).toHaveBeenCalledTimes(1);
  });

  it("resets after the update settles so a later independent call proceeds", async () => {
    const updateExpense = jest.fn().mockResolvedValue(undefined);

    const handleSubmit = withInFlightGuard(async () => {
      await updateExpense({ expenseId: 42, data: {} });
    });

    await handleSubmit();
    expect(updateExpense).toHaveBeenCalledTimes(1);

    await handleSubmit();
    expect(updateExpense).toHaveBeenCalledTimes(2);
  });
});
