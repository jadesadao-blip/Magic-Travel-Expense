/**
 * Unit tests for the history error fallback + retry button on FinanceExportPage.
 *
 * When the /api/export/history fetch fails, the page must:
 *  - Render the error container (data-testid="history-error")
 *  - Render a "ລອງໃໝ່" retry button (data-testid="history-retry-button")
 *  - Re-trigger fetchHistory() when the retry button is clicked
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useLastRefreshed: () => ({ isFetching: false, secondsAgo: 0 }),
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

/* ── RefreshIndicator stub ───────────────────────────────────────────────── */

vi.mock("@/components/RefreshIndicator", () => ({
  RefreshIndicator: () => null,
}));

/* ── lib/date ────────────────────────────────────────────────────────────── */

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

function setupFailingFetch(errorMessage = "Network error") {
  mockFetch.mockResolvedValue(
    new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { "content-type": "application/json" },
    }),
  );
}

function setupSuccessfulFetch() {
  mockFetch.mockResolvedValue(
    new Response(JSON.stringify([]), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("FinanceExportPage history section — error fallback and retry button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupFinanceUser();
  });

  it("renders the history error container when the fetch fails", async () => {
    setupFailingFetch("Server error");
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByTestId("history-error")).toBeInTheDocument();
    });
  });

  it("renders the retry button inside the error container", async () => {
    setupFailingFetch("Server error");
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByTestId("history-retry-button")).toBeInTheDocument();
    });
    expect(screen.getByTestId("history-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("shows the error message text from the server response", async () => {
    setupFailingFetch("ໂຫຼດປະຫວັດບໍ່ສຳເລັດ");
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByTestId("history-error")).toBeInTheDocument();
    });
    expect(screen.getByTestId("history-error")).toHaveTextContent("ໂຫຼດປະຫວັດບໍ່ສຳເລັດ");
  });

  it("re-triggers a fetch when the retry button is clicked", async () => {
    setupFailingFetch("Server error");
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByTestId("history-retry-button")).toBeInTheDocument();
    });

    const callsBefore = mockFetch.mock.calls.length;
    fireEvent.click(screen.getByTestId("history-retry-button"));

    await waitFor(() => {
      expect(mockFetch.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it("does not render the history error container when the fetch succeeds", async () => {
    setupSuccessfulFetch();
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByTestId("export-history-card")).toBeInTheDocument();
    });

    expect(screen.queryByTestId("history-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("history-retry-button")).not.toBeInTheDocument();
  });

  it("does not render any finance content for unauthorised roles", async () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 2, fullName: "Regular", role: "EMPLOYEE" },
      isLoading: false,
    });
    setupSuccessfulFetch();
    render(<FinanceExportPage />);

    await waitFor(() => {
      expect(screen.getByText("ບໍ່ມີສິດເຂົ້າເຖິງ")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("history-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("history-retry-button")).not.toBeInTheDocument();
  });
});
