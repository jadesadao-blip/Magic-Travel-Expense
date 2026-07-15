/**
 * Offline-branch tests for the delete-trip onError handler in TripDetail.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * handleDeleteConfirmed() calls deleteMutation.mutate() with an inline
 * onError callback. Before the fix the callback was:
 *
 *   onError: () => { toast({ ... "ບໍ່ສາມາດລຶບໄດ້." }) }
 *
 * This meant a TypeError (fetch network failure) or an error object with no
 * status field (offline / DNS failure) would show a generic server-error
 * message instead of the connectivity hint users actually need.
 *
 * After the fix the callback is:
 *
 *   onError: (err: unknown) => {
 *     const status = (err as { status?: number }).status;
 *     if (err instanceof TypeError || status == null) {
 *       toast({ title: "ບໍ່ມີການເຊື່ອມຕໍ່", ... });
 *       return;
 *     }
 *     toast({ title: "ຜິດພາດ", description: "ບໍ່ສາມາດລຶບໄດ້." });
 *   }
 *
 * These tests drive the inline onError directly (captured from the mutate()
 * call args) and assert the correct toast variant is shown for each case.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Hoisted mocks ───────────────────────────────────────────────────────── */

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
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
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTrip: () => ({ mutate: mocks.mutate, isPending: false }),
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
  AlertDialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) => (
    open ? <div data-testid="alert-dialog">{children}</div> : null
  ),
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
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mocks.toastFn }),
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: TripDetail } = await import("../detail");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function makeActiveTrip() {
  return {
    id: 42,
    tripName: "Offline Trip",
    status: "ACTIVE",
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
  };
}

/**
 * Render TripDetail with an ACTIVE trip owned by user 1 (ADMIN role),
 * open the delete confirm dialog by clicking the dropdown item,
 * then click the AlertDialogAction confirm button and return the captured onError fn.
 *
 * The DropdownMenuContent mock renders its children unconditionally (no
 * real popover logic), so "ລຶບແຜນ" is always in the DOM and clickable.
 */
function renderAndCaptureOnError(): (err: unknown) => void {
  mockUseGetTrip.mockReturnValue({ data: makeActiveTrip(), isLoading: false });
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Admin User", role: "ADMIN" },
  });

  render(<TripDetail />);

  const deleteMenuItem = screen.getByText("ລຶບແຜນ");
  fireEvent.click(deleteMenuItem);

  const confirmBtn = screen.getByTestId("alert-dialog-action");
  fireEvent.click(confirmBtn);

  expect(mocks.mutate).toHaveBeenCalledTimes(1);
  const [, callbacks] = mocks.mutate.mock.calls[0] as [unknown, { onError: (err: unknown) => void }];
  return callbacks.onError;
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("TripDetail — delete-trip onError offline branch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows connectivity toast when error is a TypeError (fetch network failure)", () => {
    const onError = renderAndCaptureOnError();
    onError(new TypeError("Failed to fetch"));

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        title: "ບໍ່ມີການເຊື່ອມຕໍ່",
      }),
    );
    expect(mocks.toastFn).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "ຜິດພາດ" }),
    );
  });

  it("shows connectivity toast when error has no status field (status == null)", () => {
    const onError = renderAndCaptureOnError();
    onError({ message: "network gone" });

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        title: "ບໍ່ມີການເຊື່ອມຕໍ່",
      }),
    );
    expect(mocks.toastFn).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "ຜິດພາດ" }),
    );
  });

  it("shows the generic error toast when error has a numeric HTTP status", () => {
    const onError = renderAndCaptureOnError();
    onError({ status: 500, message: "Internal Server Error" });

    expect(mocks.toastFn).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: "destructive",
        title: "ຜິດພາດ",
        description: "ບໍ່ສາມາດລຶບໄດ້.",
      }),
    );
    expect(mocks.toastFn).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: "ບໍ່ມີການເຊື່ອມຕໍ່" }),
    );
  });
});
