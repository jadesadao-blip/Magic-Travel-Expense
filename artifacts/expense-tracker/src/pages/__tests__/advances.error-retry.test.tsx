/**
 * Unit tests for the error fallback + retry button on AdvancesPage.
 *
 * When useQuery returns isError=true, the page must:
 *  - Render the error container (data-testid="advances-error")
 *  - Render a "ລອງໃໝ່" retry button (data-testid="advances-retry-button")
 *  - Call refetch() when the retry button is clicked
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useLastRefreshed: () => ({ isFetching: false, secondsAgo: 0 }),
}));

/* ── RefreshIndicator ────────────────────────────────────────────────────── */

vi.mock("@/components/RefreshIndicator", () => ({
  RefreshIndicator: () => null,
}));

/* ── UI primitives ───────────────────────────────────────────────────────── */

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { children?: React.ReactNode }) => (
    <button onClick={onClick} disabled={disabled} {...props}>
      {children}
    </button>
  ),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: AdvancesPage } = await import("../advances");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin User", role: "ADMIN" },
    isLoading: false,
  });
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("AdvancesPage — error fallback and retry button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders the error container when useQuery returns isError=true", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<AdvancesPage />);

    expect(screen.getByTestId("advances-error")).toBeInTheDocument();
  });

  it("renders the retry button when in error state", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<AdvancesPage />);

    expect(screen.getByTestId("advances-retry-button")).toBeInTheDocument();
    expect(screen.getByTestId("advances-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when the retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: mockRefetch,
    });

    render(<AdvancesPage />);

    fireEvent.click(screen.getByTestId("advances-retry-button"));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows the error heading text in error state", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<AdvancesPage />);

    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render the error container when the query succeeds", () => {
    mockUseQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });

    render(<AdvancesPage />);

    expect(screen.queryByTestId("advances-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("advances-retry-button")).not.toBeInTheDocument();
  });
});
