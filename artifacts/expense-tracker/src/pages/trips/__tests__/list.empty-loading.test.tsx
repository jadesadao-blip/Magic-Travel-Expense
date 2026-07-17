/**
 * Tests for the loading skeleton and empty-state illustration in TripsList.
 *
 * Covers:
 *  - Loading: skeleton placeholders render while isLoading=true and data is absent
 *  - Empty: the "no trips" illustration renders when the trips array is empty
 *
 * A regression in either could silently leave users staring at a blank list or
 * a spinner that never disappears.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before component import (vi.mock hoisting)
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
  useLocation: () => ["/trips", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getListTripsQueryKey: () => ["trips"],
  useListExternalTrips: () => ({ data: undefined }),
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
}));

const mockUseTrips = vi.fn();

vi.mock("@/hooks/useTrips", () => ({
  useTrips: (...args: unknown[]) => mockUseTrips(...args),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/constants/destinations", () => ({
  DESTINATION_LIST: [],
  localizeDestination: (destination: string) => destination,
  getFlagImageUrl: (code: string) => `/flags/${code}.png`,
}));

// ── UI primitive mocks ──────────────────────────────────────────────────────

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <span className={className}>{children}</span>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    variant,
    size,
    className,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    variant?: string;
    size?: string;
    className?: string;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled} data-variant={variant} data-size={size} className={className} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ui/textarea", () => ({
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div data-testid="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div>{children}</div> : null,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogAction: ({ children, onClick, disabled }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean }) => (
    <button onClick={onClick} disabled={disabled}>{children}</button>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <div onClick={onClick}>{children}</div>
  ),
  DropdownMenuSeparator: () => null,
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (v: string) => void;
  }) => (
    <select value={value ?? ""} onChange={(e) => onValueChange?.(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <option value="">{placeholder}</option>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <option value={value}>{children}</option>
  ),
}));

// ---------------------------------------------------------------------------
// Import subject under test (after all mocks are registered)
// ---------------------------------------------------------------------------

import TripsList from "../list";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderList() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripsList />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests: Loading state
// ---------------------------------------------------------------------------

describe("TripsList — loading state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders skeleton placeholders while isLoading=true and data is absent", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: true });
    renderList();
    const skeletons = screen.getAllByTestId("skeleton");
    expect(skeletons.length).toBeGreaterThan(0);
  });

  it("renders multiple skeleton cards (one per placeholder trip row)", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: true });
    renderList();
    const skeletons = screen.getAllByTestId("skeleton");
    expect(skeletons.length).toBeGreaterThanOrEqual(3);
  });

  it("does not render the empty-state illustration while loading", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: true });
    renderList();
    expect(screen.queryByText("ຍັງບໍ່ມີລາຍການ")).not.toBeInTheDocument();
  });

  it("does not render skeleton placeholders once data has loaded", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [],
        pagination: { total: 0, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });
    renderList();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests: Empty state
// ---------------------------------------------------------------------------

describe("TripsList — empty state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the empty-state heading when the trips array is empty", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [],
        pagination: { total: 0, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });
    renderList();
    expect(screen.getByText("ຍັງບໍ່ມີລາຍການ")).toBeInTheDocument();
  });

  it("renders the empty-state sub-text when the trips array is empty", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [],
        pagination: { total: 0, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });
    renderList();
    expect(screen.getByText(/ຍັງບໍ່ມີລາຍການໃນໝວດໝູ່ນີ້/)).toBeInTheDocument();
  });

  it("does not render the empty-state when trips are present", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [
          {
            id: 1,
            tripName: "Test Trip",
            startDate: "2026-01-15",
            endDate: "2026-01-20",
            status: "ACTIVE",
            destination: "ວຽງຈັນ",
            totalSpent: 0,
            totalBudget: 100_000,
            topCategory: null,
            hasOverBudget: false,
            noBillCount: 0,
            projectCode: null,
            ownerName: null,
            myRole: "OWNER",
          },
        ],
        pagination: { total: 1, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });
    renderList();
    expect(screen.queryByText("ຍັງບໍ່ມີລາຍການ")).not.toBeInTheDocument();
  });

  it("does not render skeleton placeholders in the empty state", () => {
    mockUseTrips.mockReturnValue({
      data: {
        data: [],
        pagination: { total: 0, page: 1, limit: 20, totalPages: 1 },
        filters: {},
      },
      isLoading: false,
    });
    renderList();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests: Error state
// ---------------------------------------------------------------------------

describe("TripsList — error state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders an error message when useTrips returns isError=true", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: vi.fn() });
    renderList();
    expect(screen.getByTestId("trips-error")).toBeInTheDocument();
  });

  it("renders the error heading text when the fetch fails", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: vi.fn() });
    renderList();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render skeleton placeholders on error", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: vi.fn() });
    renderList();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("does not render the empty-state illustration on error", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: vi.fn() });
    renderList();
    expect(screen.queryByText("ຍັງບໍ່ມີລາຍການ")).not.toBeInTheDocument();
  });

  it("renders a retry button in the error state", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: vi.fn() });
    renderList();
    expect(screen.getByTestId("trips-retry-button")).toBeInTheDocument();
  });

  it("calls refetch when the retry button is clicked", () => {
    const mockRefetch = vi.fn();
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: mockRefetch });
    renderList();
    fireEvent.click(screen.getByTestId("trips-retry-button"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("disables the retry button while isFetching is true", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-retry-button")).toBeDisabled();
  });

  it("shows a loading indicator on the retry button while isFetching is true", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      isFetching: true,
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-retry-button")).toHaveTextContent("ກຳລັງໂຫຼດ");
  });

  it("enables the retry button when isFetching is false", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-retry-button")).not.toBeDisabled();
  });

  it("error container has role=alert for accessibility", () => {
    mockUseTrips.mockReturnValue({ data: null, isLoading: false, isError: true, refetch: vi.fn() });
    renderList();
    expect(screen.getByTestId("trips-error")).toHaveAttribute("role", "alert");
  });
});

// ---------------------------------------------------------------------------
// Tests: Error classification — network vs server vs unknown
// ---------------------------------------------------------------------------

describe("TripsList — error classification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows connectivity hint when the fetch throws a TypeError (offline)", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: new TypeError("Failed to fetch"),
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-error-hint")).toHaveTextContent(
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່.",
    );
  });

  it("shows server error hint when the fetch returns a 500 status error", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: Object.assign(new Error("HTTP 500 Internal Server Error"), { status: 500 }),
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-error-hint")).toHaveTextContent(
      "ເຊີບເວີມີບັນຫາ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້.",
    );
  });

  it("shows server error hint when the fetch returns a 503 status error", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: Object.assign(new Error("HTTP 503 Service Unavailable"), { status: 503 }),
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-error-hint")).toHaveTextContent(
      "ເຊີບເວີມີບັນຫາ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້.",
    );
  });

  it("shows generic hint for non-network non-5xx errors (e.g. 404)", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: Object.assign(new Error("HTTP 404 Not Found"), { status: 404 }),
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-error-hint")).toHaveTextContent(
      "ເກີດຄວາມຜິດພາດໃນການດຶງຂໍ້ມູນການເດີນທາງ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ.",
    );
  });

  it("shows generic hint when no error object is provided", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: undefined,
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-error-hint")).toHaveTextContent(
      "ເກີດຄວາມຜິດພາດໃນການດຶງຂໍ້ມູນການເດີນທາງ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ.",
    );
  });

  it("retains the retry button regardless of error kind (network error)", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: new TypeError("Failed to fetch"),
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-retry-button")).toBeInTheDocument();
  });

  it("retains the retry button regardless of error kind (server error)", () => {
    mockUseTrips.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
      error: Object.assign(new Error("HTTP 500"), { status: 500 }),
      refetch: vi.fn(),
    });
    renderList();
    expect(screen.getByTestId("trips-retry-button")).toBeInTheDocument();
  });
});
