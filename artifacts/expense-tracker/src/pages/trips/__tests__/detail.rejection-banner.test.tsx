/**
 * Tests for the rejection banner in TripDetail (trips/detail.tsx).
 *
 * The banner must be visible to ALL users viewing a REJECTED trip, not only
 * the trip owner. The "Acknowledge and fix" action button must remain
 * owner-only.
 *
 * Guard implementation (detail.tsx):
 *   {status === "REJECTED" && (
 *     <div data-testid="rejection-banner">
 *       {trip.rejectionNote && <p data-testid="rejection-note-text">…</p>}
 *       {isOwner && <Button>ຮັບຊາບ ແລະ ໄປແກ້ໄຂ</Button>}
 *     </div>
 *   )}
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42", vi.fn()],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));

const mockUseGetTrip = vi.fn();
const mockUseGetCurrentUser = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: () => ({ data: [], isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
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

vi.mock("@/components/ExpenseEntryModal", () => ({ default: () => null }));
vi.mock("@/components/TripLedgerCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
vi.mock("@/components/EditExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExchangeLogCard", () => ({ default: () => null }));
vi.mock("@/components/AdvanceCashDisbursementsCard", () => ({ default: () => null }));

vi.mock("@/components/ui/skeleton", () => ({ Skeleton: () => <div /> }));
vi.mock("@/components/ui/badge", () => ({ Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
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
  }) => <button data-testid={testid} onClick={onClick} disabled={disabled}>{children}</button>,
}));
vi.mock("@/components/ui/input", () => ({ Input: (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} /> }));
vi.mock("@/components/ui/textarea", () => ({ Textarea: (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} /> }));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => <div onClick={onClick}>{children}</div>,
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
  AlertDialogAction: ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) => open ? <div>{children}</div> : null,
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

vi.mock("@/lib/utils", () => ({ categoryLabel: (n: string) => n, cn: (...a: unknown[]) => a.filter(Boolean).join(" ") }));
vi.mock("@/lib/storage", () => ({ storageUrl: (p: string) => `/storage${p}` }));
vi.mock("@/lib/date", () => ({ parseLocalDate: (v: string) => new Date(v) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("date-fns", () => ({ format: () => "2026-01-01" }));

const { default: TripDetail } = await import("../detail");

function makeRejectedTrip(overrides: { ownerId?: number; myRole?: string; rejectionNote?: string | null } = {}) {
  return {
    id: 42,
    tripName: "Rejected Trip",
    status: "REJECTED",
    startDate: "2026-01-01",
    endDate: "2026-01-07",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 99,
    ownerName: "Trip Owner",
    baseCurrency: "LAK",
    totalBudget: 1_000_000,
    totalSpent: 200_000,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    rejectionNote: "ໃບບິນບໍ່ຄົບ",
    myRole: "VIEWER",
    ...overrides,
  };
}

describe("TripDetail — rejection banner visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the rejection banner to the trip owner", () => {
    mockUseGetTrip.mockReturnValue({ data: makeRejectedTrip({ ownerId: 1, myRole: "OWNER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 1, fullName: "Owner", role: "EMPLOYEE" } });

    render(<TripDetail />);

    expect(screen.getByTestId("rejection-banner")).toBeInTheDocument();
    expect(screen.getByTestId("rejection-note-text")).toHaveTextContent("ໃບບິນບໍ່ຄົບ");
  });

  it("shows the rejection banner to a non-owner collaborator/viewer", () => {
    mockUseGetTrip.mockReturnValue({ data: makeRejectedTrip({ myRole: "VIEWER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 7, fullName: "Viewer", role: "EMPLOYEE" } });

    render(<TripDetail />);

    expect(screen.getByTestId("rejection-banner")).toBeInTheDocument();
    expect(screen.getByTestId("rejection-note-text")).toHaveTextContent("ໃບບິນບໍ່ຄົບ");
  });

  it("shows the rejection banner to a manager reviewing a rejected trip", () => {
    mockUseGetTrip.mockReturnValue({ data: makeRejectedTrip(), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 5, fullName: "Manager", role: "PRESIDENT" } });

    render(<TripDetail />);

    expect(screen.getByTestId("rejection-banner")).toBeInTheDocument();
  });

  it("shows the 'acknowledge and fix' button only to the owner, not to a viewer", () => {
    mockUseGetTrip.mockReturnValue({ data: makeRejectedTrip({ myRole: "VIEWER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 7, fullName: "Viewer", role: "EMPLOYEE" } });

    render(<TripDetail />);

    expect(screen.getByTestId("rejection-banner")).toBeInTheDocument();
    expect(screen.queryByText(/ຮັບຊາບ/)).not.toBeInTheDocument();
  });

  it("shows the 'acknowledge and fix' button to the owner", () => {
    mockUseGetTrip.mockReturnValue({ data: makeRejectedTrip({ ownerId: 1, myRole: "OWNER" }), isLoading: false });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 1, fullName: "Owner", role: "EMPLOYEE" } });

    render(<TripDetail />);

    expect(screen.getByText(/ຮັບຊາບ/)).toBeInTheDocument();
  });

  it("does not show the banner when trip status is not REJECTED", () => {
    mockUseGetTrip.mockReturnValue({
      data: { ...makeRejectedTrip(), status: "SUBMITTED", rejectionNote: "old note" },
      isLoading: false,
    });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 7, fullName: "Viewer", role: "EMPLOYEE" } });

    render(<TripDetail />);

    expect(screen.queryByTestId("rejection-banner")).not.toBeInTheDocument();
  });

  it("shows the banner without a note box when rejectionNote is null", () => {
    mockUseGetTrip.mockReturnValue({
      data: makeRejectedTrip({ rejectionNote: null }),
      isLoading: false,
    });
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 7, fullName: "Viewer", role: "EMPLOYEE" } });

    render(<TripDetail />);

    expect(screen.getByTestId("rejection-banner")).toBeInTheDocument();
    expect(screen.queryByTestId("rejection-note-text")).not.toBeInTheDocument();
  });
});
