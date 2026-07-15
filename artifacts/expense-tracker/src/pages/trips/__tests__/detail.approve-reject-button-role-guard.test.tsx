/**
 * Role-guard tests for the "Approve" and "Reject" buttons in TripDetail (trips/detail.tsx).
 *
 * The Approve/Reject actions (SUBMITTED → APPROVED / REJECTED) must only be
 * visible to users whose role is PRESIDENT, ADMIN, or SUPER_ADMIN (isManager).
 * EMPLOYEE and FINANCE roles must never see those buttons on a SUBMITTED trip.
 *
 * Guard implementation (detail.tsx):
 *   const isManager = role === "PRESIDENT" || role === "ADMIN" || isSuperAdmin
 *   {isManager && status === "SUBMITTED" && <ApproveButton /> <RejectButton />}
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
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
  Dialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div>{children}</div> : null,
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
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: TripDetail } = await import("../detail");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function makeSubmittedTrip(ownerId = 99) {
  return {
    id: 42,
    tripName: "Test Trip",
    status: "SUBMITTED",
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

describe("TripDetail — Approve/Reject button role-guard (SUBMITTED trip)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetTrip.mockReturnValue({
      data: makeSubmittedTrip(),
      isLoading: false,
    });
  });

  it("hides the Approve and Reject buttons for EMPLOYEE role", () => {
    setUser("EMPLOYEE");
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-approve-trip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("btn-reject-trip")).not.toBeInTheDocument();
  });

  it("hides the Approve and Reject buttons for FINANCE role", () => {
    setUser("FINANCE");
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-approve-trip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("btn-reject-trip")).not.toBeInTheDocument();
  });

  it("shows the Approve and Reject buttons for PRESIDENT role", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-approve-trip")).toBeInTheDocument();
    expect(screen.getByTestId("btn-reject-trip")).toBeInTheDocument();
  });

  it("shows the Approve and Reject buttons for ADMIN role", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-approve-trip")).toBeInTheDocument();
    expect(screen.getByTestId("btn-reject-trip")).toBeInTheDocument();
  });

  it("shows the Approve and Reject buttons for SUPER_ADMIN role", () => {
    setUser("SUPER_ADMIN");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-approve-trip")).toBeInTheDocument();
    expect(screen.getByTestId("btn-reject-trip")).toBeInTheDocument();
  });

  it("does not render Approve/Reject buttons when trip status is ACTIVE (even for PRESIDENT)", () => {
    setUser("PRESIDENT");
    mockUseGetTrip.mockReturnValue({
      data: { ...makeSubmittedTrip(), status: "ACTIVE" },
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-approve-trip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("btn-reject-trip")).not.toBeInTheDocument();
  });

  it("does not render Approve/Reject buttons when trip status is APPROVED (even for PRESIDENT)", () => {
    setUser("PRESIDENT");
    mockUseGetTrip.mockReturnValue({
      data: { ...makeSubmittedTrip(), status: "APPROVED" },
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-approve-trip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("btn-reject-trip")).not.toBeInTheDocument();
  });
});

describe("TripDetail — Approve action fires transition mutation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransitionMutate.mockReset();
    mockUseGetTrip.mockReturnValue({
      data: makeSubmittedTrip(),
      isLoading: false,
    });
  });

  it("calls transition mutate with APPROVED when Approve button is clicked (PRESIDENT)", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-approve-trip"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [{ tripId: number; data: { status: string } }, unknown];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("APPROVED");
  });

  it("calls transition mutate with APPROVED when Approve button is clicked (ADMIN)", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-approve-trip"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [{ tripId: number; data: { status: string } }, unknown];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("APPROVED");
  });

  it("calls transition mutate with APPROVED when Approve button is clicked (SUPER_ADMIN)", () => {
    setUser("SUPER_ADMIN");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-approve-trip"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [{ tripId: number; data: { status: string } }, unknown];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("APPROVED");
  });
});

/* ── Approve button: confirmation-step–aware interaction ─────────────────── */
/*
 * These tests exercise the full approve interaction flow in a way that is
 * resilient to a confirmation dialog being added in the future.
 *
 * Pattern: click btn-approve-trip, then — if btn-confirm-approve is present
 * (i.e. a dialog was added) — click it too, and assert the mutation fired
 * exactly once with the correct payload.
 *
 * Today the button calls the mutation immediately (no dialog), so
 * btn-confirm-approve will not appear and the conditional click is skipped.
 * If a confirmation dialog is added later, the optional click will engage it
 * automatically and the assertions will still pass — confirming the dialog
 * flow wires the mutation correctly.
 */

