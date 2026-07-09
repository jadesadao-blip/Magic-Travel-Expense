/**
 * Regression test for the trip-EDIT path (trips/new.tsx) preserving external /
 * consultant guest fields across a save → reload → re-edit round-trip.
 *
 * Background: the create path round-trips `participants` through POST /api/trips
 * and is well covered. The edit path was once silently dropping the guest fields
 * because the update branch (`editTripId` → `updateMutation.mutate`) did not send
 * `participants` at all. After the fix it sends them, so this test guards the
 * full round-trip:
 *   1. SAVE — external-guest participants restored from the edit prefill must
 *      appear in the PATCH /api/trips/:id payload with isExternalGuest /
 *      perDiemRate / levelNumber intact.
 *   2. RELOAD — feeding that exact saved payload back through the edit-restore
 *      path (the same `trip_prefill` channel the detail page uses to re-open a
 *      saved trip for editing) must restore the guest fields unchanged.
 *   3. RE-SAVE — saving again must still emit the guest fields, proving they
 *      survive an arbitrary number of edit cycles rather than just the first.
 *
 * The form enters edit mode via the `trip_prefill` sessionStorage entry
 * (source: "edit"), which is how the detail page hands an existing trip to the
 * form. Two cases are covered:
 *   - A guest WITH a chosen level-equivalent (levelNumber set, auto-calc rate).
 *   - A guest WITHOUT a level (levelNumber null, manually-entered rate).
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";

// ---------------------------------------------------------------------------
// Mocks hoisted so vi.mock factory closures can reference them
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  updateFn: vi.fn(),
  createFn: vi.fn(),
}));

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useLocation: () => ["/trips/new", vi.fn()],
  useRoute: () => [false, {}],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

/* ── React Query — all useQuery callers get empty data (employees, levels,
 *    overseas allowances, templates). empLoading=false so the participant
 *    restore effect runs. ────────────────────────────────────────────────── */

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: () => undefined,
    invalidateQueries: vi.fn(),
  }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

vi.mock("@workspace/api-client-react", () => ({
  useCreateTrip: () => ({ isPending: false, mutate: mocks.createFn }),
  useUpdateTrip: () => ({ isPending: false, mutate: mocks.updateFn }),
  useRequestUploadUrl: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useListMasterCategories: () => ({ data: [], isLoading: false }),
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  getListTripsQueryKey: () => ["trips"],
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetCurrentUserQueryKey: () => ["currentUser"],
  getGetTripQueryKey: (id: number) => ["trip", id],
  BUDGET_CURRENCIES: ["LAK", "USD", "THB"],
  EXCHANGE_RATE_CURRENCIES: ["USD", "CNY", "VND", "THB"],
  ExchangeRate: {},
  TripInputStatus: {},
}));

/* ── Toast ───────────────────────────────────────────────────────────────── */

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

/* ── Calendar & Popover (not needed for this test) ───────────────────────── */

vi.mock("@/components/ui/calendar", () => ({ Calendar: () => null }));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: () => null,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

/* ── Select — render native <select> ─────────────────────────────────────── */

vi.mock("@/components/ui/select", () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children?: React.ReactNode;
    onValueChange?: (v: string) => void;
    value?: string;
  }) => (
    <select
      value={value ?? ""}
      onChange={(e) => onValueChange?.(e.target.value)}
      data-testid={`native-select-${value || "empty"}`}
    >
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => <option value={value}>{children}</option>,
}));

/* ── Heavy children we don't drive: BudgetCategoryBlock is irrelevant here.
 *    ParticipantSelector is stubbed to mirror the restored participant set
 *    (including the guest fields) onto the DOM so the test can assert what the
 *    edit form actually restored after a reload. ─────────────────────────── */

vi.mock("@/pages/trips/BudgetCategoryBlock", () => ({ default: () => null }));
vi.mock("@/pages/trips/ParticipantSelector", () => ({
  default: ({
    participants,
  }: {
    participants: Array<{
      id: string;
      userId: number | null;
      userName: string;
      levelNumber: number | null;
      perDiemRate: number;
      isExternalGuest?: boolean;
    }>;
  }) => (
    <div data-testid="participants">
      {participants.map((p) => (
        <span
          key={p.id}
          data-testid="participant-name"
          data-username={p.userName}
          data-userid={String(p.userId)}
          data-level={String(p.levelNumber)}
          data-perdiem={String(p.perDiemRate)}
          data-external={String(p.isExternalGuest)}
        >
          {p.userName}
        </span>
      ))}
    </div>
  ),
}));

/* ── Allowance matrix (no overseas rates needed) ─────────────────────────── */

vi.mock("@/pages/trips/allowanceMatrix", () => ({ getOverseasRates: () => null }));

/* ── Import component under test ─────────────────────────────────────────── */

import TripNew from "../new";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TRIP_PREFILL_KEY = "trip_prefill";

type PrefillParticipant = {
  userId: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
  levelNumber: number | null;
  perDiemRate?: number | null;
  isExternalGuest?: boolean | null;
};

type UpdatePayloadParticipant = {
  userId: number | null;
  userName: string;
  role: string;
  accommodationRate: number;
  levelNumber: number | null;
  perDiemRate: number | null;
  isExternalGuest: boolean;
};

function seedEditPrefill(participants: PrefillParticipant[]) {
  sessionStorage.setItem(
    TRIP_PREFILL_KEY,
    JSON.stringify({
      source: "edit",
      editTripId: 42,
      tripName: "Existing Trip",
      destination: "ນະຄອນຫຼວງວຽງຈັນ",
      startDate: "2026-01-15T00:00:00.000Z",
      endDate: "2026-01-20T00:00:00.000Z",
      baseCurrency: "LAK",
      exchangeRates: [{ currency: "USD", rate: 22000 }],
      participants,
    }),
  );
}

