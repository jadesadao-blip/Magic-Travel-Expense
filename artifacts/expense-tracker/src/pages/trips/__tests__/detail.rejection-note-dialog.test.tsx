/**
 * Tests for the rejection-note dialog in TripDetail (trips/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * When a manager clicks the "Reject" button on a SUBMITTED trip the component
 * must:
 *   1. Open a dialog containing a textarea for the rejection reason.
 *   2. Keep the "Confirm Reject" button disabled until some text is entered.
 *   3. Call transitionMutation.mutate with status "REJECTED" and the trimmed
 *      reason text once the manager confirms.
 *
 * Covered
 *   ✓ Reject button opens the dialog and shows the textarea
 *   ✓ Confirm button is disabled when the textarea is empty
 *   ✓ Confirm button becomes enabled once text is entered
 *   ✓ mutate is called with { status: "REJECTED", reason: <text> }
 *   ✓ Leading/trailing whitespace in the note is trimmed
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Hoisted mocks ───────────────────────────────────────────────────────── */

const mocks = vi.hoisted(() => ({
  mutateSpy: vi.fn() as ReturnType<typeof vi.fn>,
  toastFn: vi.fn(),
}));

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

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: () => ({ data: [], isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useTransitionTripStatus: () => ({ mutate: mocks.mutateSpy, isPending: false }),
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
  getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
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
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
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
  AlertDialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div data-testid="alert-dialog">{children}</div> : null,
  AlertDialogTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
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
  }) => (
    <button data-testid="alert-dialog-action" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div data-testid="reject-dialog">{children}</div> : null,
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
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

/* ── Utilities ───────────────────────────────────────────────────────────── */

vi.mock("@/lib/utils", () => ({
  categoryLabel: (name: string) => name,
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));
vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => `/storage${path}`,
}));
vi.mock("@/lib/date", () => ({
  parseLocalDate: (v: string) => new Date(v),
}));
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toastFn }),
}));

/* ── date-fns ────────────────────────────────────────────────────────────── */

vi.mock("date-fns", () => ({
  format: () => "2026-01-01",
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: TripDetail } = await import("../detail");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function makeSubmittedTrip() {
  return {
    id: 42,
    tripName: "Test Trip",
    status: "SUBMITTED",
    startDate: "2026-01-01",
    endDate: "2026-01-07",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 99,
    ownerName: "Employee",
    baseCurrency: "LAK",
    totalBudget: 1_000_000,
    totalSpent: 0,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    myRole: "MANAGER",
  };
}

function setupAdminUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin User", role: "ADMIN" },
  });
}

/* ── Tests ───────────────────────────────────────────────────────────────── */

describe("TripDetail — rejection note dialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetTrip.mockReturnValue({
      data: makeSubmittedTrip(),
      isLoading: false,
    });
    setupAdminUser();
  });

  it("opens the rejection note dialog when the reject button is clicked", () => {
    render(<TripDetail />);

    expect(screen.queryByTestId("rejection-note-input")).toBeNull();

    fireEvent.click(screen.getByTestId("btn-reject-trip"));

    expect(screen.getByTestId("rejection-note-input")).toBeInTheDocument();
  });

  it("keeps the confirm button disabled while the textarea is empty", () => {
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));

    const confirmBtn = screen.getByTestId("btn-confirm-reject");
    expect(confirmBtn).toBeDisabled();
  });

  it("enables the confirm button once text is typed", () => {
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));

    const textarea = screen.getByTestId("rejection-note-input");
    fireEvent.change(textarea, { target: { value: "Missing receipts" } });

    expect(screen.getByTestId("btn-confirm-reject")).not.toBeDisabled();
  });

  it("calls mutate with status REJECTED and the entered reason on confirm", () => {
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));

    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "ໃບບິນບໍ່ຄົບ" },
    });
    fireEvent.click(screen.getByTestId("btn-confirm-reject"));

    expect(mocks.mutateSpy).toHaveBeenCalledOnce();
    const [callArg] = mocks.mutateSpy.mock.calls[0];
    expect(callArg).toMatchObject({
      tripId: 42,
      data: { status: "REJECTED", reason: "ໃບບິນບໍ່ຄົບ" },
    });
  });

  it("trims leading/trailing whitespace from the rejection reason", () => {
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));

    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "  needs correction  " },
    });
    fireEvent.click(screen.getByTestId("btn-confirm-reject"));

    const [callArg] = mocks.mutateSpy.mock.calls[0];
    expect(callArg.data.reason).toBe("needs correction");
  });
});
