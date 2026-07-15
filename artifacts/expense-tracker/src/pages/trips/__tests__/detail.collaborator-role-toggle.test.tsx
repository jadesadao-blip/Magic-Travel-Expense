/**
 * Tests for the collaborator role toggle button on TripDetail.
 *
 * Owner (canInvite) sees a toggle button per non-OWNER collaborator that flips
 * EDITOR ↔ VIEWER via updateCollaboratorMutation.mutate. Non-owners see only a
 * static badge (no toggle button).
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

const mocks = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  toastFn: vi.fn(),
}));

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
const mockUseGetTripCollaborators = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetTripTimeline: () => ({ data: [], isLoading: false, isFetching: false, dataUpdatedAt: 0 }),
  useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useGetTripCollaborators: (...args: unknown[]) => mockUseGetTripCollaborators(...args),
  useAddTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveTripCollaborator: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTripCollaborator: () => ({ mutate: mocks.updateMutate, isPending: false }),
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

vi.mock("@/components/ExpenseEntryModal", () => ({ default: () => null }));
vi.mock("@/components/TripLedgerCard", () => ({ default: () => null }));
vi.mock("@/components/ExchangeSummaryCard", () => ({ default: () => null }));
vi.mock("@/components/EditExpenseModal", () => ({ default: () => null }));
vi.mock("@/components/ExchangeLogCard", () => ({ default: () => null }));
vi.mock("@/components/AdvanceCashDisbursementsCard", () => ({ default: () => null }));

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
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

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

const { default: TripDetail } = await import("../detail");

function makeTrip(myRole: "OWNER" | "VIEWER") {
  return {
    id: 42,
    tripName: "Toggle Trip",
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
    myRole,
  };
}

const collaboratorRows = [
  { userId: 1, userName: "Owner", role: "OWNER", avatarUrl: null },
  { userId: 7, userName: "Viewer Vong", role: "VIEWER", avatarUrl: null },
  { userId: 8, userName: "Editor Eng", role: "EDITOR", avatarUrl: null },
];

function setup(myRole: "OWNER" | "VIEWER", currentUserId: number) {
  mockUseGetTrip.mockReturnValue({ data: makeTrip(myRole), isLoading: false });
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: currentUserId, fullName: "Someone", role: "EMPLOYEE" },
  });
  mockUseGetTripCollaborators.mockReturnValue({
    data: collaboratorRows,
    refetch: vi.fn(),
    isFetching: false,
    dataUpdatedAt: 0,
  });
  render(<TripDetail />);
}

describe("TripDetail — collaborator role toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("owner clicking a VIEWER's toggle sends role EDITOR", () => {
    setup("OWNER", 1);
    fireEvent.click(screen.getByTestId("button-toggle-role-7"));
    expect(mocks.updateMutate).toHaveBeenCalledWith({
      tripId: 42,
      userId: 7,
      body: { role: "EDITOR" },
    });
  });

  it("owner clicking an EDITOR's toggle sends role VIEWER", () => {
    setup("OWNER", 1);
    fireEvent.click(screen.getByTestId("button-toggle-role-8"));
    expect(mocks.updateMutate).toHaveBeenCalledWith({
      tripId: 42,
      userId: 8,
      body: { role: "VIEWER" },
    });
  });

  it("owner sees no toggle button for the OWNER row", () => {
    setup("OWNER", 1);
    expect(screen.queryByTestId("button-toggle-role-1")).not.toBeInTheDocument();
  });

  it("non-owner sees no toggle buttons at all", () => {
    setup("VIEWER", 7);
    expect(screen.queryByTestId("button-toggle-role-7")).not.toBeInTheDocument();
    expect(screen.queryByTestId("button-toggle-role-8")).not.toBeInTheDocument();
  });
});
