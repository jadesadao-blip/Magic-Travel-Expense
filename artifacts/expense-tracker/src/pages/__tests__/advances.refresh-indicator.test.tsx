/**
 * Unit tests asserting that <RefreshIndicator> appears correctly in the
 * AdvancesPage header (artifacts/expense-tracker/src/pages/advances.tsx).
 *
 * The page header contains:
 *   <RefreshIndicator {...refreshIndicator} />
 * where refreshIndicator = useLastRefreshed(isFetching, dataUpdatedAt ?? 0).
 *
 * RefreshIndicator renders:
 *   - An animated spinner SVG when isFetching === true
 *   - A span "Ns ago" when isFetching === false and secondsAgo >= 5
 *   - A span "ໄໝ່ສຸດ" when isFetching === false and 0 < secondsAgo < 5
 *   - null when isFetching === false and secondsAgo === 0
 *
 * The hook is mocked so tests are deterministic without timers or real fetches.
 * useGetCurrentUser returns ADMIN so the page renders its full content.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useLocation: () => ["/advances", vi.fn()],
}));

/* ── React Query ─────────────────────────────────────────────────────────── */

const mockUseQuery = vi.fn();

vi.mock("@tanstack/react-query", () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

const mockUseGetCurrentUser = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
}));

/* ── use-refetch-indicator hook ──────────────────────────────────────────── */

const mockUseLastRefreshed = vi.fn<
  () => { isFetching: boolean; secondsAgo: number }
>();

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useLastRefreshed: (...args: unknown[]) => mockUseLastRefreshed(...(args as [])),
}));

/* ── UI primitives (pass-through) ────────────────────────────────────────── */

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: AdvancesPage } = await import("../advances");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

/**
 * Return the element that wraps the page header:
 *   <div><button>...</button><div>..heading..</div> <RefreshIndicator /></div>
 *
 * We find the heading text and walk up to its flex-row parent container.
 */
function getPageHeader(): HTMLElement {
  const heading = screen.getByText("ລາຍການຜູ້ເບີກເງິນ");
  const grandparent = heading.parentElement?.parentElement;
  if (!grandparent) throw new Error("Page header container not found");
  return grandparent;
}

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin User", role: "ADMIN" },
    isLoading: false,
  });
}

function setupEmptyQuery() {
  mockUseQuery.mockReturnValue({
    data: [],
    isLoading: false,
    isFetching: false,
    dataUpdatedAt: 0,
  });
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("AdvancesPage — RefreshIndicator in page header", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
    setupEmptyQuery();
  });

  it("renders the page header with the 'ລາຍການຜູ້ເບີກເງິນ' heading", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<AdvancesPage />);
    expect(screen.getByText("ລາຍການຜູ້ເບີກເງິນ")).toBeInTheDocument();
  });

  it("shows an animated spinner in the header when the query is fetching", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: true, secondsAgo: 0 });
    render(<AdvancesPage />);

    const header = getPageHeader();
    // RefreshIndicator's Loader2 has animate-spin; other icons (ArrowLeft) do not.
    const spinner = header.querySelector("svg.animate-spin");
    expect(spinner).not.toBeNull();
  });

  it("renders no spinner and no timestamp when idle with secondsAgo=0", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<AdvancesPage />);

    const header = getPageHeader();
    expect(header.querySelector("svg.animate-spin")).toBeNull();
    expect(within(header).queryByText(/ago/)).not.toBeInTheDocument();
    expect(within(header).queryByText("ໄໝ່ສຸດ")).not.toBeInTheDocument();
  });

  it("shows 'Ns ago' in the header after a fetch completed seconds ago", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 20 });
    render(<AdvancesPage />);

    const header = getPageHeader();
    expect(within(header).getByText("20s ago")).toBeInTheDocument();
    expect(header.querySelector("svg.animate-spin")).toBeNull();
  });

  it("shows 'ໄໝ່ສຸດ' in the header when the data is very fresh (< 5s)", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 2 });
    render(<AdvancesPage />);

    const header = getPageHeader();
    expect(within(header).getByText("ໄໝ່ສຸດ")).toBeInTheDocument();
    expect(header.querySelector("svg.animate-spin")).toBeNull();
  });

  it("transitions from spinner to 'Ns ago' on re-render after fetch settles", () => {
    mockUseLastRefreshed.mockReturnValue({ isFetching: true, secondsAgo: 0 });
    const { rerender } = render(<AdvancesPage />);

    const headerDuringFetch = getPageHeader();
    expect(headerDuringFetch.querySelector("svg.animate-spin")).not.toBeNull();

    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 8 });
    rerender(<AdvancesPage />);

    const headerAfterFetch = getPageHeader();
    expect(headerAfterFetch.querySelector("svg.animate-spin")).toBeNull();
    expect(within(headerAfterFetch).getByText("8s ago")).toBeInTheDocument();
  });

  it("does not render the page content at all for non-authorised roles", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 2, fullName: "Regular User", role: "EMPLOYEE" },
      isLoading: false,
    });
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
    render(<AdvancesPage />);

    expect(screen.queryByText("ລາຍການຜູ້ເບີກເງິນ")).not.toBeInTheDocument();
    expect(screen.getByText("ບໍ່ມີສິດເຂົ້າເຖິງ")).toBeInTheDocument();
  });
});

describe("AdvancesPage — useQuery error path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
    mockUseLastRefreshed.mockReturnValue({ isFetching: false, secondsAgo: 0 });
  });

  function setupErrorQuery(errorMessage: string, refetch = vi.fn()) {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error(errorMessage),
      isFetching: false,
      dataUpdatedAt: 0,
      refetch,
    });
    return refetch;
  }

  it("shows an error heading when the query fails", () => {
    setupErrorQuery("Server error");
    render(<AdvancesPage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("displays the Error message returned from the query", () => {
    setupErrorQuery("HTTP 503");
    render(<AdvancesPage />);

    expect(screen.getByText("HTTP 503")).toBeInTheDocument();
  });

  it("does not show the empty-state when the query errors", () => {
    setupErrorQuery("Server error");
    render(<AdvancesPage />);

    expect(screen.queryByText("ບໍ່ມີລາຍການ Advance ທີ່ຄ້າງຢູ່")).not.toBeInTheDocument();
  });

  it("still renders the page header (heading + refresh indicator) when error occurs", () => {
    setupErrorQuery("Server error");
    render(<AdvancesPage />);

    expect(screen.getByText("ລາຍການຜູ້ເບີກເງິນ")).toBeInTheDocument();
  });

  it("renders a 'ລອງໃໝ່' retry button in the error state", () => {
    setupErrorQuery("Server error");
    render(<AdvancesPage />);

    const btn = screen.getByTestId("advances-retry-button");
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when the retry button is clicked", async () => {
    const { userEvent } = await import("@testing-library/user-event");
    const refetch = setupErrorQuery("Server error");
    render(<AdvancesPage />);

    const btn = screen.getByTestId("advances-retry-button");
    await userEvent.setup().click(btn);

    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("disables the retry button while a refetch is in progress", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error("Server error"),
      isFetching: true,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });
    render(<AdvancesPage />);

    const btn = screen.getByTestId("advances-retry-button");
    expect(btn).toBeDisabled();
  });

  it("shows the loading label on the retry button while a refetch is in progress", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error("Server error"),
      isFetching: true,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });
    render(<AdvancesPage />);

    const btn = screen.getByTestId("advances-retry-button");
    expect(btn).toHaveTextContent("ກຳລັງໂຫຼດ…");
  });
});
