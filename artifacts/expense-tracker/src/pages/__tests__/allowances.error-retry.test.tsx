/**
 * Unit tests for the error fallback + retry on AllowancesPage.
 * Tests both DomesticTab and OverseasTab error states.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/allowances", vi.fn()],
}));

const mockUseQuery = vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const mockUseGetCurrentUser = vi.fn();
vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
}));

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

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const { default: AllowancesPage } = await import("../admin/allowances");

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin", role: "ADMIN" },
    isLoading: false,
  });
}

function makeAllowancesImpl({
  domesticError = false,
  overseasError = false,
  domesticRefetch = vi.fn(),
  overseasRefetch = vi.fn(),
} = {}) {
  return (opts: { queryKey: unknown[] }) => {
    const key = opts?.queryKey?.[0] as string;
    if (key === "overseas-allowances") {
      return { data: [], isLoading: false, isError: overseasError, refetch: overseasRefetch };
    }
    return { data: [], isLoading: false, isError: domesticError, refetch: domesticRefetch };
  };
}

describe("AllowancesPage — DomesticTab error fallback and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders the domestic error container when query returns isError=true", () => {
    const mockRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeAllowancesImpl({ domesticError: true, domesticRefetch: mockRefetch }));
    render(<AllowancesPage />);
    expect(screen.getByTestId("allowances-domestic-error")).toBeInTheDocument();
  });

  it("renders the domestic retry button with correct text", () => {
    mockUseQuery.mockImplementation(makeAllowancesImpl({ domesticError: true }));
    render(<AllowancesPage />);
    expect(screen.getByTestId("allowances-domestic-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls domestic refetch when domestic retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeAllowancesImpl({ domesticError: true, domesticRefetch: mockRefetch }));
    render(<AllowancesPage />);
    fireEvent.click(screen.getByTestId("allowances-domestic-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text for domestic error", () => {
    mockUseQuery.mockImplementation(makeAllowancesImpl({ domesticError: true }));
    render(<AllowancesPage />);
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render domestic error when query succeeds", () => {
    mockUseQuery.mockImplementation(makeAllowancesImpl({ domesticError: false }));
    render(<AllowancesPage />);
    expect(screen.queryByTestId("allowances-domestic-error")).not.toBeInTheDocument();
  });
});

describe("AllowancesPage — OverseasTab error fallback and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders the overseas error container when overseas query returns isError=true", () => {
    const mockOverseasRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeAllowancesImpl({ overseasError: true, overseasRefetch: mockOverseasRefetch }));

    const { getByText, getByTestId } = render(<AllowancesPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ (USD)"));

    expect(getByTestId("allowances-overseas-error")).toBeInTheDocument();
  });

  it("renders the overseas retry button with correct text", () => {
    mockUseQuery.mockImplementation(makeAllowancesImpl({ overseasError: true }));

    const { getByText, getByTestId } = render(<AllowancesPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ (USD)"));

    expect(getByTestId("allowances-overseas-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls overseas refetch when overseas retry button is clicked", () => {
    const mockOverseasRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeAllowancesImpl({ overseasError: true, overseasRefetch: mockOverseasRefetch }));

    const { getByText, getByTestId } = render(<AllowancesPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ (USD)"));
    fireEvent.click(getByTestId("allowances-overseas-retry-button"));

    expect(mockOverseasRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text for overseas error", () => {
    mockUseQuery.mockImplementation(makeAllowancesImpl({ overseasError: true }));

    const { getByText } = render(<AllowancesPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ (USD)"));

    expect(getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render overseas error when overseas query succeeds", () => {
    mockUseQuery.mockImplementation(makeAllowancesImpl({ overseasError: false }));

    const { getByText, queryByTestId } = render(<AllowancesPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ (USD)"));

    expect(queryByTestId("allowances-overseas-error")).not.toBeInTheDocument();
  });
});
