/**
 * Unit tests for the live-rate automatic retry behaviour in ExchangeFormBody.
 *
 * The component fetches the live exchange rate on mount and whenever the
 * currency pair changes.  When the initial fetch fails the component schedules
 * a single retry after 3 s.  Three behaviours are covered here:
 *
 *  1. Retry fires after 3 s on failure, and when the retry succeeds the rate
 *     auto-fills the editable rate input AND the received-amount display.
 *
 *  2. Changing the currency pair before the retry fires cancels the pending
 *     timer — no stale state update (rate input stays empty) and no extra
 *     fetch for the old pair.
 *
 *  3. Unmounting the component before the retry fires cancels the pending
 *     timer — the retry never fires, no state update is attempted on the
 *     unmounted tree, and no React warning is emitted to console.error.
 *
 * Fake timers (vi.useFakeTimers) are used so tests run synchronously and do
 * not depend on wall-clock time.  Microtasks (Promise resolution) are
 * unaffected by fake timers and resolve normally inside `act`.
 */

import React, { useRef, useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { ExchangeFormBody } from "../ExchangeLogCard";
import type { ExchangeFormFields } from "../ExchangeLogCard";

// ---------------------------------------------------------------------------
// Module mocks — ExchangeLogCard imports several modules that are only used
// by the outer ExchangeLogCard component, not by ExchangeFormBody itself, but
// they run at module-evaluation time and must resolve.
// ---------------------------------------------------------------------------

vi.mock("@workspace/api-client-react", () => ({
  customFetch: vi.fn((url: string) =>
    fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }),
  ),
  useListExchangeLogs: vi.fn(),
  getListExchangeLogsQueryKey: vi.fn(() => []),
  useCreateExchangeLog: vi.fn(),
  useDeleteExchangeLog: vi.fn(),
  useUpdateExchangeLog: vi.fn(),
  useRequestUploadUrl: vi.fn(),
  useGetSettlementPreview: vi.fn(),
  getGetSettlementPreviewQueryKey: vi.fn(() => []),
  useGetTripSummary: vi.fn(),
  getGetTripSummaryQueryKey: vi.fn(() => []),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (url: string) => url,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const DEFAULT_FIELDS: ExchangeFormFields = {
  direction: "OUT",
  exchangeDate: "2026-06-19",
  fromCurrency: "USD",
  toCurrency: "LAK",
  fromAmount: "100",
  toAmount: "",
  notes: "",
  receiptUrls: [],
};

/**
 * A minimal stateful wrapper so ExchangeFormBody receives controlled props and
 * re-renders correctly when the component calls `onChange` (e.g. when a
 * currency select is changed by a test).
 */
function Wrapper({
  initialFields = DEFAULT_FIELDS,
}: {
  initialFields?: ExchangeFormFields;
}) {
  const [fields, setFields] = useState<ExchangeFormFields>(initialFields);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <ExchangeFormBody
      fields={fields}
      onChange={setFields}
      uploading={false}
      onUploadClick={vi.fn()}
      fileRef={fileRef}
      onFileChange={vi.fn()}
    />
  );
}

/**
 * Returns a mock Response whose `.json()` resolves to `body`.
 */
function okResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Returns a mock Response that signals HTTP failure (ok: false).
 */
function failResponse(): Response {
  return new Response(JSON.stringify({}), {
    status: 500,
    headers: { "content-type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ExchangeFormBody – live-rate automatic retry", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // -------------------------------------------------------------------------
  // 1. Retry fires after 3 s and auto-fills the rate input on success
  // -------------------------------------------------------------------------
  it("schedules a retry after 3 s and auto-fills the rate input when the retry succeeds", async () => {
    // First call: HTTP failure → rate: null
    // Second call (retry): success → rate 18 000  (USD → LAK, not flipped)
    fetchMock
      .mockResolvedValueOnce(failResponse())
      .mockResolvedValueOnce(
        okResponse({ rate: 18_000, fetchedAt: Date.now() }),
      );

    render(<Wrapper />);

    // Flush the initial mount: first fetch fires and resolves to null.
    await act(async () => {});

    // One fetch has been made; the rate hint is not visible yet.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("exchange-rate-hint")).not.toBeInTheDocument();
    // Rate input must be empty — nothing filled yet.
    expect(screen.getByTestId("input-exchange-rate")).toHaveValue("");

    // Advance the clock by 3 s — the retry timer fires and the second fetch
    // resolves asynchronously.
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      // Allow the async retry chain (setTimeout callback → loadLiveRate →
      // fetchLiveRateFromApi → setState → liveRate effect) to settle.
      await Promise.resolve();
      await Promise.resolve();
    });

    // Two fetches total.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // The market-rate hint is now visible (rateFetching=false, liveRate set).
    expect(screen.getByTestId("exchange-rate-hint")).toBeInTheDocument();

    // USD→LAK: USD is stronger (strength 90 vs 20), so NOT flipped.
    // liveRate=18000 → displayRate=18000 → fmtRateStr("18000") → formatNumberInput → "18,000"
    expect(screen.getByTestId("input-exchange-rate")).toHaveValue("18,000");

    // With fromAmount=100 and canonRate=18000, received = 100 × 18000 = 1 800 000.
    // LAK uses 0 decimal places; fmtAmt(1800000, "LAK") → "1,800,000".
    expect(screen.getByTestId("exchange-received-amount")).toHaveTextContent(
      "1,800,000",
    );
  });

  // -------------------------------------------------------------------------
  // 2. Changing the currency pair cancels the pending retry
  // -------------------------------------------------------------------------
  it("cancels the pending retry when the currency pair changes before 3 s", async () => {
    // All fetches fail so a retry timer is always set.
    fetchMock.mockImplementation(async () => failResponse());

    render(<Wrapper />);

    // First fetch (USD → LAK) completes and sets a 3 s retry timer.
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Change the receiving currency.  The component's useEffect clears the
    // pending timer and immediately starts a new fetch (USD → THB).
    const toCurrencySelect = screen.getByDisplayValue("LAK");
    await act(async () => {
      fireEvent.change(toCurrencySelect, { target: { value: "THB" } });
      await Promise.resolve();
    });

    // Second fetch (USD → THB) has fired.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // The rate input must be empty — currency change resets rateStr to "".
    // This confirms no stale USD→LAK rate leaked into the new pair's state.
    expect(screen.getByTestId("input-exchange-rate")).toHaveValue("");

    // Advance to just under 3 s — the original USD→LAK retry timer was
    // cancelled so it should NOT fire; the new USD→THB timer has not yet
    // reached 3 s either.
    await act(async () => {
      vi.advanceTimersByTime(2_999);
    });

    // Still exactly 2 fetches — the cancelled retry did not fire.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Verify the second fetch targeted the new currency pair.
    const secondUrl = fetchMock.mock.calls[1][0] as string;
    expect(secondUrl).toContain("from=USD");
    expect(secondUrl).toContain("to=THB");
  });

  // -------------------------------------------------------------------------
  // 3. Unmounting cancels the pending retry
  // -------------------------------------------------------------------------
  it("cancels the pending retry when the component unmounts before 3 s", async () => {
    fetchMock.mockImplementation(async () => failResponse());

    // Spy on console.error to detect any React unmounted-state-update warning.
    const consoleErrorSpy = vi.spyOn(console, "error");

    const { unmount } = render(<Wrapper />);

    // First fetch (USD → LAK) completes; retry timer is scheduled.
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Unmount — the cleanup effect should cancel the retry timer and bump the
    // sequence counter so any in-flight async result is discarded.
    unmount();

    // Advance well past 3 s — the retry must not fire on an unmounted tree.
    await act(async () => {
      vi.advanceTimersByTime(3_500);
      await Promise.resolve();
    });

    // Still exactly 1 fetch — the retry was cancelled on unmount.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // No React warning about updating state on an unmounted component.
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  // -------------------------------------------------------------------------
  // 4. Both retries fail → fallback with manual retry button
  // -------------------------------------------------------------------------
  it("shows the fallback message with a retry button when both the initial fetch and the 3 s retry fail, and clicking it re-runs loadLiveRate", async () => {
    // First two calls fail (initial + automatic 3 s retry).
    // Third call (triggered by the manual retry button) succeeds.
    fetchMock
      .mockResolvedValueOnce(failResponse())
      .mockResolvedValueOnce(failResponse())
      .mockResolvedValueOnce(
        okResponse({ rate: 18_000, fetchedAt: Date.now() }),
      );

    render(<Wrapper />);

    // Flush the initial fetch — fails, schedules the 3 s retry.
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Fallback and retry button must NOT be visible yet (rateFetching is still
    // considered true while the retry timer is pending — but the component
    // doesn't set rateFetching=false until the retry completes).
    // Advance 3 s — the automatic retry fires and also fails.
    await act(async () => {
      vi.advanceTimersByTime(3_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Two fetches — both failed.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Now the fallback message is shown.
    expect(screen.getByTestId("exchange-rate-fallback")).toBeInTheDocument();

    // The manual retry button is rendered inside the fallback span.
    const retryButton = screen.getByTestId("exchange-rate-retry");
    expect(retryButton).toBeInTheDocument();
    expect(retryButton).toHaveTextContent("ດຶງໃໝ່");

    // The market-rate hint must NOT be visible (no live rate yet).
    expect(screen.queryByTestId("exchange-rate-hint")).not.toBeInTheDocument();

    // Click the manual retry button — it re-runs loadLiveRate which now succeeds.
    await act(async () => {
      fireEvent.click(retryButton);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Three fetches total.
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // The live rate was applied — the hint is now visible and the rate input
    // is auto-filled (USD→LAK, not flipped, rate=18000).
    expect(screen.getByTestId("exchange-rate-hint")).toBeInTheDocument();
    expect(screen.getByTestId("input-exchange-rate")).toHaveValue("18,000");

    // The fallback span is gone now that a live rate is available.
    expect(screen.queryByTestId("exchange-rate-fallback")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Periodic refresh (every 60 s)
// ---------------------------------------------------------------------------

describe("ExchangeFormBody – periodic live-rate refresh", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // -------------------------------------------------------------------------
  // 4. Periodic interval fires after 60 s and updates the displayed rate
  // -------------------------------------------------------------------------
  it("fires a second fetch after 60 s and updates the rate input", async () => {
    // Mount fetch: success → rate 18 000
    // 60 s refresh fetch: success → rate 18 500
    fetchMock
      .mockResolvedValueOnce(okResponse({ rate: 18_000, fetchedAt: Date.now() }))
      .mockResolvedValueOnce(okResponse({ rate: 18_500, fetchedAt: Date.now() }));

    render(<Wrapper />);

    // Flush the initial fetch.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Rate auto-filled from first fetch.
    expect(screen.getByTestId("input-exchange-rate")).toHaveValue("18,000");

    // Advance 60 s — the periodic interval fires a fresh fetch.
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Rate input updates to the new market rate.
    expect(screen.getByTestId("input-exchange-rate")).toHaveValue("18,500");
  });

  // -------------------------------------------------------------------------
  // 5. Interval is cancelled when the component unmounts (no fetch at 60 s)
  // -------------------------------------------------------------------------
  it("cancels the 60 s interval when the component unmounts", async () => {
    fetchMock.mockImplementation(async () => okResponse({ rate: 18_000, fetchedAt: Date.now() }));

    const consoleErrorSpy = vi.spyOn(console, "error");

    const { unmount } = render(<Wrapper />);

    // Flush the initial fetch.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Unmount before the interval fires.
    unmount();

    // Advance past 60 s — the interval must NOT fire on an unmounted tree.
    await act(async () => {
      vi.advanceTimersByTime(65_000);
      await Promise.resolve();
    });

    // Still exactly 1 fetch — interval was cleared on unmount.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  // -------------------------------------------------------------------------
  // 6. Currency change resets the interval (old pair never fires at 60 s)
  // -------------------------------------------------------------------------
  it("cancels the old interval when the currency pair changes", async () => {
    // All fetches succeed so no retry is scheduled.
    fetchMock.mockImplementation(async () => okResponse({ rate: 18_000, fetchedAt: Date.now() }));

    render(<Wrapper />);

    // Flush the initial USD → LAK fetch (t = 0 s).
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // At t = 30 s change the receiving currency to THB — this clears the old
    // 60 s interval and starts a fresh one.
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });

    const toCurrencySelect = screen.getByDisplayValue("LAK");
    await act(async () => {
      fireEvent.change(toCurrencySelect, { target: { value: "THB" } });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Second fetch (USD → THB) fired immediately on currency change.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Advance another 30 s (total 60 s from mount, 30 s from currency change).
    // The old USD → LAK interval at the 60 s mark should NOT fire (cancelled).
    // The new USD → THB interval is only 30 s in, so it should not fire yet.
    await act(async () => {
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
    });

    // No additional fetch — old interval was cancelled, new one hasn't reached 60 s.
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Advance the remaining 30 s so the new USD → THB interval fires.
    await act(async () => {
      vi.advanceTimersByTime(30_000);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Third fetch (USD → THB refresh).
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const thirdUrl = fetchMock.mock.calls[2][0] as string;
    expect(thirdUrl).toContain("from=USD");
    expect(thirdUrl).toContain("to=THB");
  });
});
