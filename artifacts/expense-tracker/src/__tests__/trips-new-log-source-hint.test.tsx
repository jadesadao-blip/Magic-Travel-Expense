/**
 * Tests that the log-source hint (rateLoggedAt[idx]) on the new/edit-trip form
 * (pages/trips/new.tsx) stays accurate across live-rate delivery, currency
 * switching, and manual edits.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Each exchange-rate row shows a hint like "ຈາກ: 7/06" beneath the input when
 * the rate was seeded from an exchange-log entry. There are three independent
 * code paths that set or clear this hint:
 *
 *   1. A useEffect that applies live rates once `prefillApplied` becomes true.
 *   2. The currency-selector onValueChange handler (per-row currency switch).
 *   3. The rate input onChange handler (manual edit clears the hint).
 *
 * Without tests these paths can silently regress — e.g. a dep-array change
 * can stop the effect from firing, or the `setBudgetRateLoggedAt(null)` call
 * in onChange can be dropped. The hints are identified via
 * `data-testid="hint-rate-logged-at-{idx}"` so each row's hint can be checked
 * independently of sibling rows.
 *
 * Covered
 *   ✓ Hint appears (row 0 = USD) after live rates load with loggedAt
 *   ✓ Hint absent for row 0 (USD) when only row 1's currency (CNY) is in live rates
 *   ✓ No hints when live rates are empty (static default path)
 *   ✓ Hint clears when the user types into the rate input
 *   ✓ Hint appears when the currency selector switches to a currency in live rates
 *   ✓ Hint clears when the currency selector switches away from a live-rated currency
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { tripNewLo } from "@/i18n/strings/tripNew";
import { commonLo } from "@/i18n/strings/common";

// ── hoisted mock state so each test can configure live-rates ─────────────────

const liveRates = vi.hoisted(() => ({
  response: [] as Array<{ currency: string; rate: number; loggedAt: string }>,
  isLoading: false,
}));

// ── mocks ───────────────────────────────────────────────────────────────────

vi.mock("lucide-react", () => ({
  Plus: () => <span data-testid="icon-plus" />,
  Trash2: () => null,
  ArrowLeft: () => null,
  MapPin: () => null,
  Globe: () => null,
  LayoutTemplate: () => null,
  CalendarIcon: () => null,
  RefreshCw: () => null,
  AlertTriangle: () => null,
  Loader2: () => null,
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="card">{children}</div>
  ),
  CardContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({
    children,
    ...p
  }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...p}>{children}</label>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    type,
    ...p
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean }) => (
    <button onClick={onClick} type={type ?? "button"} {...p}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/ui/select", () => {
  const Ctx = React.createContext<{ onValueChange: (v: string) => void }>({
    onValueChange: () => {},
  });
  return {
    Select: ({
      onValueChange,
      children,
    }: {
      value: string;
      onValueChange: (v: string) => void;
      children: React.ReactNode;
    }) => <Ctx.Provider value={{ onValueChange }}>{children}</Ctx.Provider>,
    SelectTrigger: ({
      children,
      ...p
    }: React.HTMLAttributes<HTMLDivElement>) => <div {...p}>{children}</div>,
    SelectValue: () => null,
    SelectContent: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    SelectItem: ({
      value,
      children,
    }: {
      value: string;
      children: React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button
          type="button"
          data-testid={`select-item-${value}`}
          onClick={() => ctx.onValueChange(value)}
        >
          {children}
        </button>
      );
    },
  };
});

vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverTrigger: ({
    children,
  }: {
    children: React.ReactNode;
    asChild?: boolean;
  }) => <>{children}</>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/ui/calendar", () => ({
  Calendar: () => null,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: { tripNew: tripNewLo, common: commonLo },
    lang: "lo",
  }),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/trips/new", vi.fn()],
}));

vi.mock("@/lib/date", () => ({
  parseLocalDate: (s: string) => new Date(s),
}));

vi.mock("@/constants/destinations", () => ({
  DESTINATION_LIST: [],
  getCountryCodePreview: () => null,
  localizeDestination: (d: string) => d,
}));

vi.mock("@dnd-kit/core", () => ({
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  closestCenter: vi.fn(),
  PointerSensor: class {},
  TouchSensor: class {},
  useSensor: vi.fn().mockReturnValue({}),
  useSensors: vi.fn().mockReturnValue([]),
}));

vi.mock("@dnd-kit/sortable", () => ({
  SortableContext: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  verticalListSortingStrategy: {},
  arrayMove: vi.fn((arr: unknown[], from: number, to: number) => {
    const next = [...arr];
    next.splice(to, 0, next.splice(from, 1)[0]);
    return next;
  }),
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    transform: null,
    transition: null,
    isDragging: false,
  }),
}));

vi.mock("@dnd-kit/modifiers", () => ({
  restrictToVerticalAxis: vi.fn(),
  restrictToWindowEdges: vi.fn(),
}));

vi.mock("@workspace/perdiem-rules", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/perdiem-rules")>();
  return {
    PER_DIEM_PRESIDENT_REDUCTION: 0.7,
    isPresidentLevel: () => false,
    isFemaleParticipant: () => false,
    appliesPerDiemReduction: () => false,
    // Real implementation: the whole point of the shared lib is that no test
    // or app code carries its own copy of the name-marker regex.
    stripPerDiemNameMarkers: actual.stripPerDiemNameMarkers,
  };
});

vi.mock("@/pages/trips/BudgetCategoryBlock", () => ({
  default: () => <div data-testid="budget-block" />,
}));

vi.mock("@/pages/trips/ParticipantSelector", () => ({
  default: () => <div data-testid="participant-selector" />,
}));

vi.mock("@/pages/trips/allowanceMatrix", () => ({
  getOverseasRates: () => null,
}));

vi.mock("@workspace/api-client-react", () => ({
  customFetch: () => Promise.resolve([]),
  useCreateTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTrip: () => ({ mutate: vi.fn(), isPending: false }),
  useRequestUploadUrl: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useListMasterCategories: () => ({ data: [], isLoading: false }),
  useGetCurrentUser: () => ({ data: { role: "USER" }, isLoading: false }),
  getListTripsQueryKey: () => ["trips"],
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetCurrentUserQueryKey: () => ["current-user"],
  getGetTripQueryKey: (id: number) => ["trip", id],
  BUDGET_CURRENCIES: ["LAK", "USD", "CNY", "VND"] as const,
  EXCHANGE_RATE_CURRENCIES: [
    "USD",
    "CNY",
    "VND",
    "THB",
    "EUR",
    "JPY",
    "KRW",
    "SGD",
    "MMK",
  ] as const,
  ExchangeRate: undefined,
  TripInputStatus: undefined,
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: vi.fn().mockReturnValue(undefined),
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    if (String(queryKey[0]) === "/api/exchange-rates/latest") {
      return { data: liveRates.response, isLoading: liveRates.isLoading };
    }
    return {
      data: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    };
  },
}));

// Import AFTER all mocks
import TripNew from "@/pages/trips/new";

// ── helpers ──────────────────────────────────────────────────────────────────

/**
 * Render and flush both effects:
 *   1. prefill effect → sets prefillApplied=true
 *   2. live-rates effect → reads liveLogRates and sets rateLoggedAt
 */
