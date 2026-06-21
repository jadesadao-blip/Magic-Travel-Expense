/**
 * Unit tests for the expenses tab error fallback + retry on DeletedRecordsPage.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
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

function makeDeletedImpl({
  tripsError = false,
  expensesError = false,
  tripsRefetch = vi.fn(),
  expensesRefetch = vi.fn(),
} = {}) {
  return (opts: { queryKey: unknown[] }) => {
    const key = opts?.queryKey?.[0] as string;
    if (key?.includes("expenses")) {
      return { data: undefined, isLoading: false, isError: expensesError, refetch: expensesRefetch };
    }
    return { data: [], isLoading: false, isError: tripsError, refetch: tripsRefetch };
  };
}

describe("DeletedRecordsPage — expenses tab error fallback and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
  });

  it("renders the expenses error container when expensesQuery returns isError=true", () => {
    const mockExpensesRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeDeletedImpl({ expensesError: true, expensesRefetch: mockExpensesRefetch }));

    const { getByText, getByTestId } = render(<DeletedRecordsPage />);
    fireEvent.click(getByText("ລາຍຈ່າຍ"));

    expect(getByTestId("deleted-expenses-error")).toBeInTheDocument();
  });

  it("renders the expenses retry button with correct text", () => {
    mockUseQuery.mockImplementation(makeDeletedImpl({ expensesError: true }));

    const { getByText, getByTestId } = render(<DeletedRecordsPage />);
    fireEvent.click(getByText("ລາຍຈ່າຍ"));

    expect(getByTestId("deleted-expenses-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls expenses refetch when expenses retry button is clicked", () => {
    const mockExpensesRefetch = vi.fn();
    mockUseQuery.mockImplementation(makeDeletedImpl({ expensesError: true, expensesRefetch: mockExpensesRefetch }));

    const { getByText, getByTestId } = render(<DeletedRecordsPage />);
    fireEvent.click(getByText("ລາຍຈ່າຍ"));
    fireEvent.click(getByTestId("deleted-expenses-retry-button"));

    expect(mockExpensesRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text for expenses error", () => {
    mockUseQuery.mockImplementation(makeDeletedImpl({ expensesError: true }));

    const { getByText } = render(<DeletedRecordsPage />);
    fireEvent.click(getByText("ລາຍຈ່າຍ"));

    expect(getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render expenses error when expenses query succeeds", () => {
    mockUseQuery.mockImplementation(makeDeletedImpl({ expensesError: false }));

    const { getByText, queryByTestId } = render(<DeletedRecordsPage />);
    fireEvent.click(getByText("ລາຍຈ່າຍ"));

    expect(queryByTestId("deleted-expenses-error")).not.toBeInTheDocument();
  });
});
