/**
 * Double-tap guard tests for ExchangeLogSheet (mobile).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * ExchangeLogSheet uses withInFlightGuard (from utils/withInFlightGuard.ts) to
 * wrap its internal submit handler, identical to the pattern used by
 * AddExpenseSheet.  The guard prevents concurrent invocations: if a submission
 * is already in-flight, a second call is a no-op.  This stops duplicate
 * exchange-log entries from being created when the user taps Save more than
 * once before the first request completes.
 *
 * These tests import withInFlightGuard directly from the production utility
 * module that ExchangeLogSheet imports.  If the utility is removed or its guard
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
 *   ✓ create mode — createLog called only once when submit fires twice in quick
 *     succession while the first mutation is pending
 *   ✓ create mode — guard resets after the mutation settles; a later call succeeds
 *   ✓ create mode — createLog called once regardless of 3+ rapid taps
 *   ✓ create mode — createLog receives correct arguments on the one allowed invocation
 *   ✓ edit mode   — updateLog called only once when submit fires twice in quick
 *     succession while the first mutation is pending
 *   ✓ edit mode   — guard resets after the update settles; a later call succeeds
 */

import { withInFlightGuard } from "../utils/withInFlightGuard";

// ---------------------------------------------------------------------------
// Simulated ExchangeLogSheet create-mode usage
// ─────────────────────────────────────────────
// ExchangeLogSheet creates the guarded handler once with useMemo, then updates
// a ref every render so the handler always sees fresh state.  The patterns
// below mirror how the component wires up the guard in create mode.
// ---------------------------------------------------------------------------

describe("withInFlightGuard — simulated ExchangeLogSheet create-mode usage", () => {
  it("calls createLog only once when the guarded submit fires twice in quick succession", async () => {
    let resolveCreate!: () => void;
    const createLog = jest.fn(
      (_args: { tripId: number; data: unknown }) =>
        new Promise<void>((res) => {
          resolveCreate = res;
        }),
    );

    const handleSubmit = withInFlightGuard(async () => {
      await createLog({
        tripId: 1,
        data: {
          exchangeDate: "2026-06-20",
          fromCurrency: "USD",
          fromAmount: 100,
          toCurrency: "LAK",
          toAmount: 2_100_000,
          exchangeRate: 21000,
          notes: null,
          receiptUrl: null,
        },
      });
    });

    const first = handleSubmit();
    await handleSubmit(); // second tap while first is pending — blocked

    resolveCreate();
    await first;

    expect(createLog).toHaveBeenCalledTimes(1);
  });

  it("guard resets after createLog settles so a later independent call proceeds", async () => {
    const createLog = jest.fn().mockResolvedValue(undefined);

    const handleSubmit = withInFlightGuard(async () => {
      await createLog({ tripId: 1, data: {} });
    });

    await handleSubmit();
    expect(createLog).toHaveBeenCalledTimes(1);

    await handleSubmit();
    expect(createLog).toHaveBeenCalledTimes(2);
  });

  it("calls createLog only once regardless of how many rapid taps occur (3+)", async () => {
    let resolveCreate!: () => void;
    const createLog = jest.fn(
      (_args: { tripId: number; data: unknown }) =>
        new Promise<void>((res) => {
          resolveCreate = res;
        }),
    );

    const handleSubmit = withInFlightGuard(async () => {
      await createLog({ tripId: 1, data: {} });
    });

    const first = handleSubmit();
    await handleSubmit(); // blocked
    await handleSubmit(); // blocked

    resolveCreate();
    await first;

    expect(createLog).toHaveBeenCalledTimes(1);
  });

  it("calls createLog with the correct arguments on the one allowed invocation", async () => {
    let resolveCreate!: () => void;
    const createLog = jest.fn(
      (_args: { tripId: number; data: unknown }) =>
        new Promise<void>((res) => {
          resolveCreate = res;
        }),
    );

    const payload = {
      exchangeDate: "2026-06-20",
      fromCurrency: "USD",
      fromAmount: 50,
      toCurrency: "LAK",
      toAmount: 1_050_000,
      exchangeRate: 21000,
      notes: "airport exchange",
      receiptUrl: null,
    };

    const handleSubmit = withInFlightGuard(async () => {
      await createLog({ tripId: 7, data: payload });
    });

    const first = handleSubmit();
    await handleSubmit(); // blocked

    resolveCreate();
    await first;

    expect(createLog).toHaveBeenCalledWith({
      tripId: 7,
      data: expect.objectContaining({ fromCurrency: "USD", toAmount: 1_050_000 }),
    });
  });
});

// ---------------------------------------------------------------------------
// Simulated ExchangeLogSheet edit-mode usage
// ──────────────────────────────────────────
// In edit mode the component calls updateLog instead of createLog.  The guard
// is the same withInFlightGuard instance, so the same guarantee applies.
// ---------------------------------------------------------------------------

describe("withInFlightGuard — simulated ExchangeLogSheet edit-mode usage", () => {
  it("calls updateLog only once when the guarded submit fires twice in quick succession", async () => {
    let resolveUpdate!: () => void;
    const updateLog = jest.fn(
      (_args: { tripId: number; logId: number; data: unknown }) =>
        new Promise<void>((res) => {
          resolveUpdate = res;
        }),
    );

    const handleSubmit = withInFlightGuard(async () => {
      await updateLog({
        tripId: 1,
        logId: 42,
        data: {
          exchangeDate: "2026-06-20",
          fromCurrency: "USD",
          fromAmount: 200,
          toCurrency: "THB",
          toAmount: 7200,
          exchangeRate: 36,
          notes: null,
          receiptUrl: null,
        },
      });
    });

    const first = handleSubmit();
    await handleSubmit(); // second tap while first is pending — blocked

    resolveUpdate();
    await first;

    expect(updateLog).toHaveBeenCalledTimes(1);
  });

  it("guard resets after updateLog settles so a later independent call proceeds", async () => {
    const updateLog = jest.fn().mockResolvedValue(undefined);

    const handleSubmit = withInFlightGuard(async () => {
      await updateLog({ tripId: 1, logId: 42, data: {} });
    });

    await handleSubmit();
    expect(updateLog).toHaveBeenCalledTimes(1);

    await handleSubmit();
    expect(updateLog).toHaveBeenCalledTimes(2);
  });

  it("calls updateLog with correct arguments on the one allowed invocation", async () => {
    let resolveUpdate!: () => void;
    const updateLog = jest.fn(
      (_args: { tripId: number; logId: number; data: unknown }) =>
        new Promise<void>((res) => {
          resolveUpdate = res;
        }),
    );

    const handleSubmit = withInFlightGuard(async () => {
      await updateLog({
        tripId: 3,
        logId: 99,
        data: { fromCurrency: "EUR", toAmount: 450_000, exchangeRate: 4500 },
      });
    });

    const first = handleSubmit();
    await handleSubmit(); // blocked

    resolveUpdate();
    await first;

    expect(updateLog).toHaveBeenCalledWith({
      tripId: 3,
      logId: 99,
      data: expect.objectContaining({ fromCurrency: "EUR", toAmount: 450_000 }),
    });
  });
});
