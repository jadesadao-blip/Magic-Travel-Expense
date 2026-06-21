/**
 * Tests for the error state in PerDiemSection.
 *
 * Covers:
 *  - Renders a visible inline error message when useGetTripPerDiem returns isError=true
 *  - Does not render the per-diem data section on error
 *  - Does not render skeleton placeholders on error
 *  - Renders the section heading even on error
 *  - Renders a retry button that calls refetch when clicked
 *
 * A regression here would silently leave users with a blank per-diem section
 * when the data fetch fails.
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

const mockUseGetTripPerDiem = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: (...args: unknown[]) => mockUseGetTripPerDiem(...args),
  getGetTripPerDiemQueryKey: (id: number) => ["tripPerDiem", id],
  useGeneratePerDiem: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePatchPerDiemRecord: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    variables: undefined,
  }),
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    variant,
    className,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    variant?: string;
    className?: string;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled} data-variant={variant} className={className} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock("date-fns", () => ({
  format: (_d: Date, fmt: string) => fmt,
  parseISO: (s: string) => new Date(s),
}));

// ---------------------------------------------------------------------------
// Import subject under test (after all mocks are registered)
// ---------------------------------------------------------------------------

import PerDiemSection from "../PerDiemSection";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderSection(tripId = 42) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PerDiemSection tripId={tripId} />
    </QueryClientProvider>,
  );
}

const baseOk = {
  data: undefined,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PerDiemSection — error state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders a visible error container when isError=true", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.getByTestId("per-diem-error")).toBeInTheDocument();
  });

  it("renders the section heading on error", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.getByText("Per Diem")).toBeInTheDocument();
  });

  it("renders the Lao error message text on error", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນ per diem ບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render the per-diem-section data container on error", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.queryByTestId("per-diem-section")).not.toBeInTheDocument();
  });

  it("does not render skeleton placeholders on error", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("renders a retry button in the error fallback", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.getByTestId("per-diem-retry-button")).toBeInTheDocument();
  });

  it("retry button label is ລອງໃໝ່", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true });
    renderSection();
    expect(screen.getByTestId("per-diem-retry-button")).toHaveTextContent("ລອງໃໝ່");
  });

  it("calls refetch when the retry button is clicked", () => {
    const refetch = vi.fn().mockResolvedValue(undefined);
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isError: true, refetch });
    renderSection();
    fireEvent.click(screen.getByTestId("per-diem-retry-button"));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe("PerDiemSection — loading state (regression guard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders skeleton placeholder while isLoading=true, not the error fallback", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isLoading: true });
    renderSection();
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("per-diem-error")).not.toBeInTheDocument();
  });

  it("does not render the retry button while loading", () => {
    mockUseGetTripPerDiem.mockReturnValue({ ...baseOk, isLoading: true });
    renderSection();
    expect(screen.queryByTestId("per-diem-retry-button")).not.toBeInTheDocument();
  });
});
