/**
 * Unit tests for the error fallback + retry button on CategoriesPage.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/categories", vi.fn()],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const mockUseGetCurrentUser = vi.fn();
const mockUseListMasterCategoriesAdmin = vi.fn();
const mockUseCreateMasterCategory = vi.fn();
const mockUseUpdateMasterCategory = vi.fn();
const mockUseDeleteMasterCategory = vi.fn();
const mockUseArchiveMasterCategory = vi.fn();
const mockUseRestoreMasterCategory = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useListMasterCategoriesAdmin: (...args: unknown[]) => mockUseListMasterCategoriesAdmin(...args),
  useCreateMasterCategory: (...args: unknown[]) => mockUseCreateMasterCategory(...args),
  useUpdateMasterCategory: (...args: unknown[]) => mockUseUpdateMasterCategory(...args),
  useDeleteMasterCategory: (...args: unknown[]) => mockUseDeleteMasterCategory(...args),
  useArchiveMasterCategory: (...args: unknown[]) => mockUseArchiveMasterCategory(...args),
  useRestoreMasterCategory: (...args: unknown[]) => mockUseRestoreMasterCategory(...args),
  getListMasterCategoriesQueryKey: () => ["/api/master-categories"],
  getListMasterCategoriesAdminQueryKey: () => ["/api/admin/master-categories"],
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

function setupMutations() {
  const mutFn = { mutate: vi.fn(), isPending: false };
  mockUseCreateMasterCategory.mockReturnValue(mutFn);
  mockUseUpdateMasterCategory.mockReturnValue(mutFn);
  mockUseDeleteMasterCategory.mockReturnValue(mutFn);
  mockUseArchiveMasterCategory.mockReturnValue(mutFn);
  mockUseRestoreMasterCategory.mockReturnValue(mutFn);
}

const { default: CategoriesPage } = await import("../admin/categories");

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin", role: "ADMIN" },
    isLoading: false,
  });
}

describe("CategoriesPage — error fallback and retry button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdminUser();
    setupMutations();
  });

  it("renders the error container when query returns isError=true", () => {
    const mockRefetch = vi.fn();
    mockUseListMasterCategoriesAdmin.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });
    render(<CategoriesPage />);
    expect(screen.getByTestId("categories-error")).toBeInTheDocument();
  });

  it("renders the retry button with correct text", () => {
    mockUseListMasterCategoriesAdmin.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    render(<CategoriesPage />);
    expect(screen.getByTestId("categories-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseListMasterCategoriesAdmin.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });
    render(<CategoriesPage />);
    fireEvent.click(screen.getByTestId("categories-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows Lao error heading text", () => {
    mockUseListMasterCategoriesAdmin.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    render(<CategoriesPage />);
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render error container when query succeeds", () => {
    mockUseListMasterCategoriesAdmin.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    render(<CategoriesPage />);
    expect(screen.queryByTestId("categories-error")).not.toBeInTheDocument();
  });
});