async function renderAndSettle() {
  render(<TripNew />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/**
 * Returns the hint element for a given rate row index, or null if absent.
 * Uses the data-testid added to each hint <p> so row hints are unambiguous.
 */
function queryRowHint(idx: number): HTMLElement | null {
  return screen.queryByTestId(`hint-rate-logged-at-${idx}`);
}

/**
 * Click a SelectItem for the exchange-rate currency selector in rate row `rowIdx`.
 *
 * The Select mock renders all SelectItems in the DOM. In TripNew's render the
 * only currency Selects are the per-row exchange-rate Selects — `baseCurrency`
 * is passed to the mocked BudgetCategoryBlock and never renders a direct Select
 * here. With FALLBACK_RATES providing 3 initial rows (USD, CNY, VND), there are
 * exactly 3 instances of each EXCHANGE_RATE_CURRENCIES item in the DOM.
 *
 * Order: [row0, row1, row2] for every currency.
 */
function clickRateCurrencyItem(currency: string, rowIdx = 0) {
  const items = screen.getAllByTestId(`select-item-${currency}`);
  fireEvent.click(items[rowIdx]);
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("TripNew — log-source hint accuracy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    liveRates.response = [];
    liveRates.isLoading = false;
  });

  it("shows the hint for row 0 (USD) after live rates load with a loggedAt", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-07" },
    ];

    await renderAndSettle();

    // The live-rates effect matches USD (FALLBACK_RATES[0]) → sets rateLoggedAt[0].
    await waitFor(
      () => expect(queryRowHint(0)).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(queryRowHint(0)).toHaveTextContent("7/06");
  });

  it("does NOT show a hint for row 0 (USD) when only row 1's currency (CNY) is in live rates", async () => {
    // CNY is in live rates → row 1 (CNY, FALLBACK_RATES[1]) gets loggedAt.
    // Row 0 (USD) is absent from live rates → rateLoggedAt[0] stays null.
    liveRates.response = [
      { currency: "CNY", rate: 3200, loggedAt: "2026-06-07" },
    ];

    await renderAndSettle();
    await act(async () => { await Promise.resolve(); });

    expect(queryRowHint(0)).not.toBeInTheDocument();
    // Row 1's hint IS present (correct behaviour — not the concern of this test).
    expect(queryRowHint(1)).toBeInTheDocument();
  });

  it("shows no hints at all when live rates are empty (static default path)", async () => {
    liveRates.response = [];

    await renderAndSettle();

    expect(queryRowHint(0)).not.toBeInTheDocument();
    expect(queryRowHint(1)).not.toBeInTheDocument();
    expect(queryRowHint(2)).not.toBeInTheDocument();
  });

  it("clears row 0's hint when the user manually edits the rate input", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-10" },
    ];

    await renderAndSettle();

    await waitFor(() => expect(queryRowHint(0)).toBeInTheDocument(), {
      timeout: 3000,
    });

    // Manual edit → onChange calls setRateLoggedAt with null at idx 0.
    const rateInput = screen.getByTestId("input-rate-value-0");
    fireEvent.change(rateInput, { target: { value: "25000" } });

    expect(queryRowHint(0)).not.toBeInTheDocument();
  });

  it("sets row 0's hint when its currency is switched to a currency present in live rates", async () => {
    // Only CNY is in live rates. Initially row 0 = USD (no hint).
    liveRates.response = [
      { currency: "CNY", rate: 3200, loggedAt: "2026-06-15" },
    ];

    await renderAndSettle();
    await act(async () => { await Promise.resolve(); });

    // Row 0 (USD) starts with no hint.
    expect(queryRowHint(0)).not.toBeInTheDocument();

    // Switch row 0's currency from USD → CNY.
    clickRateCurrencyItem("CNY", 0);

    // The onValueChange handler finds CNY in liveLogRates and sets loggedAt.
    await waitFor(
      () => expect(queryRowHint(0)).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(queryRowHint(0)).toHaveTextContent("15/06");
  });

  it("clears row 0's hint when its currency is switched to a currency absent from live rates", async () => {
    liveRates.response = [
      { currency: "USD", rate: 24000, loggedAt: "2026-06-07" },
    ];

    await renderAndSettle();

    // Row 0 (USD) has a hint after live rates load.
    await waitFor(() => expect(queryRowHint(0)).toBeInTheDocument(), {
      timeout: 3000,
    });

    // Switch row 0 currency to THB — no live rate exists for THB.
    clickRateCurrencyItem("THB", 0);

    expect(queryRowHint(0)).not.toBeInTheDocument();
  });
});

