/**
 * Unit tests for the error fallback + retry button on the Dashboard page.
 *
 * When useGetDashboard returns isError=true (or data is undefined), the page must:
 *  - Render the error container (data-testid="dashboard-error")
 *  - Render a "ລອງໃໝ່" retry button (data-testid="dashboard-retry-button")
 *  - Call refetch() when the retry button is clicked
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── External dependency mocks ───────────────────────────────────────────── */

vi.mock("@clerk/clerk-react", () => ({
  useUser: () => ({ user: { imageUrl: null } }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined, isLoading: false, isError: false }),
}));

vi.mock("wouter", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useLocation: () => ["/", () => {}],
}));

vi.mock("recharts", () => ({
  BarChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Bar: () => null,
  XAxis: () => null,
  Tooltip: () => null,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PieChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Pie: () => null,
  Cell: () => null,
}));

vi.mock("@/components/CreateTripModal", () => ({
  default: () => null,
}));

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
}));

/* ── api-client-react mock ── */

const mockUseGetDashboard = vi.fn();
const mockUseGetCurrentUser = vi.fn();
const mockUseListTrips = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetDashboard: (...args: unknown[]) => mockUseGetDashboard(...args),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useListTrips: (...args: unknown[]) => mockUseListTrips(...args),
  getGetDashboardQueryKey: () => ["/api/dashboard"],
  getGetCurrentUserQueryKey: () => ["/api/me"],
  getListTripsQueryKey: () => ["/api/trips"],
  customFetch: () => Promise.resolve(undefined),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: Dashboard } = await import("../dashboard");

/* ── Helpers ──────────────────────────────────────────────────────────────── */

function setupErrorState(mockRefetch = vi.fn()) {
  mockUseGetDashboard.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: true,
    isFetching: false,
    refetch: mockRefetch,
  });
  mockUseGetCurrentUser.mockReturnValue({
    data: { fullName: "Test User", role: "EMPLOYEE", department: "IT", avatarUrl: null },
  });
  mockUseListTrips.mockReturnValue({
    data: { data: [] },
    isLoading: false,
  });
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("Dashboard — error fallback and retry button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the error container when useGetDashboard returns isError=true", () => {
    setupErrorState();
    render(<Dashboard />);
    expect(screen.getByTestId("dashboard-error")).toBeInTheDocument();
  });

  it("renders the retry button in error state", () => {
    setupErrorState();
    render(<Dashboard />);
    expect(screen.getByTestId("dashboard-retry-button")).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when the retry button is clicked", () => {
    const mockRefetch = vi.fn();
    setupErrorState(mockRefetch);
    render(<Dashboard />);
    fireEvent.click(screen.getByTestId("dashboard-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows the error heading text in error state", () => {
    setupErrorState();
    render(<Dashboard />);
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ໄດ້")).toBeInTheDocument();
  });

  it("shows the error sub-text in error state", () => {
    setupErrorState();
    render(<Dashboard />);
    expect(screen.getByText("ກະລຸນາກວດສອບການເຊື່ອມຕໍ່ ຫຼື ລອງໃໝ່")).toBeInTheDocument();
  });

  it("does not render the error container when the dashboard query succeeds", () => {
    mockUseGetDashboard.mockReturnValue({
      data: {
        activeTrips: 0,
        tripsWithOverBudget: 0,
        statusBreakdown: [],
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mockUseGetCurrentUser.mockReturnValue({
      data: { fullName: "Test User", role: "EMPLOYEE", department: "IT", avatarUrl: null },
    });
    mockUseListTrips.mockReturnValue({
      data: { data: [] },
      isLoading: false,
    });

    render(<Dashboard />);

    expect(screen.queryByTestId("dashboard-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-retry-button")).not.toBeInTheDocument();
  });

  it("error container has role=alert for accessibility", () => {
    setupErrorState();
    render(<Dashboard />);
    expect(screen.getByTestId("dashboard-error")).toHaveAttribute("role", "alert");
  });

  it("disables the retry button while a refetch is in progress", () => {
    mockUseGetDashboard.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    mockUseGetCurrentUser.mockReturnValue({
      data: { fullName: "Test User", role: "EMPLOYEE", department: "IT", avatarUrl: null },
    });
    mockUseListTrips.mockReturnValue({ data: { data: [] }, isLoading: false });

    render(<Dashboard />);

    expect(screen.getByTestId("dashboard-retry-button")).toBeDisabled();
  });

  it("shows the loading label on the retry button while a refetch is in progress", () => {
    mockUseGetDashboard.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    mockUseGetCurrentUser.mockReturnValue({
      data: { fullName: "Test User", role: "EMPLOYEE", department: "IT", avatarUrl: null },
    });
    mockUseListTrips.mockReturnValue({ data: { data: [] }, isLoading: false });

    render(<Dashboard />);

    expect(screen.getByTestId("dashboard-retry-button")).toHaveTextContent("ກຳລັງໂຫຼດ");
  });

  it("enables the retry button when no refetch is in progress", () => {
    setupErrorState();
    render(<Dashboard />);
    expect(screen.getByTestId("dashboard-retry-button")).not.toBeDisabled();
  });

  it("renders the error container when summary data is undefined even without isError", () => {
    mockUseGetDashboard.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mockUseGetCurrentUser.mockReturnValue({
      data: { fullName: "Test User", role: "EMPLOYEE", department: "IT", avatarUrl: null },
    });
    mockUseListTrips.mockReturnValue({
      data: { data: [] },
      isLoading: false,
    });

    render(<Dashboard />);

    expect(screen.getByTestId("dashboard-error")).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-retry-button")).toBeInTheDocument();
  });
});
