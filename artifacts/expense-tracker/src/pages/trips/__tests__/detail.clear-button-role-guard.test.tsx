/**
 * Role-guard tests for the "Clear trip" button in TripDetail (trips/detail.tsx).
 *
 * The Clear/settle action (APPROVED → CLEARED) must only be visible to users
 * whose role is FINANCE or ADMIN (or SUPER_ADMIN). EMPLOYEE and PRESIDENT
 * (manager) roles must never see the button, even when the trip is APPROVED —
 * the API enforces the same rule server-side with a 403, so showing the button
 * to those roles would only produce a confusing failed action.
 *
 * Guard implementation (detail.tsx):
 *   const isFinance = role === "FINANCE" || role === "ADMIN" || role === "SUPER_ADMIN"
 *   {isFinance && !isManager && status === "APPROVED" && <ClearButton />}
 *   {isFinance && isManager  && status === "APPROVED" && <ClearButton />}
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42", vi.fn()],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

/* ── React Query ─────────────────────────────────────────────────────────── */

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

const mockUseGetTrip = vi.fn();
const mockUseGetCurrentUser = vi.fn();
const mockTransitionMutate = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: () => ({ data: [], isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useTransitionTripStatus: () => ({ mutate: mockTransitionMutate, isPending: false }),
  useDeleteTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useGetTripCollaborators: () => ({ data: [], refetch: vi.fn(), isFetching: false, dataUpdatedAt: 0 }),
  useAddTripCollaborator: () => ({ mutate: vi.fn() }),
  useRemoveTripCollaborator: () => ({ mutate: vi.fn() }),
  useUpdateTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useSearchUsers: () => ({ data: [] }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["tripTimeline", id],
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getListTripsQueryKey: () => ["trips"],
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetTripCollaboratorsQueryKey: (id: number) => ["collaborators", id],
  getSearchUsersQueryKey: (q: string) => ["searchUsers", q],
  customFetch: () => Promise.resolve(undefined),
}));

/* ── Heavy child components (not under test) ─────────────────────────────── */

vi.mock("@/components/ExpenseEntryModal", () => ({ default: () => null }));
vi.mock("@/components/TripLedgerCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
vi.mock("@/components/EditExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExchangeLogCard", () => ({ default: () => null }));
vi.mock("@/components/AdvanceCashDisbursementsCard", () => ({ default: () => null }));

/* ── UI primitives ───────────────────────────────────────────────────────── */

vi.mock("@/components/ui/skeleton", () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));
vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    "data-testid": testid,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    "data-testid"?: string;
    disabled?: boolean;
  }) => (
    <button data-testid={testid} onClick={onClick} disabled={disabled}>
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
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <div onClick={onClick}>{children}</div>
  ),
  DropdownMenuSeparator: () => null,
}));
vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogAction: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
let _selectOnValueChange: ((v: string) => void) | undefined;
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, onValueChange }: { children: React.ReactNode; onValueChange?: (v: string) => void }) => {
    _selectOnValueChange = onValueChange;
    return <div>{children}</div>;
  },
  SelectTrigger: ({ children, "data-testid": testid }: { children: React.ReactNode; "data-testid"?: string }) => (
    <div data-testid={testid}>{children}</div>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value?: string }) => (
    <div role="option" data-value={value} onClick={() => _selectOnValueChange?.(value ?? "")}>
      {children}
    </div>
  ),
}));

/* ── Utilities ───────────────────────────────────────────────────────────── */

vi.mock("@/lib/utils", () => ({
  categoryLabel: (name: string) => name,
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));
vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => `/storage${path}`,
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: TripDetail } = await import("../detail");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function makeApprovedTrip(ownerId = 99) {
  return {
    id: 42,
    tripName: "Test Trip",
    status: "APPROVED",
    startDate: "2026-01-01",
    endDate: "2026-01-07",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId,
    ownerName: "Trip Owner",
    baseCurrency: "LAK",
    totalBudget: 1_000_000,
    totalSpent: 200_000,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    myRole: "VIEWER",
  };
}