// ── per-currency default prefill on currency switch ─────────────────────────

function rateInputValue(idx: number): string {
  return (screen.getByTestId(`input-rate-value-${idx}`) as HTMLInputElement)
    .value;
}

describe("TripNew — per-currency default rate on currency switch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    liveRates.response = [];
    liveRates.isLoading = false;
  });

  it("prefills the THB fallback (not the USD rate) when row 0 switches USD → THB", async () => {
    await renderAndSettle();

    // Row 0 starts as USD with the auto-seeded 22,000.00 default.
    expect(rateInputValue(0)).toBe("22,000.00");

    clickRateCurrencyItem("THB", 0);

    // Must be THB's own fallback — never the carried-over USD value.
    expect(rateInputValue(0)).toBe("620.00");
  });

  it("prefills each supported currency's own fallback when switching through them", async () => {
    await renderAndSettle();

    clickRateCurrencyItem("JPY", 0);
    expect(rateInputValue(0)).toBe("145.00");

    clickRateCurrencyItem("KRW", 0);
    expect(rateInputValue(0)).toBe("16.00");

    clickRateCurrencyItem("EUR", 0);
    expect(rateInputValue(0)).toBe("24,000.00");
  });

  it("prefers the live log rate over the static fallback", async () => {
    liveRates.response = [
      { currency: "THB", rate: 655, loggedAt: "2026-07-01" },
    ];

    await renderAndSettle();
    await act(async () => { await Promise.resolve(); });

    clickRateCurrencyItem("THB", 0);

    expect(rateInputValue(0)).toBe("655.00");
    expect(queryRowHint(0)).toBeInTheDocument();
  });

  it("clears the field when switching to a currency with no live rate and no fallback", async () => {
    await renderAndSettle();

    // MMK exists in the picker mock but has no entry in DEFAULT_EXCHANGE_RATES.
    clickRateCurrencyItem("MMK", 0);

    expect(rateInputValue(0)).toBe("");
  });

  it("preserves a hand-typed rate when switching currency", async () => {
    await renderAndSettle();

    const rateInput = screen.getByTestId("input-rate-value-0");
    fireEvent.change(rateInput, { target: { value: "25000" } });

    clickRateCurrencyItem("THB", 0);

    expect(rateInputValue(0)).toBe("25000");
  });

  it("prefills the new currency's fallback when the field was manually cleared", async () => {
    await renderAndSettle();

    const rateInput = screen.getByTestId("input-rate-value-0");
    fireEvent.change(rateInput, { target: { value: "" } });

    clickRateCurrencyItem("THB", 0);

    expect(rateInputValue(0)).toBe("620.00");
  });
});
