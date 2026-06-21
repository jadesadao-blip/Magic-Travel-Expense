/**
 * Unit tests for the error fallback + retry button on ApprovalsPage.
 *
 * When useListTrips returns isError=true, the page must:
 *  - Render the error container (data-testid="approvals-error")
 *  - Render a "ລອງໃໝ່" retry button (data-testid="approvals-retry-button")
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
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

const mockUseListTrips = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useListTrips: (...args: unknown[]) => mockUseListTrips(...args),
  getListTripsQueryKey: () => ["/api/trips"],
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

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: ({ className }: { className?: string }) => <div className={className} />,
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

const { default: ApprovalsPage } = await import("../approvals");

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("ApprovalsPage — error fallback and retry button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the error container when useListTrips returns isError=true", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByTestId("approvals-error")).toBeInTheDocument();
  });

  it("renders the retry button when in error state", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByTestId("approvals-retry-button")).toBeInTheDocument();
    expect(screen.getByTestId("approvals-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when the retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: mockRefetch,
    });

    render(<ApprovalsPage />);

    fireEvent.click(screen.getByTestId("approvals-retry-button"));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows the error heading text in error state", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("disables the retry button while a refetch is in progress", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: true,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByTestId("approvals-retry-button")).toBeDisabled();
  });

  it("shows the loading label on the retry button while a refetch is in progress", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: true,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByTestId("approvals-retry-button")).toHaveTextContent("ກຳລັງໂຫຼດ");
  });

  it("enables the retry button when no refetch is in progress", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByTestId("approvals-retry-button")).not.toBeDisabled();
  });

  it("error container has role=alert for accessibility", () => {
    mockUseListTrips.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      dataUpdatedAt: 0,
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.getByTestId("approvals-error")).toHaveAttribute("role", "alert");
  });

  it("does not render the error container when the query succeeds", () => {
    mockUseListTrips.mockReturnValue({
      data: { data: [] },
      isLoading: false,
      isError: false,
      isFetching: false,
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });

    render(<ApprovalsPage />);

    expect(screen.queryByTestId("approvals-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("approvals-retry-button")).not.toBeInTheDocument();
  });
});
