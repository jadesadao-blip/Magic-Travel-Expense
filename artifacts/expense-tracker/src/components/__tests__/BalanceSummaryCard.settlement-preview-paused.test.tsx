/**
 * Verifies that useGetSettlementPreview is called with enabled:false (paused)
 * when the trip status is CLEARED, so no background polling occurs.
 *
 * React Query ignores refetchInterval for disabled queries, meaning the
 * 30-second poll is inherently suppressed. This test documents and enforces
 * that boundary so a future refactor can't accidentally re-enable polling for
 * cleared trips.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@workspace/api-client-react", async () => {
  const actual = await import("@workspace/api-client-react");
  return {
    ...actual,
    useGetTripSummary: vi.fn().mockReturnValue({ data: undefined, isLoading: false }),
    useGetSettlementPreview: vi.fn().mockReturnValue({ data: undefined, isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
    useListExchangeLogs: vi.fn().mockReturnValue({ data: { logs: [], summary: [] }, isLoading: false }),
    useRequestUploadUrl: vi.fn().mockReturnValue({ mutateAsync: vi.fn(), isPending: false }),
    useGetTrip: vi.fn().mockReturnValue({ data: undefined }),
    getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
    getGetSettlementPreviewQueryKey: (id: number) => ["settlementPreview", id],
    getListExchangeLogsQueryKey: (id: number) => ["exchangeLogs", id],
    getGetTripQueryKey: (id: number) => ["trip", id],
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (url: string) => `/api/storage${url}`,
}));

vi.mock("@tanstack/react-query", async () => {
  const actual = await import("@tanstack/react-query");
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  };
});

import ExchangeLogCard from "../ExchangeLogCard";
const { useGetSettlementPreview } = await import("@workspace/api-client-react");

const TRIP_ID = 42;

describe("BalanceSummaryCard — settlement preview paused when CLEARED", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes enabled:false to useGetSettlementPreview when tripStatus is CLEARED", () => {
    render(
      <ExchangeLogCard tripId={TRIP_ID} isLocked={true} tripStatus="CLEARED" />,
    );

    expect(vi.mocked(useGetSettlementPreview)).toHaveBeenCalled();

    // Every call made during the render must have enabled:false so React Query
    // never fires the request or the 30-second refetchInterval poll.
    const calls = vi.mocked(useGetSettlementPreview).mock.calls;
    for (const [, options] of calls) {
      expect((options as { query?: { enabled?: boolean } })?.query?.enabled).toBe(false);
    }
  });

  it("passes enabled:true to useGetSettlementPreview for a non-CLEARED trip (poll active)", () => {
    render(
      <ExchangeLogCard tripId={TRIP_ID} isLocked={false} tripStatus="SUBMITTED" />,
    );

    expect(vi.mocked(useGetSettlementPreview)).toHaveBeenCalled();

    const calls = vi.mocked(useGetSettlementPreview).mock.calls;
    for (const [, options] of calls) {
      expect((options as { query?: { enabled?: boolean } })?.query?.enabled).toBe(true);
    }
  });
});