function setUser(role: string, userId = 1) {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: userId, fullName: "Test User", role },
  });
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail — Clear button role-guard (APPROVED trip)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetTrip.mockReturnValue({
      data: makeApprovedTrip(),
      isLoading: false,
    });
  });

  it("hides the Clear button for EMPLOYEE role", () => {
    setUser("EMPLOYEE");
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-clear-trip")).not.toBeInTheDocument();
  });

  it("hides the Clear button for PRESIDENT (manager) role", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-clear-trip")).not.toBeInTheDocument();
  });

  it("shows the Clear button for FINANCE role", () => {
    setUser("FINANCE");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-clear-trip")).toBeInTheDocument();
  });

  it("shows the Clear button for ADMIN role", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-clear-trip")).toBeInTheDocument();
  });

  it("shows the Clear button for SUPER_ADMIN role", () => {
    setUser("SUPER_ADMIN");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-clear-trip")).toBeInTheDocument();
  });

  it("does not render the Clear button when trip status is SUBMITTED (even for FINANCE)", () => {
    setUser("FINANCE");
    mockUseGetTrip.mockReturnValue({
      data: { ...makeApprovedTrip(), status: "SUBMITTED" },
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-clear-trip")).not.toBeInTheDocument();
  });

  it("does not render the Clear button when trip status is ACTIVE (even for FINANCE)", () => {
    setUser("FINANCE");
    mockUseGetTrip.mockReturnValue({
      data: { ...makeApprovedTrip(), status: "ACTIVE" },
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-clear-trip")).not.toBeInTheDocument();
  });
});

describe("TripDetail — Clear dialog interaction (APPROVED trip)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransitionMutate.mockReset();
    _selectOnValueChange = undefined;
    mockUseGetTrip.mockReturnValue({
      data: makeApprovedTrip(),
      isLoading: false,
    });
  });

  it("shows an inline validation error when confirm is clicked without a payment method", () => {
    setUser("FINANCE");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-confirm-clear"));
    expect(screen.getByTestId("clear-error")).toBeInTheDocument();
    expect(screen.getByTestId("clear-error")).toHaveTextContent("ກະລຸນາເລືອກວິທີການຈ່າຍເງິນ");
    expect(mockTransitionMutate).not.toHaveBeenCalled();
  });

  it("calls transition mutate with CLEARED and paymentMethod CASH when confirmed", () => {
    setUser("FINANCE");
    mockUseGetTrip.mockReturnValue({
      data: { ...makeApprovedTrip(), totalSpent: 0 },
      isLoading: false,
    });
    render(<TripDetail />);
    fireEvent.click(screen.getAllByRole("option").find((el) => el.getAttribute("data-value") === "CASH")!);
    fireEvent.click(screen.getByTestId("btn-confirm-clear"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [
      { tripId: number; data: { status: string; paymentMethod?: string } },
      unknown,
    ];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("CLEARED");
    expect(callArgs.data.paymentMethod).toBe("CASH");
  });

  it("error clears and mutation fires after selecting BANK_TRANSFER and providing reference", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-confirm-clear"));
    expect(screen.getByTestId("clear-error")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("option").find((el) => el.getAttribute("data-value") === "BANK_TRANSFER")!);
    fireEvent.change(screen.getByTestId("clear-bank-reference-input"), {
      target: { value: "TXN123456" },
    });
    fireEvent.click(screen.getByTestId("btn-confirm-clear"));
    expect(screen.queryByTestId("clear-error")).not.toBeInTheDocument();
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [
      { tripId: number; data: { status: string; paymentMethod?: string; bankReference?: string } },
      unknown,
    ];
    expect(callArgs.data.status).toBe("CLEARED");
    expect(callArgs.data.paymentMethod).toBe("BANK_TRANSFER");
    expect(callArgs.data.bankReference).toBe("TXN123456");
  });
});