/**
 * Render the edit form for the given prefill participants, wait for the
 * participant-restore effect to hydrate the form, capture what was restored,
 * submit, and capture the resulting PATCH payload. Cleans up its own render.
 */
async function renderEditCapture(prefillParticipants: PrefillParticipant[]): Promise<{
  restored: Array<{
    userName: string;
    userId: string | null;
    levelNumber: string | null;
    perDiemRate: string | null;
    isExternalGuest: string | null;
  }>;
  payload: UpdatePayloadParticipant[];
}> {
  mocks.updateFn.mockClear();
  sessionStorage.clear();
  seedEditPrefill(prefillParticipants);

  const view = render(<TripNew />);

  // Wait for the prefill-restore effect to hydrate the participant set.
  await waitFor(() =>
    expect(within(view.container).getAllByTestId("participant-name").length).toBeGreaterThan(0),
  );

  const restored = within(view.container)
    .getAllByTestId("participant-name")
    .map((el) => ({
      userName: el.getAttribute("data-username") ?? "",
      userId: el.getAttribute("data-userid"),
      levelNumber: el.getAttribute("data-level"),
      perDiemRate: el.getAttribute("data-perdiem"),
      isExternalGuest: el.getAttribute("data-external"),
    }));

  // The submit button label switches to the edit wording once editTripId is set.
  const submitBtn = within(view.container).getByRole("button", {
    name: "ບັນທຶກການປ່ຽນແປງ",
  });
  fireEvent.click(submitBtn);

  await waitFor(() => expect(mocks.updateFn).toHaveBeenCalledOnce());

  const payload = mocks.updateFn.mock.calls[0][0] as {
    tripId: number;
    data: { participants: UpdatePayloadParticipant[] };
  };
  expect(payload.tripId).toBe(42);

  view.unmount();
  return { restored, payload: payload.data.participants };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => [] }) as unknown as Response),
  );
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripNew edit — external-guest fields survive the save → reload → re-edit round-trip", () => {
  it("preserves an external guest WITH a chosen level-equivalent across save and reload", async () => {
    // ── 1) SAVE ──────────────────────────────────────────────────────────
    const first = await renderEditCapture([
      {
        userId: null,
        userName: "Consultant A",
        role: "GUEST",
        accommodationRate: 300_000,
        levelNumber: 5,
        perDiemRate: 150_000,
        isExternalGuest: true,
      },
    ]);

    const savedGuest = first.payload.find((p) => p.userName === "Consultant A");
    expect(savedGuest).toBeDefined();
    expect(savedGuest!.userId).toBeNull();
    expect(savedGuest!.isExternalGuest).toBe(true);
    expect(savedGuest!.levelNumber).toBe(5);
    expect(savedGuest!.perDiemRate).toBe(150_000);

    // ── 2) RELOAD — feed the exact saved payload back through the edit path ─
    const second = await renderEditCapture(first.payload);

    const reloaded = second.restored.find((p) => p.userName === "Consultant A");
    expect(reloaded).toBeDefined();
    expect(reloaded!.userId).toBe("null");
    expect(reloaded!.isExternalGuest).toBe("true");
    expect(reloaded!.levelNumber).toBe("5");
    expect(reloaded!.perDiemRate).toBe("150000");

    // ── 3) RE-SAVE — guest fields still present after the second edit cycle ─
    const reSavedGuest = second.payload.find((p) => p.userName === "Consultant A");
    expect(reSavedGuest).toBeDefined();
    expect(reSavedGuest!.userId).toBeNull();
    expect(reSavedGuest!.isExternalGuest).toBe(true);
    expect(reSavedGuest!.levelNumber).toBe(5);
    expect(reSavedGuest!.perDiemRate).toBe(150_000);
  });

  it("preserves an external guest WITHOUT a level (manual rate) across save and reload", async () => {
    // ── 1) SAVE ──────────────────────────────────────────────────────────
    const first = await renderEditCapture([
      {
        userId: null,
        userName: "Consultant B",
        role: "GUEST",
        accommodationRate: 0,
        levelNumber: null,
        perDiemRate: 250_000,
        isExternalGuest: true,
      },
    ]);

    const savedGuest = first.payload.find((p) => p.userName === "Consultant B");
    expect(savedGuest).toBeDefined();
    expect(savedGuest!.userId).toBeNull();
    expect(savedGuest!.isExternalGuest).toBe(true);
    expect(savedGuest!.levelNumber).toBeNull();
    expect(savedGuest!.perDiemRate).toBe(250_000);

    // ── 2) RELOAD ──────────────────────────────────────────────────────────
    const second = await renderEditCapture(first.payload);

    const reloaded = second.restored.find((p) => p.userName === "Consultant B");
    expect(reloaded).toBeDefined();
    expect(reloaded!.userId).toBe("null");
    expect(reloaded!.isExternalGuest).toBe("true");
    expect(reloaded!.levelNumber).toBe("null");
    expect(reloaded!.perDiemRate).toBe("250000");

    // ── 3) RE-SAVE ─────────────────────────────────────────────────────────
    const reSavedGuest = second.payload.find((p) => p.userName === "Consultant B");
    expect(reSavedGuest).toBeDefined();
    expect(reSavedGuest!.userId).toBeNull();
    expect(reSavedGuest!.isExternalGuest).toBe(true);
    expect(reSavedGuest!.levelNumber).toBeNull();
    expect(reSavedGuest!.perDiemRate).toBe(250_000);
  });
});
