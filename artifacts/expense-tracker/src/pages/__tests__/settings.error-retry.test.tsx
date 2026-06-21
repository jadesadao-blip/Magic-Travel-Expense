/**
 * Unit tests for the error fallback + retry button on SettingsPage.
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("wouter", () => ({
  useLocation: () => ["/settings", vi.fn()],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}));

const mockUseGetCurrentUser = vi.fn();
const mockUseUpdateCurrentUser = vi.fn();
const mockUseRequestUploadUrl = vi.fn();
const mockRefetch = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useUpdateCurrentUser: (...args: unknown[]) => mockUseUpdateCurrentUser(...args),
  useRequestUploadUrl: (...args: unknown[]) => mockUseRequestUploadUrl(...args),
  getGetCurrentUserQueryKey: () => ["/api/me"],
}));

vi.mock("@clerk/clerk-react", () => ({
  useUser: () => ({ user: { passwordEnabled: false, imageUrl: null } }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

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

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock("@/components/ui/separator", () => ({
  Separator: () => <hr />,
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: () => <span />,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const { default: SettingsPage } = await import("../settings");

function setupMutations() {
  mockUseUpdateCurrentUser.mockReturnValue({ mutateAsync: vi.fn() });
  mockUseRequestUploadUrl.mockReturnValue({ mutateAsync: vi.fn() });
}

describe("SettingsPage — error fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMutations();
  });

  it("renders the error container when useGetCurrentUser returns isError=true", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
    });
    render(<SettingsPage />);
    expect(screen.getByTestId("settings-error")).toBeInTheDocument();
  });

  it("shows Lao error heading text", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
    });
    render(<SettingsPage />);
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("renders the retry button", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    render(<SettingsPage />);
    expect(screen.getByTestId("settings-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when retry button is clicked", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: mockRefetch,
    });
    render(<SettingsPage />);
    fireEvent.click(screen.getByTestId("settings-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("disables the retry button while a refetch is in progress", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    render(<SettingsPage />);
    expect(screen.getByTestId("settings-retry-button")).toBeDisabled();
  });

  it("shows the loading label on the retry button while a refetch is in progress", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    render(<SettingsPage />);
    expect(screen.getByTestId("settings-retry-button")).toHaveTextContent("ກຳລັງໂຫຼດ");
  });

  it("enables the retry button when no refetch is in progress", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: vi.fn(),
    });
    render(<SettingsPage />);
    expect(screen.getByTestId("settings-retry-button")).not.toBeDisabled();
  });

  it("does not render the error container when data loads successfully", () => {
    mockUseGetCurrentUser.mockReturnValue({
      data: {
        id: 1,
        fullName: "Test User",
        role: "EMPLOYEE",
        email: "test@example.com",
        department: null,
        gender: "UNSPECIFIED",
        languagePreference: "lo",
        avatarUrl: null,
        employeeCode: null,
        phone: null,
      },
      isLoading: false,
      isError: false,
    });
    render(<SettingsPage />);
    expect(screen.queryByTestId("settings-error")).not.toBeInTheDocument();
  });
});