/** Click btn-approve-trip and, if a confirmation button appears, click through it. */
function clickApproveAndConfirm(approveBtn: HTMLElement): void {
  fireEvent.click(approveBtn);
  const confirmBtn = screen.queryByTestId("btn-confirm-approve");
  if (confirmBtn) {
    fireEvent.click(confirmBtn);
  }
}

describe("TripDetail — Approve button confirmation-step–aware interaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransitionMutate.mockReset();
    mockUseGetTrip.mockReturnValue({
      data: makeSubmittedTrip(),
      isLoading: false,
    });
  });

  it("clicking Approve (and confirming if a dialog appears) fires the mutation with APPROVED — PRESIDENT", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    clickApproveAndConfirm(screen.getByTestId("btn-approve-trip"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [{ tripId: number; data: { status: string } }, unknown];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("APPROVED");
  });

  it("clicking Approve (and confirming if a dialog appears) fires the mutation with APPROVED — ADMIN", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    // ADMIN is both isManager and isFinance; two approve buttons may appear — click the first.
    const [firstApproveBtn] = screen.getAllByTestId("btn-approve-trip");
    clickApproveAndConfirm(firstApproveBtn);
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [{ tripId: number; data: { status: string } }, unknown];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("APPROVED");
  });

  it("clicking Approve (and confirming if a dialog appears) fires the mutation with APPROVED — SUPER_ADMIN", () => {
    setUser("SUPER_ADMIN");
    render(<TripDetail />);
    clickApproveAndConfirm(screen.getByTestId("btn-approve-trip"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [{ tripId: number; data: { status: string } }, unknown];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("APPROVED");
  });

  it("approving does not open the rejection-note dialog", () => {
    setUser("SUPER_ADMIN");
    render(<TripDetail />);
    expect(screen.queryByTestId("rejection-note-input")).not.toBeInTheDocument();
    clickApproveAndConfirm(screen.getByTestId("btn-approve-trip"));
    expect(screen.queryByTestId("rejection-note-input")).not.toBeInTheDocument();
  });

  it("mutate is called with the correct tripId and status for every manager role", () => {
    const managerRoles = ["PRESIDENT", "ADMIN", "SUPER_ADMIN"] as const;
    for (const role of managerRoles) {
      vi.clearAllMocks();
      mockTransitionMutate.mockReset();
      setUser(role);
      render(<TripDetail />);
      // ADMIN may render two Approve buttons; always click the first.
      const [firstApproveBtn] = screen.getAllByTestId("btn-approve-trip");
      clickApproveAndConfirm(firstApproveBtn);
      expect(mockTransitionMutate, `${role} should fire mutate`).toHaveBeenCalledOnce();
      const [callArgs] = mockTransitionMutate.mock.calls[0] as [
        { tripId: number; data: { status: string } },
        unknown,
      ];
      expect(callArgs.tripId, `${role}: tripId`).toBe(42);
      expect(callArgs.data.status, `${role}: status`).toBe("APPROVED");
      cleanup();
    }
  });
});

describe("TripDetail — Reject dialog interaction (SUBMITTED trip)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransitionMutate.mockReset();
    mockUseGetTrip.mockReturnValue({
      data: makeSubmittedTrip(),
      isLoading: false,
    });
  });

  it("confirm button is disabled when rejection note is empty", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));
    expect(screen.getByTestId("btn-confirm-reject")).toBeDisabled();
  });

  it("confirm button becomes enabled once the note has text", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));
    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "ໃບບິນບໍ່ຄົບ" },
    });
    expect(screen.getByTestId("btn-confirm-reject")).not.toBeDisabled();
  });

  it("clicking confirm calls transition mutate with REJECTED and the typed note", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-trip"));
    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "ຈຳນວນບໍ່ຖືກຕ້ອງ" },
    });
    fireEvent.click(screen.getByTestId("btn-confirm-reject"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [
      { tripId: number; data: { status: string; reason?: string } },
      unknown,
    ];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("REJECTED");
    expect(callArgs.data.reason).toBe("ຈຳນວນບໍ່ຖືກຕ້ອງ");
  });
});

/* ── Helpers for APPROVED-trip tests ────────────────────────────────────── */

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

/* ── btn-reject-approved-trip role-guard (APPROVED trip) ─────────────────── */

