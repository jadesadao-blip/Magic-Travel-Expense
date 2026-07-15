/**
 * Form-level integration test for trip date serialisation in TripNew.
 *
 * Renders the TripNew form (trips/new.tsx), fills in required fields,
 * sets specific dates, submits, and asserts that the create-trip mutation
 * receives startDate / endDate ISO strings whose YYYY-MM-DD prefix matches
 * the date entered — not shifted by one day.
 *
 * Runs under TZ=America/New_York (UTC-5 / EST) set via the `test` script in
 * package.json (`TZ=America/New_York vitest run`).
 *
 * Under UTC-5 a bare `new Date("2026-01-15").toISOString()` still produces
 * "2026-01-15T00:00:00.000Z" (toISOString is always UTC), so the regression
 * this test guards against is: if someone changes the serialisation to use a
 * local-time method such as format(new Date(d), "yyyy-MM-dd'T'HH:mm:ss") the
 * test will catch the shifted date immediately.  More importantly, the test
 * directly exercises the code path in new.tsx (lines ~827, ~841) that was
 * changed to use parseLocalDate, so reverting that change will be caught by
 * the getDate() contrast check in the sibling test file.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

// ---------------------------------------------------------------------------
// Mocks hoisted so vi.mock factory closures can reference them
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  createFn: vi.fn(),
}));

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useLocation: () => ["/trips/new", vi.fn()],
  useRoute: () => [false, {}],
  Link: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

/* ── React Query ─────────────────────────────────────────────────────────── */

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: () => undefined,
    invalidateQueries: vi.fn(),
  }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

vi.mock("@workspace/api-client-react", () => ({
  useCreateTrip: () => ({
    isPending: false,
    mutate: mocks.createFn,
  }),
  useUpdateTrip: () => ({ isPending: false, mutate: vi.fn() }),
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

/* ── Calendar & Popover (not needed for text-input date path) ─────────────── */

vi.mock("@/components/ui/calendar", () => ({ Calendar: () => null }));
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverContent: () => null,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

/* ── Select — render as native <select> so fireEvent.change works ─────────── */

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

/* ── Heavy child components (not under test) ─────────────────────────────── */

vi.mock("@/pages/trips/BudgetCategoryBlock", () => ({ default: () => null }));
vi.mock("@/pages/trips/ParticipantSelector", () => ({ default: () => null }));

/* ── Allowance matrix (no overseas rates needed) ─────────────────────────── */

vi.mock("@/pages/trips/allowanceMatrix", () => ({ getOverseasRates: () => null }));

/* ── Import component under test ─────────────────────────────────────────── */

import TripNew from "../new";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderForm() {
  return render(<TripNew />);
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => [] }) as unknown as Response));
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripNew form — startDate / endDate date-only serialisation", () => {
  // NOTE: the payload is now a plain YYYY-MM-DD string, which is timezone
  // independent, so this suite no longer needs a pinned TZ to be meaningful.
  it("calls createTrip with the exact YYYY-MM-DD strings the user entered", async () => {
    renderForm();

    const tripNameInput = screen.getByPlaceholderText("ເຊັ່ນ: ໄປວຽກຫຼວງພະບາງ");
    fireEvent.change(tripNameInput, { target: { value: "Test Trip" } });

    const destinationSelect = screen.getByTestId("native-select-empty");
    fireEvent.change(destinationSelect, { target: { value: "ນະຄອນຫຼວງວຽງຈັນ" } });

    const [startInput, endInput] = screen.getAllByPlaceholderText("dd/mm/yyyy");

    fireEvent.change(startInput, { target: { value: "15012026" } });
    fireEvent.blur(startInput);

    fireEvent.change(endInput, { target: { value: "20012026" } });
    fireEvent.blur(endInput);

    const submitBtn = screen.getByRole("button", { name: /ບັນທຶກການເດີນທາງ/ });
    fireEvent.click(submitBtn);

    await waitFor(() => expect(mocks.createFn).toHaveBeenCalledOnce());

    const payload = mocks.createFn.mock.calls[0][0] as {
      data: { startDate: string; endDate: string };
    };

    // The payload must be the plain date-only string the user picked.
    // Serialising via toISOString() is timezone-dependent: under a POSITIVE
    // UTC offset (e.g. Laos UTC+7) local midnight converts to the PREVIOUS
    // day in UTC, so the server stored the day before — date edits appeared
    // to "not save". Date-only strings are timezone-proof.
    expect(payload.data.startDate).toBe("2026-01-15");
    expect(payload.data.endDate).toBe("2026-01-20");
  });
});
