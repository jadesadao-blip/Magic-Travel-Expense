/**
 * Tests for status-transition toast feedback in TripDetail (trips/detail.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The `transition()` helper inside TripDetail calls
 * `transitionMutation.mutate(data, { onSuccess, onError })`.
 * Without coverage a regression could silently drop either toast.
 *
 * Strategy
 * --------
 * 1. Mock `useTransitionTripStatus` so `mutate` is a spy that records the
 *    inline-callback object passed as its second argument.
 * 2. Render the component in a state where a button directly calls
 *    `transition()` (no dialog required).
 * 3. Click the button to fire `mutate`.
 * 4. Extract `onSuccess` / `onError` from the captured second argument.
 * 5. Invoke them and assert the toast calls.
 *
 * Covered
 *   ✓ onSuccess shows "ສະຖານະອັບເດດແລ້ວ" with the new status label
 *     – ACTIVE  ("ກຳລັງເດີນທາງ") when a DRAFT trip's start button is clicked
 *     – APPROVED ("ລໍຖ້າສະສາງ") when a SUBMITTED trip's approve button is clicked
 *   ✓ onError fires a destructive toast with "ບໍ່ສາມາດປ່ຽນສະຖານະໄດ້"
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
  useGetTripTimeline: () => ({ data: [], isLoading: false }),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useTransitionTripStatus: () => ({ mutate: mocks.mutateSpy, isPending: false }),
  useDeleteTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useGetTripCollaborators: () => ({ data: [], refetch: vi.fn() }),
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

function makeTrip(overrides: Partial<{
  status: string;
  myRole: string;
  ownerId: number;
}> = {}) {
  return {
    id: 42,
    tripName: "Test Trip",
    status: "DRAFT",
    startDate: "2026-01-01",
    endDate: "2026-01-07",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 1,
    ownerName: "Owner",
    baseCurrency: "LAK",
    totalBudget: 1_000_000,
    totalSpent: 0,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    myRole: "OWNER",
    ...overrides,
  };
}

type MutateCallbacks = {
  onSuccess?: () => void;
  onError?: () => void;
};

function captureCallbacksFromMutate(): MutateCallbacks {
  const calls = mocks.mutateSpy.mock.calls;
  if (calls.length === 0) throw new Error("mutate was not called");
  return calls[calls.length - 1][1] as MutateCallbacks;
}

/* ── Tests: success toast ────────────────────────────────────────────────── */

describe("TripDetail — transitionStatus onSuccess toast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the SUBMITTED label "ລໍຖ້າອະນຸມັດ" when ACTIVE trip\'s confirm-submit button is clicked', () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip({ status: "ACTIVE", myRole: "OWNER" }),
      isLoading: false,
    });
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 1, fullName: "Owner User", role: "EMPLOYEE" },
    });

    render(<TripDetail />);

    const btn = screen.getByTestId("btn-confirm-summary-submit");
    fireEvent.click(btn);

    expect(mocks.mutateSpy).toHaveBeenCalledOnce();

    const { onSuccess } = captureCallbacksFromMutate();
    expect(onSuccess).toBeDefined();
    onSuccess!();

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "ສະຖານະອັບເດດແລ້ວ",
        description: "ລໍຖ້າອະນຸມັດ",
      }),
    );
  });

  it("shows the ACTIVE status label when DRAFT trip's start button is clicked", () => {
    mockUseGetTrip.mockReturnValue({ data: makeTrip({ status: "DRAFT", myRole: "OWNER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 1, fullName: "Owner User", role: "EMPLOYEE" },
    });

    render(<TripDetail />);

    const btn = screen.getByTestId("btn-start-trip");
    fireEvent.click(btn);

    expect(mocks.mutateSpy).toHaveBeenCalledOnce();

    const { onSuccess } = captureCallbacksFromMutate();
    expect(onSuccess).toBeDefined();
    onSuccess!();

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "ສະຖານະອັບເດດແລ້ວ",
        description: "ກຳລັງເດີນທາງ",
      }),
    );
  });

  it("shows the APPROVED status label when SUBMITTED trip's approve button is clicked", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeTrip({ status: "SUBMITTED", myRole: "MANAGER", ownerId: 99 }),
      isLoading: false,
    });
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 1, fullName: "Admin User", role: "ADMIN" },
    });

    render(<TripDetail />);

    const btn = screen.getByTestId("btn-approve-trip");
    fireEvent.click(btn);

    expect(mocks.mutateSpy).toHaveBeenCalledOnce();

    const { onSuccess } = captureCallbacksFromMutate();
    expect(onSuccess).toBeDefined();
    onSuccess!();

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "ສະຖານະອັບເດດແລ້ວ",
        description: "ລໍຖ້າສະສາງ",
      }),
    );
  });
});

/* ── Tests: error toast ──────────────────────────────────────────────────── */

describe("TripDetail — transitionStatus onError toast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a destructive error toast when the status transition API call fails", () => {
    mockUseGetTrip.mockReturnValue({ data: makeTrip({ status: "DRAFT", myRole: "OWNER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 1, fullName: "Owner User", role: "EMPLOYEE" },
    });

    render(<TripDetail />);

    const btn = screen.getByTestId("btn-start-trip");
    fireEvent.click(btn);

    expect(mocks.mutateSpy).toHaveBeenCalledOnce();

    const { onError } = captureCallbacksFromMutate();
    expect(onError).toBeDefined();
    onError!();

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        title: "ຜິດພາດ",
        description: "ບໍ່ສາມາດປ່ຽນສະຖານະໄດ້",
      }),
    );
  });

  it("does NOT fire the success toast when the transition fails", () => {
    mockUseGetTrip.mockReturnValue({ data: makeTrip({ status: "DRAFT", myRole: "OWNER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({
      data: { id: 1, fullName: "Owner User", role: "EMPLOYEE" },
    });

    render(<TripDetail />);

    fireEvent.click(screen.getByTestId("btn-start-trip"));

    const { onError } = captureCallbacksFromMutate();
    onError!();

    const successCalls = mocks.toastFn.mock.calls.filter(
      (c: unknown[]) => (c[0] as Record<string, unknown>).title === "ສະຖານະອັບເດດແລ້ວ",
    );
    expect(successCalls).toHaveLength(0);
  });
});
