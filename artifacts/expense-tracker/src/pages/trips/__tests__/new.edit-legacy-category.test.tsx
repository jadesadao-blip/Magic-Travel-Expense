/**
 * Regression test for the trip-EDIT path (trips/new.tsx) preserving stored
 * category names that are no longer in the master category list.
 *
 * User report (Lao): opening "edit plan" forced some data to be re-entered.
 * Root cause: the prefill coerced any stored categoryName absent from the
 * master list to categoryNames[0], silently re-bucketing legacy rows. The
 * prefill must keep the stored name and the save payload must round-trip it.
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
  useListMasterCategories: () => ({
    data: [{ name: "ເງິນແຮ", suggestionsMode: "text", subItemSuggestions: [] }],
    isLoading: false,
  }),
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
// A legacy bilingual name NOT present in the (mocked) master list.
const LEGACY_CATEGORY = "V. ເງິນແຮ (Advance Cash)";

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => [] }) as unknown as Response),
  );
});

describe("TripNew edit — legacy category name preservation", () => {
  it("keeps a stored category name absent from the master list and round-trips it on save", async () => {
    sessionStorage.setItem(
      TRIP_PREFILL_KEY,
      JSON.stringify({
        source: "edit",
        editTripId: 42,
        tripName: "Existing Trip",
        destination: "ນະຄອນຫຼວງວຽງຈັນ",
        startDate: "2026-01-15",
        endDate: "2026-01-20",
        baseCurrency: "LAK",
        exchangeRates: [{ currency: "USD", rate: 22000 }],
        categories: [
          {
            categoryName: LEGACY_CATEGORY,
            subItem: "ຄ່າອື່ນໆ",
            allocatedAmount: 500000,
            currency: "LAK",
          },
        ],
        participants: [],
      }),
    );

    const view = render(<TripNew />);

    const submitBtn = await waitFor(() =>
      within(view.container).getByRole("button", { name: "ບັນທຶກການປ່ຽນແປງ" }),
    );
    fireEvent.click(submitBtn);
    await waitFor(() => expect(mocks.updateFn).toHaveBeenCalledOnce());

    const payload = mocks.updateFn.mock.calls[0][0] as {
      data: {
        replaceCategories: { categoryName: string; subItem?: string }[];
        startDate: string;
        endDate: string;
      };
    };
    // The legacy name must survive untouched — not be re-bucketed to the
    // first master category.
    expect(
      payload.data.replaceCategories.map((c) => c.categoryName),
    ).toContain(LEGACY_CATEGORY);
    // And the dates round-trip as plain date-only strings.
    expect(payload.data.startDate).toBe("2026-01-15");
    expect(payload.data.endDate).toBe("2026-01-20");
    view.unmount();
  });
});