describe("TripDetail — Reject-approved-trip button role-guard (APPROVED trip)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetTrip.mockReturnValue({
      data: makeApprovedTrip(),
      isLoading: false,
    });
  });

  it("shows btn-reject-approved-trip for PRESIDENT on an APPROVED trip", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    expect(screen.getByTestId("btn-reject-approved-trip")).toBeInTheDocument();
  });

  it("shows btn-reject-approved-trip for ADMIN on an APPROVED trip", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    // ADMIN is both isManager and isFinance — two separate sections each render the button
    expect(screen.getAllByTestId("btn-reject-approved-trip").length).toBeGreaterThan(0);
  });

  it("does not show btn-reject-approved-trip for EMPLOYEE on an APPROVED trip", () => {
    setUser("EMPLOYEE");
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-reject-approved-trip")).not.toBeInTheDocument();
  });

  it("does not show btn-reject-approved-trip for FINANCE on an APPROVED trip", () => {
    setUser("FINANCE");
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-reject-approved-trip")).not.toBeInTheDocument();
  });

  it("does not show btn-reject-approved-trip when trip status is SUBMITTED (even for PRESIDENT)", () => {
    setUser("PRESIDENT");
    mockUseGetTrip.mockReturnValue({
      data: makeSubmittedTrip(),
      isLoading: false,
    });
    render(<TripDetail />);
    expect(screen.queryByTestId("btn-reject-approved-trip")).not.toBeInTheDocument();
  });
});

/* ── btn-reject-approved-trip dialog interaction (APPROVED trip) ─────────── */

describe("TripDetail — Reject-approved-trip dialog interaction (APPROVED trip)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransitionMutate.mockReset();
    mockUseGetTrip.mockReturnValue({
      data: makeApprovedTrip(),
      isLoading: false,
    });
  });

  it("clicking btn-reject-approved-trip reveals the reject dialog elements", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    // Dialog is closed on mount — inputs must not yet be present
    expect(screen.queryByTestId("rejection-note-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("btn-confirm-reject")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("btn-reject-approved-trip"));
    // Dialog is now open — inputs must be visible
    expect(screen.getByTestId("rejection-note-input")).toBeInTheDocument();
    expect(screen.getByTestId("btn-confirm-reject")).toBeInTheDocument();
  });

  it("confirm button is disabled when rejection note is empty (APPROVED trip)", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-approved-trip"));
    expect(screen.getByTestId("btn-confirm-reject")).toBeDisabled();
  });

  it("confirm button becomes enabled once a note is typed (APPROVED trip)", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-approved-trip"));
    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "ຕ້ອງການຂໍ້ມູນເພີ່ມ" },
    });
    expect(screen.getByTestId("btn-confirm-reject")).not.toBeDisabled();
  });

  it("confirms and calls transition mutate with REJECTED and the typed note (PRESIDENT)", () => {
    setUser("PRESIDENT");
    render(<TripDetail />);
    fireEvent.click(screen.getByTestId("btn-reject-approved-trip"));
    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "ໃບບິນບໍ່ຖືກຕ້ອງ" },
    });
    fireEvent.click(screen.getByTestId("btn-confirm-reject"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [
      { tripId: number; data: { status: string; reason?: string } },
      unknown,
    ];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("REJECTED");
    expect(callArgs.data.reason).toBe("ໃບບິນບໍ່ຖືກຕ້ອງ");
  });

  it("confirms and calls transition mutate with REJECTED and the typed note (ADMIN)", () => {
    setUser("ADMIN");
    render(<TripDetail />);
    const rejectBtns = screen.getAllByTestId("btn-reject-approved-trip");
    fireEvent.click(rejectBtns[0]);
    fireEvent.change(screen.getByTestId("rejection-note-input"), {
      target: { value: "ຈຳນວນເງິນບໍ່ຖືກ" },
    });
    fireEvent.click(screen.getByTestId("btn-confirm-reject"));
    expect(mockTransitionMutate).toHaveBeenCalledOnce();
    const [callArgs] = mockTransitionMutate.mock.calls[0] as [
      { tripId: number; data: { status: string; reason?: string } },
      unknown,
    ];
    expect(callArgs.tripId).toBe(42);
    expect(callArgs.data.status).toBe("REJECTED");
    expect(callArgs.data.reason).toBe("ຈຳນວນເງິນບໍ່ຖືກ");
  });
});
