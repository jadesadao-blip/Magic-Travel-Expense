/**
 * Unit tests asserting that <RefreshIndicator> appears correctly in the
 * export-history section of FinanceExportPage
 * (artifacts/expense-tracker/src/pages/finance/export.tsx).
 *
 * The history card header contains:
 *   <RefreshIndicator {...historyRefreshIndicator} />
 * where historyRefreshIndicator = useLastRefreshed(historyLoading, historyUpdatedAt).
 *
 * historyLoading and historyUpdatedAt are manual React state values updated by
 * fetchHistory(), so useLastRefreshed receives boolean + timestamp and returns
 * { isFetching, secondsAgo } — which is then spread into RefreshIndicator.
 *
 * The hook is mocked so tests are deterministic without timers or real fetches.
 * fetch is mocked globally so fetchHistory() (called in useEffect) does not
 * make real network requests.
 *
 * useGetCurrentUser returns role FINANCE so the full page renders.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useLocation: () => ["/finance/export", vi.fn()],
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

const mockUseGetCurrentUser = vi.fn();

vi.mock("@workspace/api-client-react", async (importActual) => {
  const actual = await importActual<typeof import("@workspace/api-client-react")>();
  return {
    useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
    customFetch: actual.customFetch,
    ApiError: actual.ApiError,
  };
});

/* ── use-refetch-indicator hook ──────────────────────────────────────────── */

const mockUseLastRefreshed = vi.fn<
  () => { isFetching: boolean; secondsAgo: number }
>();

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useLastRefreshed: (...args: unknown[]) => mockUseLastRefreshed(...(args as [])),
}));

/* ── UI primitives (pass-through stubs) ──────────────────────────────────── */

vi.mock("@/components/ui/card", () => ({
  Card: ({
    children,
    className,
    ...rest
  }: {
    children: React.ReactNode;
    className?: string;
    [key: string]: unknown;
  }) => (
    <div className={className} {...rest}>
      {children}
    </div>
  ),
  CardContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
  CardHeader: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
  CardTitle: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <label className={className}>{children}</label>,
}));

/* ── lib/date (used for formatting) ─────────────────────────────────────── */

vi.mock("@/lib/date", () => ({
  parseLocalDate: (s: string) => new Date(s + "T00:00:00"),
}));

/* ── Global fetch mock ───────────────────────────────────────────────────── */

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: FinanceExportPage } = await import("../finance/export");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function setupFinanceUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Finance User", role: "FINANCE" },
    isLoading: false,
  });
}

/**
 * Mock fetch to resolve with an empty export-history array.
 * This satisfies the fetchHistory() call in useEffect without crashing.
 */
function setupEmptyFetch() {
  mockFetch.mockResolvedValue(
    new Response(JSON.stringify([]), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

/**
 * Return the history card element identified by data-testid="export-history-card".
 */
function getHistoryCard(): HTMLElement {
  return screen.getByTestId("export-history-card");
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("FinanceExportPage export-history section — RefreshIndicator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupFinanceUser();
    setupEmptyFetch();
  });

  it("renders the export-history card with its 'ປະຫວັດການສົ່ງອອກ' heading", async () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(screen.getByText("ປະຫວັດການສົ່ງອອກ")).toBeInTheDocument();
    });
  });

  it("shows an animated spinner inside the history card title while history is loading", async () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: true, secondsAgo: 0 });
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ປະຫວັດການສົ່ງອອກ")).toBeInTheDocument();
    });

    const card = getHistoryCard();
    // RefreshIndicator's Loader2 carries animate-spin; the History icon does not.
    expect(card.querySelector("svg.animate-spin")).not.toBeNull();
  });

  it("renders no spinner and no timestamp when history is idle with secondsAgo=0", async () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ປະຫວັດການສົ່ງອອກ")).toBeInTheDocument();
    });

    const card = getHistoryCard();
    expect(card.querySelector("svg.animate-spin")).toBeNull();
    expect(within(card).queryByText(/ago/)).not.toBeInTheDocument();
    expect(within(card).queryByText("ໄໝ່ສຸດ")).not.toBeInTheDocument();
  });

  it("shows 'Ns ago' inside the history card title after fetch settled", async () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 15 });
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ປະຫວັດການສົ່ງອອກ")).toBeInTheDocument();
    });

    const card = getHistoryCard();
    expect(within(card).getByText("15s ago")).toBeInTheDocument();
    expect(card.querySelector("svg.animate-spin")).toBeNull();
  });

  it("shows 'ໄໝ່ສຸດ' inside the history card title when data is very fresh", async () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 3 });
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ປະຫວັດການສົ່ງອອກ")).toBeInTheDocument();
    });

    const card = getHistoryCard();
    expect(within(card).getByText("ໄໝ່ສຸດ")).toBeInTheDocument();
    expect(card.querySelector("svg.animate-spin")).toBeNull();
  });

  it("transitions from spinner to 'Ns ago' when re-rendered after history fetch settles", async () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: true, secondsAgo: 0 });
    const { rerender } = render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ປະຫວັດການສົ່ງອອກ")).toBeInTheDocument();
    });

    const cardDuringFetch = getHistoryCard();
    expect(cardDuringFetch.querySelector("svg.animate-spin")).not.toBeNull();

    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 12 });
    rerender(<FinanceExportPage />);

    const cardAfterFetch = getHistoryCard();
    expect(cardAfterFetch.querySelector("svg.animate-spin")).toBeNull();
    expect(within(cardAfterFetch).getByText("12s ago")).toBeInTheDocument();
  });

  it("does not render the finance content at all for non-authorised roles", async () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 2, fullName: "Regular", role: "EMPLOYEE" },
      isLoading: false,
    });
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ບໍ່ມີສິດເຂົ້າເຖິງ")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("export-history-card")).not.toBeInTheDocument();
  });
});
