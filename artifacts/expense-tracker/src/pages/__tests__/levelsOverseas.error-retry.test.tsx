/**
 * Unit tests for the overseas tab error fallback + retry on LevelsPage.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/levels", vi.fn()],
}));

const mockUseQuery = vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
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
  CardHeader: ({ children, className }: { children: React.ReactNode; className?: string }) => (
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

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const { default: LevelsPage } = await import("../admin/levels");

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin", role: "ADMIN" },
    isLoading: false,
  });
}

function makeLevelsImpl({
  domesticError = false,
  overseasError = false,
  overseasRefetch = vi.fn(),
  domesticRefetch = vi.fn(),
} = {}) {
  return (opts: { queryKey: unknown[] }) => {
    const key = opts?.queryKey?.[0];
    if (key === "/api/admin/per-diem-rates") {
      return { data: undefined, isLoading: false, isError: overseasError, refetch: overseasRefetch };
    }
    return { data: [], isLoading: false, isError: domesticError, refetch: domesticRefetch };
  };
}

describe("LevelsPage — overseas tab error fallback and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders overseas rates error container when overseas query returns isError=true", () => {
    const mockOverseasRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeLevelsImpl({ overseasError: true, overseasRefetch: mockOverseasRefetch }));

    const { getByText, getByTestId } = render(<LevelsPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ"));

    expect(getByTestId("overseas-rates-error")).toBeInTheDocument();
  });

  it("renders overseas retry button with correct text", () => {
    mockUseQuery.mockImplementation(makeLevelsImpl({ overseasError: true }));

    const { getByText, getByTestId } = render(<LevelsPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ"));

    expect(getByTestId("overseas-rates-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls overseas refetch when overseas retry button is clicked", () => {
    const mockOverseasRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeLevelsImpl({ overseasError: true, overseasRefetch: mockOverseasRefetch }));

    const { getByText, getByTestId } = render(<LevelsPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ"));
    fireEvent.click(getByTestId("overseas-rates-retry-button"));

    expect(mockOverseasRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text for overseas error", () => {
    mockUseQuery.mockImplementation(makeLevelsImpl({ overseasError: true }));

    const { getByText } = render(<LevelsPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ"));

    expect(getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render overseas error when overseas query succeeds", () => {
    mockUseQuery.mockImplementation(makeLevelsImpl({ overseasError: false }));

    const { getByText, queryByTestId } = render(<LevelsPage />);
    fireEvent.click(getByText("ຕ່າງປະເທດ"));

    expect(queryByTestId("overseas-rates-error")).not.toBeInTheDocument();
  });
});
