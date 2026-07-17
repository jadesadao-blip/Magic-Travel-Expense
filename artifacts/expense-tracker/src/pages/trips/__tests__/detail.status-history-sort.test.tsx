/**
 * Tests that the status-history panel in TripDetail renders entries
 * oldest-first (ascending createdAt), regardless of the order returned by
 * the API.
 *
 * Strategy
 * --------
 * 1. Mock `useQuery` to return three history items in reverse-chronological
 *    order (newest first) — simulating a misbehaving or unordered API response.
 * 2. Render the component as an OWNER of a SUBMITTED trip so the history
 *    panel is visible.
 * 3. Query for the per-item wrappers via `data-testid="history-item-<id>"`.
 * 4. Assert the DOM order matches oldest-first (id 1 → 2 → 3).
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42", vi.fn()],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

/* ── React Query ─────────────────────────────────────────────────────────── */

const historyItems = [
  {
    // Creation row convention: fromStatus === toStatus
    id: 0,
    tripId: 42,
    fromStatus: "DRAFT",
    toStatus: "DRAFT",
    changedById: 1,
    changedByName: "Creator User",
    note: null,
    createdAt: "2025-12-31T10:00:00Z",
  },
  {
    id: 3,
    tripId: 42,
    fromStatus: "APPROVED",
    toStatus: "CLEARED",
    changedById: 1,
    changedByName: "Finance User",
    note: null,
    createdAt: "2026-03-03T10:00:00Z",
  },
  {
    id: 1,
    tripId: 42,
    fromStatus: "DRAFT",
    toStatus: "SUBMITTED",
    changedById: 1,
    changedByName: "Owner User",
    note: null,
    createdAt: "2026-01-01T10:00:00Z",
  },
  {
    id: 2,
    tripId: 42,
    fromStatus: "SUBMITTED",
    toStatus: "APPROVED",
    changedById: 2,
    changedByName: "Manager User",
    note: null,
    createdAt: "2026-02-02T10:00:00Z",
  },
];

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    if (Array.isArray(queryKey) && queryKey[0] === "trip-status-history") {
      return { data: historyItems, isFetching: false, dataUpdatedAt: 0 };
    }
    return { data: undefined, isLoading: false, isFetching: false, dataUpdatedAt: 0 };
  },
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

vi.mock("@workspace/api-client-react", () => ({
  useGetTrip: () => ({
    data: {
      id: 42,
      tripName: "Test Trip",
      status: "CLEARED",
      startDate: "2026-01-01",
      endDate: "2026-03-03",
      destination: null,
      projectCode: null,
      planEdited: false,
      ownerId: 1,
      ownerName: "Owner User",
      baseCurrency: "LAK",
      totalBudget: 1_000_000,
      totalSpent: 0,
      noBillLimitLak: null,
      categories: [],
      participants: [],
      exchangeRates: [],
      myRole: "OWNER",
    },
    isLoading: false,
  }),
  useGetTripTimeline: () => ({ data: [], isLoading: false }),
  useGetCurrentUser: () => ({
    data: { id: 1, fullName: "Owner User", role: "EMPLOYEE" },
  }),
  useTransitionTripStatus: () => ({ mutate: vi.fn(), isPending: false }),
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
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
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
vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children, open }: { children: React.ReactNode; open?: boolean }) =>
    open ? <div data-testid="alert-dialog">{children}</div> : null,
  AlertDialogTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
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
  AlertDialogCancel: ({ children }: { children: React.ReactNode }) => (
    <button>{children}</button>
  ),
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
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("date-fns", () => ({
  format: () => "01/01/2026 10:00",
}));

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: TripDetail } = await import("../detail");

/* ── Tests ───────────────────────────────────────────────────────────────── */

describe("TripDetail — status history sort order", () => {
  it("renders history entries oldest-first even when the API returns them in reverse order", () => {
    render(<TripDetail />);

    const panel = screen.getByTestId("trip-status-history");
    const items = panel.querySelectorAll("[data-testid^='history-item-']");

    expect(items).toHaveLength(4);

    const renderedIds = Array.from(items).map((el) =>
      el.getAttribute("data-testid")?.replace("history-item-", ""),
    );

    expect(renderedIds).toEqual(["0", "1", "2", "3"]);
  });

  it('renders the creation row (fromStatus === toStatus) as "ສ້າງແຜນ (<status>)"', () => {
    render(<TripDetail />);

    const panel = screen.getByTestId("trip-status-history");
    const creationItem = panel.querySelector("[data-testid='history-item-0']");

    expect(creationItem).not.toBeNull();
    expect(creationItem!.textContent).toContain("ສ້າງແຜນ (ຮ່າງ)");
    expect(creationItem!.textContent).toContain("Creator User");
  });

  it("renders the oldest entry first and newest entry last", () => {
    render(<TripDetail />);

    const panel = screen.getByTestId("trip-status-history");
    const items = panel.querySelectorAll("[data-testid^='history-item-']");

    const firstId = items[0].getAttribute("data-testid");
    const lastId  = items[items.length - 1].getAttribute("data-testid");

    expect(firstId).toBe("history-item-0");
    expect(lastId).toBe("history-item-3");
  });
});
