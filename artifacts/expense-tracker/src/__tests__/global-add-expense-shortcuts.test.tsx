/**
 * Tests the FAB (GlobalAddExpense) trip-count shortcuts, including the
 * open-while-loading transition:
 *
 *   - Click while trips query is pending → picker opens with the loading
 *     spinner (testid picker-trips-loading).
 *   - Query resolves with 0 trips → picker closes, "create a trip first"
 *     dialog appears.
 *   - Query resolves with exactly 1 trip → expense-modal path is taken
 *     (picker closes, trip detail is fetched and the modal opens).
 *   - Query resolves with 2+ trips → picker stays open, list fills in,
 *     spinner disappears.
 *
 * Also covers the already-resolved paths (0 / 1 / 2+ trips before click),
 * since a regression there would strand users the same way.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

// ── hoisted mock state ───────────────────────────────────────────────────────

type MockTrip = {
  id: number;
  tripName: string;
  destination?: string;
  ownerId: number;
};

const apiState = vi.hoisted(() => ({
  // undefined = query pending (tripsLoading in the component)
  tripsPage: undefined as { data: MockTrip[] } | undefined,
  currentUser: { id: 1, role: "USER" } as { id: number; role: string },
  tripDetail: undefined as { id: number; tripName: string } | undefined,
  listeners: new Set<() => void>(),
  notify() {
    for (const l of this.listeners) l();
  },
}));

// ── mocks ───────────────────────────────────────────────────────────────────

vi.mock("lucide-react", () => ({
  Plus: () => <span data-testid="icon-plus" />,
  Plane: () => null,
  Loader2: () => null,
  MapPin: () => null,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open?: boolean;
    onOpenChange?: (o: boolean) => void;
    children: React.ReactNode;
  }) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    ...p
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" onClick={onClick} {...p}>
      {children}
    </button>
  ),
}));

const toastSpy = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/i18n", async () => {
  const { modalMiscLo } = await import("@/i18n/strings/modalMisc");
  const { commonLo } = await import("@/i18n/strings/common");
  return {
    useI18n: () => ({
      t: { modalMisc: modalMiscLo, common: commonLo },
      lang: "lo",
    }),
  };
});

const setLocationSpy = vi.hoisted(() => vi.fn());
vi.mock("wouter", () => ({
  useLocation: () => ["/", setLocationSpy],
}));

vi.mock("@/constants/destinations", () => ({
  localizeDestination: (d: string) => d,
}));

vi.mock("@/components/ExpenseEntryModal", () => ({
  default: ({ trip, open }: { trip: { id: number }; open: boolean }) =>
    open ? (
      <div data-testid={`expense-entry-modal-${trip.id}`}>expense modal</div>
    ) : null,
}));

vi.mock("@workspace/api-client-react", () => {
  // A tiny subscription so tests can flip apiState and re-render the hook
  // consumers, emulating a resolving react-query fetch.
  function useApiState() {
    const [, force] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
      apiState.listeners.add(force);
      return () => {
        apiState.listeners.delete(force);
      };
    }, []);
  }
  return {
    useListTrips: () => {
      useApiState();
      return { data: apiState.tripsPage };
    },
    useGetCurrentUser: () => {
      useApiState();
      return { data: apiState.currentUser };
    },
    useGetTrip: (id: number, opts?: { query?: { enabled?: boolean } }) => {
      useApiState();
      if (!opts?.query?.enabled) return { data: undefined };
      return { data: { id, tripName: `Trip ${id}` } };
    },
    getListTripsQueryKey: () => ["trips"],
    getGetTripQueryKey: (id: number) => ["trip", id],
    getGetCurrentUserQueryKey: () => ["current-user"],
  };
});

// Import AFTER all mocks
import GlobalAddExpense from "@/components/GlobalAddExpense";
import { modalMiscLo } from "@/i18n/strings/modalMisc";

// ── helpers ──────────────────────────────────────────────────────────────────

const trip = (id: number, name = `Trip ${id}`): MockTrip => ({
  id,
  tripName: name,
  destination: "Vientiane Capital",
  ownerId: 1,
});

function clickFab() {
  fireEvent.click(screen.getByTestId("fab-add-expense-global"));
}

async function resolveTrips(trips: MockTrip[]) {
  await act(async () => {
    apiState.tripsPage = { data: trips };
    apiState.notify();
    await Promise.resolve();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("GlobalAddExpense — FAB shortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiState.tripsPage = undefined;
    apiState.currentUser = { id: 1, role: "USER" };
    apiState.listeners.clear();
  });

  describe("click while trips are still loading", () => {
    it("opens the picker with the loading spinner", () => {
      render(<GlobalAddExpense />);
      clickFab();

      expect(screen.getByTestId("picker-trips-loading")).toBeInTheDocument();
      expect(
        screen.getByText(modalMiscLo.selectTripTitle),
      ).toBeInTheDocument();
    });

    it("0 trips resolve → picker closes and the no-trips dialog appears", async () => {
      render(<GlobalAddExpense />);
      clickFab();
      expect(screen.getByTestId("picker-trips-loading")).toBeInTheDocument();

      await resolveTrips([]);

      await waitFor(() =>
        expect(
          screen.getByText(modalMiscLo.createTripFirstTitle),
        ).toBeInTheDocument(),
      );
      expect(
        screen.queryByTestId("picker-trips-loading"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(modalMiscLo.selectTripTitle),
      ).not.toBeInTheDocument();
      // CTA navigates to the create-trip page
      fireEvent.click(screen.getByTestId("no-trips-create-trip-cta"));
      expect(setLocationSpy).toHaveBeenCalledWith("/trips/new");
    });

    it("1 trip resolves → picker closes and the expense modal opens for it", async () => {
      render(<GlobalAddExpense />);
      clickFab();
      expect(screen.getByTestId("picker-trips-loading")).toBeInTheDocument();

      await resolveTrips([trip(7)]);

      await waitFor(() =>
        expect(screen.getByTestId("expense-entry-modal-7")).toBeInTheDocument(),
      );
      expect(
        screen.queryByText(modalMiscLo.selectTripTitle),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(modalMiscLo.createTripFirstTitle),
      ).not.toBeInTheDocument();
    });

    it("2+ trips resolve → picker stays open, list fills in, spinner gone", async () => {
      render(<GlobalAddExpense />);
      clickFab();
      expect(screen.getByTestId("picker-trips-loading")).toBeInTheDocument();

      await resolveTrips([trip(1, "Trip A"), trip(2, "Trip B")]);

      await waitFor(() =>
        expect(screen.getByTestId("picker-trip-1")).toBeInTheDocument(),
      );
      expect(screen.getByTestId("picker-trip-2")).toBeInTheDocument();
      expect(
        screen.queryByTestId("picker-trips-loading"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(modalMiscLo.selectTripTitle),
      ).toBeInTheDocument();

      // Picking a trip opens the expense modal
      fireEvent.click(screen.getByTestId("picker-trip-2"));
      await waitFor(() =>
        expect(screen.getByTestId("expense-entry-modal-2")).toBeInTheDocument(),
      );
      expect(
        screen.queryByText(modalMiscLo.selectTripTitle),
      ).not.toBeInTheDocument();
    });
  });

  describe("click after trips already resolved", () => {
    it("0 trips → no-trips dialog opens directly, no picker", async () => {
      render(<GlobalAddExpense />);
      await resolveTrips([]);

      clickFab();

      expect(
        screen.getByText(modalMiscLo.createTripFirstTitle),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(modalMiscLo.selectTripTitle),
      ).not.toBeInTheDocument();
    });

    it("1 trip → expense modal opens directly, no picker", async () => {
      render(<GlobalAddExpense />);
      await resolveTrips([trip(9)]);

      clickFab();

      await waitFor(() =>
        expect(screen.getByTestId("expense-entry-modal-9")).toBeInTheDocument(),
      );
      expect(
        screen.queryByText(modalMiscLo.selectTripTitle),
      ).not.toBeInTheDocument();
    });

    it("2+ trips → picker opens with the trip list, no spinner", async () => {
      render(<GlobalAddExpense />);
      await resolveTrips([trip(1), trip(2), trip(3)]);

      clickFab();

      expect(screen.getByText(modalMiscLo.selectTripTitle)).toBeInTheDocument();
      expect(screen.getByTestId("picker-trip-1")).toBeInTheDocument();
      expect(screen.getByTestId("picker-trip-3")).toBeInTheDocument();
      expect(
        screen.queryByTestId("picker-trips-loading"),
      ).not.toBeInTheDocument();
    });
  });
});
