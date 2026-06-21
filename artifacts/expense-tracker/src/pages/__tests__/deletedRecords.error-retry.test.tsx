/**
 * Unit tests for the error fallback + retry buttons on DeletedRecordsPage.
 * Tests both the trips tab and the expenses tab error states.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/deleted-records", vi.fn()],
}));

const mockUseQuery = vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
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

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const { default: DeletedRecordsPage } = await import("../admin/deletedRecords");

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin", role: "ADMIN" },
    isLoading: false,
  });
}

describe("DeletedRecordsPage — trips tab error fallback and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders the trips error container when tripsQuery returns isError=true", () => {
    mockUseQuery
      .mockReturnValueOnce({
        data: undefined,
        isLoading: false,
        isError: true,
        refetch: vi.fn(),
      })
      .mockReturnValue({
        data: [],
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });
    render(<DeletedRecordsPage />);
    expect(screen.getByTestId("deleted-trips-error")).toBeInTheDocument();
  });

  it("renders the trips retry button with correct text", () => {
    mockUseQuery
      .mockReturnValueOnce({
        data: undefined,
        isLoading: false,
        isError: true,
        refetch: vi.fn(),
      })
      .mockReturnValue({
        data: [],
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });
    render(<DeletedRecordsPage />);
    expect(screen.getByTestId("deleted-trips-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls trips refetch when trips retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseQuery
      .mockReturnValueOnce({
        data: undefined,
        isLoading: false,
        isError: true,
        refetch: mockRefetch,
      })
      .mockReturnValue({
        data: [],
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });
    render(<DeletedRecordsPage />);
    fireEvent.click(screen.getByTestId("deleted-trips-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text for trips error", () => {
    mockUseQuery
      .mockReturnValueOnce({
        data: undefined,
        isLoading: false,
        isError: true,
        refetch: vi.fn(),
      })
      .mockReturnValue({
        data: [],
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });
    render(<DeletedRecordsPage />);
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render trips error container when query succeeds", () => {
    mockUseQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(<DeletedRecordsPage />);
    expect(screen.queryByTestId("deleted-trips-error")).not.toBeInTheDocument();
  });
});
