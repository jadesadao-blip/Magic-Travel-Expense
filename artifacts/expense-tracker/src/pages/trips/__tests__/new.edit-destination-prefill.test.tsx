/**
 * Regression test for the trip-EDIT path (trips/new.tsx) restoring the
 * previously chosen destination.
 *
 * User report (Lao): opening "edit plan" on an existing trip lost the selected
 * destination country — the form fell back to the domestic default with an
 * empty destination select. This test drives the same `trip_prefill`
 * sessionStorage channel the detail page uses and asserts:
 *   - an international destination restores destType="international" AND the
 *     stored country stays selected;
 *   - a domestic province restores destType="domestic" with the province
 *     selected;
 *   - saving the edit sends the restored destination back in the PATCH payload.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";

const mocks = vi.hoisted(() => ({
  updateFn: vi.fn(),
  createFn: vi.fn(),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/trips/new", vi.fn()],
  useRoute: () => [false, {}],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: () => undefined,
    invalidateQueries: vi.fn(),
  }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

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

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/ui/calendar", () => ({ Calendar: () => null }));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: () => null,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

/* Select — render native <select>; the destination select is identified by its
 * option set (country / province labels). */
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
    <select data-testid="mock-select" value={value ?? ""} onChange={(e) => onValueChange?.(e.target.value)}>
      <option value="" />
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

vi.mock("@/pages/trips/BudgetCategoryBlock", () => ({ default: () => null }));
vi.mock("@/pages/trips/ParticipantSelector", () => ({ default: () => null }));
vi.mock("@/pages/trips/allowanceMatrix", () => ({ getOverseasRates: () => null }));

import TripNew from "../new";

const TRIP_PREFILL_KEY = "trip_prefill";
const SINGAPORE = "ສິງກະໂປ (Singapore)";
const VIENTIANE = "ນະຄອນຫຼວງວຽງຈັນ";

function seedEditPrefill(destination: string) {
  sessionStorage.setItem(
    TRIP_PREFILL_KEY,
    JSON.stringify({
      source: "edit",
      editTripId: 42,
      tripName: "Existing Trip",
      destination,
      startDate: "2026-01-15T00:00:00.000Z",
      endDate: "2026-01-20T00:00:00.000Z",
      baseCurrency: "LAK",
      exchangeRates: [{ currency: "USD", rate: 22000 }],
      participants: [],
    }),
  );
}

/** The destination <select> is the one offering the given option value. */
function destinationSelect(container: HTMLElement, optionValue: string) {
  const selects = within(container).getAllByTestId("mock-select");
  const match = selects.find((s) =>
    Array.from((s as HTMLSelectElement).options).some((o) => o.value === optionValue),
  );
  expect(match, `a select offering option "${optionValue}"`).toBeDefined();
  return match as HTMLSelectElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => [] }) as unknown as Response),
  );
});

describe("TripNew edit — destination prefill", () => {
  it("restores an international destination (country stays selected) and re-sends it on save", async () => {
    seedEditPrefill(SINGAPORE);
    const view = render(<TripNew />);

    await waitFor(() => {
      const sel = destinationSelect(view.container, SINGAPORE);
      expect(sel.value).toBe(SINGAPORE);
    });

    const submitBtn = within(view.container).getByRole("button", {
      name: "ບັນທຶກການປ່ຽນແປງ",
    });
    fireEvent.click(submitBtn);
    await waitFor(() => expect(mocks.updateFn).toHaveBeenCalledOnce());
    const payload = mocks.updateFn.mock.calls[0][0] as {
      tripId: number;
      data: { destination?: string };
    };
    expect(payload.tripId).toBe(42);
    expect(payload.data.destination).toBe(SINGAPORE);
    view.unmount();
  });

  it("restores a domestic province", async () => {
    seedEditPrefill(VIENTIANE);
    const view = render(<TripNew />);

    await waitFor(() => {
      const sel = destinationSelect(view.container, VIENTIANE);
      expect(sel.value).toBe(VIENTIANE);
    });
    view.unmount();
  });

  it("keeps a legacy free-text destination visible (offered as an extra option) and re-sends it on save", async () => {
    // Legacy trips (created before the fixed list, or via mobile's free-text
    // input) carry values like "Bangkok" that are in neither option list. The
    // select must still display them instead of rendering blank.
    const LEGACY = "Bangkok";
    seedEditPrefill(LEGACY);
    const view = render(<TripNew />);

    await waitFor(() => {
      const sel = destinationSelect(view.container, LEGACY);
      expect(sel.value).toBe(LEGACY);
    });

    const submitBtn = within(view.container).getByRole("button", {
      name: "ບັນທຶກການປ່ຽນແປງ",
    });
    fireEvent.click(submitBtn);
    await waitFor(() => expect(mocks.updateFn).toHaveBeenCalledOnce());
    const payload = mocks.updateFn.mock.calls[0][0] as {
      data: { destination?: string };
    };
    expect(payload.data.destination).toBe(LEGACY);
    view.unmount();
  });
});
