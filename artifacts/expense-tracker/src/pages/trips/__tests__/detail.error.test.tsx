/**
 * Tests for the error state on the TripDetail page.
 *
 * Covers:
 *  - Trip fetch error: renders a visible error fallback when useGetTrip returns isError=true
 *  - Timeline fetch error: renders a visible error fallback when useGetTripTimeline returns isError=true
 *  - Error state does not render skeleton placeholders
 *
 * A regression here could silently leave users on a blank or partially-rendered
 * trip detail page when data fails to load.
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
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42", vi.fn()],
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

const mockUseGetTrip = vi.fn();
const mockUseGetTripTimeline = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  customFetch: vi.fn(async () => ({})),
  ApiError: class ApiError extends Error {},
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: (...args: unknown[]) => mockUseGetTripTimeline(...args),
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useGetTripCollaborators: () => ({
    data: [],
    refetch: vi.fn(),
    isFetching: false,
    dataUpdatedAt: 0,
  }),
  useAddTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useSearchUsers: () => ({ data: [] }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["tripTimeline", id],
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getGetTripCollaboratorsQueryKey: (id: number) => ["collaborators", id],
  getListTripsQueryKey: () => ["trips"],
  getGetDashboardQueryKey: () => ["dashboard"],
  getSearchUsersQueryKey: (q: string) => ["searchUsers", q],
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQueryClient: () => ({ invalidateQueries: vi.fn() }),
    useQuery: () => ({ data: undefined, isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
  };
});

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useRefetchIndicator: () => false,
  useLastRefreshed: () => null,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/lib/date", () => ({
  parseLocalDate: (s: string) => new Date(s),
}));

vi.mock("@/lib/utils", () => ({
  categoryLabel: (name: string) => name,
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => path,
}));

vi.mock("@/constants/destinations", () => ({
  DESTINATION_LIST: [],
  localizeDestination: (destination: string) => destination,
}));

vi.mock("date-fns", () => ({
  format: (d: Date, fmt: string) => fmt,
}));

// ── Custom component mocks ───────────────────────────────────────────────────

vi.mock("@/components/RefreshIndicator", () => ({
  RefreshIndicator: () => null,
}));

vi.mock("@/components/ExpenseEntryModal", () => ({
  default: () => null,
}));

vi.mock("@/components/TripLedgerCard", () => ({
  default: () => null,
}));

vi.mock("@/components/EditExpenseModal", () => ({
  default: () => null,
}));

vi.mock("@/components/ExchangeLogCard", () => ({
  default: () => null,
}));

vi.mock("@/components/AdvanceCashDisbursementsCard", () => ({
  default: () => null,
}));

vi.mock("@/components/BalanceDirectionBanner", () => ({
  BalanceDirectionBanner: () => null,
}));

vi.mock("@/components/PerDiemSection", () => ({
  default: () => null,
}));

// ── UI primitive mocks ───────────────────────────────────────────────────────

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
  AlertDialogAction: ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => <button onClick={onClick} disabled={disabled}>{children}</button>,
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
  }) => <div onClick={onClick}>{children}</div>,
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

vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// ---------------------------------------------------------------------------
// Import subject under test (after all mocks are registered)
// ---------------------------------------------------------------------------

import TripDetail from "../detail";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderDetail() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripDetail />
    </QueryClientProvider>,
  );
}

const baseTimelineOk = {
  data: [],
  isLoading: false,
  isError: false,
  isFetching: false,
  dataUpdatedAt: 0,
  refetch: vi.fn(),
};

const baseTripOk = {
  data: undefined,
  isLoading: false,
  isError: false,
  isFetching: false,
  dataUpdatedAt: 0,
  refetch: vi.fn(),
};

// ---------------------------------------------------------------------------
// Tests: Error state — trip fetch fails
// ---------------------------------------------------------------------------

describe("TripDetail — trip fetch error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the error fallback element when useGetTrip returns isError=true", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-error")).toBeInTheDocument();
  });

  it("renders the error heading text when the trip fetch fails", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render skeleton placeholders when the trip fetch errors", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("renders a retry button in the error fallback when the trip fetch fails", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-retry-button")).toBeInTheDocument();
  });

  it("calls refetch on both queries when the retry button is clicked after trip fetch error", () => {
    const refetchTrip = vi.fn().mockResolvedValue(undefined);
    const refetchTimeline = vi.fn().mockResolvedValue(undefined);
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true, refetch: refetchTrip });
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, refetch: refetchTimeline });
    renderDetail();
    fireEvent.click(screen.getByTestId("trip-detail-retry-button"));
    expect(refetchTrip).toHaveBeenCalledTimes(1);
    expect(refetchTimeline).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Tests: Error state — timeline fetch fails
// ---------------------------------------------------------------------------

describe("TripDetail — timeline fetch error", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the error fallback element when useGetTripTimeline returns isError=true", () => {
    mockUseGetTrip.mockReturnValue(baseTripOk);
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, isError: true });
    renderDetail();
    expect(screen.getByTestId("trip-detail-error")).toBeInTheDocument();
  });

  it("renders the error heading text when the timeline fetch fails", () => {
    mockUseGetTrip.mockReturnValue(baseTripOk);
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, isError: true });
    renderDetail();
    expect(screen.getByText("ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ")).toBeInTheDocument();
  });

  it("does not render skeleton placeholders when the timeline fetch errors", () => {
    mockUseGetTrip.mockReturnValue(baseTripOk);
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, isError: true });
    renderDetail();
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("renders a retry button in the error fallback when the timeline fetch fails", () => {
    mockUseGetTrip.mockReturnValue(baseTripOk);
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, isError: true });
    renderDetail();
    expect(screen.getByTestId("trip-detail-retry-button")).toBeInTheDocument();
  });

  it("calls refetch on both queries when the retry button is clicked after timeline fetch error", () => {
    const refetchTrip = vi.fn().mockResolvedValue(undefined);
    const refetchTimeline = vi.fn().mockResolvedValue(undefined);
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, refetch: refetchTrip });
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, isError: true, refetch: refetchTimeline });
    renderDetail();
    fireEvent.click(screen.getByTestId("trip-detail-retry-button"));
    expect(refetchTrip).toHaveBeenCalledTimes(1);
    expect(refetchTimeline).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Tests: Loading state is unaffected by this change
// ---------------------------------------------------------------------------

describe("TripDetail — loading state (regression guard)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders skeleton placeholders while isLoading=true, not the error fallback", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isLoading: true });
    mockUseGetTripTimeline.mockReturnValue({ ...baseTimelineOk, isLoading: true });
    renderDetail();
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("trip-detail-error")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests: Error classification — network vs server vs unknown
// ---------------------------------------------------------------------------

describe("TripDetail — error classification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows connectivity hint when the trip fetch throws a TypeError (offline)", () => {
    mockUseGetTrip.mockReturnValue({
      ...baseTripOk,
      isError: true,
      error: new TypeError("Failed to fetch"),
    });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-error-hint")).toHaveTextContent(
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່.",
    );
  });

  it("shows connectivity hint when the timeline fetch throws a TypeError (offline)", () => {
    mockUseGetTrip.mockReturnValue(baseTripOk);
    mockUseGetTripTimeline.mockReturnValue({
      ...baseTimelineOk,
      isError: true,
      error: new TypeError("Network request failed"),
    });
    renderDetail();
    expect(screen.getByTestId("trip-detail-error-hint")).toHaveTextContent(
      "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່.",
    );
  });

  it("shows server error hint when the trip fetch returns a 500 status error", () => {
    mockUseGetTrip.mockReturnValue({
      ...baseTripOk,
      isError: true,
      error: Object.assign(new Error("HTTP 500 Internal Server Error"), { status: 500 }),
    });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-error-hint")).toHaveTextContent(
      "ເຊີບເວີມີບັນຫາ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້.",
    );
  });

  it("shows server error hint when the timeline fetch returns a 503 status error", () => {
    mockUseGetTrip.mockReturnValue(baseTripOk);
    mockUseGetTripTimeline.mockReturnValue({
      ...baseTimelineOk,
      isError: true,
      error: Object.assign(new Error("HTTP 503 Service Unavailable"), { status: 503 }),
    });
    renderDetail();
    expect(screen.getByTestId("trip-detail-error-hint")).toHaveTextContent(
      "ເຊີບເວີມີບັນຫາ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້.",
    );
  });

  it("shows generic hint for non-network non-5xx errors (e.g. 404)", () => {
    mockUseGetTrip.mockReturnValue({
      ...baseTripOk,
      isError: true,
      error: Object.assign(new Error("HTTP 404 Not Found"), { status: 404 }),
    });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-error-hint")).toHaveTextContent(
      "ເກີດຄວາມຜິດພາດໃນການດຶງຂໍ້ມູນການເດີນທາງ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ.",
    );
  });

  it("shows generic hint when no error object is provided (isError=true, error=undefined)", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-error-hint")).toHaveTextContent(
      "ເກີດຄວາມຜິດພາດໃນການດຶງຂໍ້ມູນການເດີນທາງ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ.",
    );
  });

  it("retains the retry button regardless of error kind (network error)", () => {
    mockUseGetTrip.mockReturnValue({
      ...baseTripOk,
      isError: true,
      error: new TypeError("Failed to fetch"),
    });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-retry-button")).toBeInTheDocument();
  });

  it("retains the retry button regardless of error kind (server error)", () => {
    mockUseGetTrip.mockReturnValue({
      ...baseTripOk,
      isError: true,
      error: Object.assign(new Error("HTTP 500"), { status: 500 }),
    });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-retry-button")).toBeInTheDocument();
  });

  it("error container has role=alert for accessibility", () => {
    mockUseGetTrip.mockReturnValue({ ...baseTripOk, isError: true });
    mockUseGetTripTimeline.mockReturnValue(baseTimelineOk);
    renderDetail();
    expect(screen.getByTestId("trip-detail-error")).toHaveAttribute("role", "alert");
  });
});
