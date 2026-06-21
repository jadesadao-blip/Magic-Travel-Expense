/**
 * Unit tests for the error fallback + retry buttons on LevelsPage.
 * Tests the domestic tab error state.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

describe("LevelsPage — domestic tab error fallback and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders the error container when levels query returns isError=true", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    render(<LevelsPage />);
    expect(screen.getByTestId("levels-error")).toBeInTheDocument();
  });

  it("renders the retry button with correct text", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    render(<LevelsPage />);
    expect(screen.getByTestId("levels-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });
    render(<LevelsPage />);
    fireEvent.click(screen.getByTestId("levels-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text", () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    render(<LevelsPage />);
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render error container when query succeeds", () => {
    mockUseQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(<LevelsPage />);
    expect(screen.queryByTestId("levels-error")).not.toBeInTheDocument();
  });
});
