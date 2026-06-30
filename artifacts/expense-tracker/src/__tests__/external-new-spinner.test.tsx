/**
 * Tests that the external new-trip form shows a Loader2 spinner next to the
 * budget-rate label while live rates are loading, and hides it once data arrives.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The component renders (inside the {isForeign && …} block):
 *
 *   {isLiveRatesLoading && (
 *     <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />
 *   )}
 *
 * A future JSX/CSS refactor could accidentally remove the spinner or keep it
 * stuck. These tests lock that behaviour in place.
 *
 * NOTE: The spinner is only rendered when a foreign currency (non-LAK) is
 * selected. The tests click "USD" first to make the section visible.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";

// ---------------------------------------------------------------------------
// Mocks — registered before the component is imported
// ---------------------------------------------------------------------------

// Render Loader2 as a testable element instead of the real SVG icon.
vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Plus: () => null,
  Trash2: () => null,
  Loader2: () => <span data-testid="live-rates-spinner" />,
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({ children, ...p }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...p}>{children}</label>
  ),
}));

// Radix Select stub: each SelectItem is a clickable button that calls onValueChange.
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

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: { external: externalLo } }),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/external/trips/new", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({
    mutateAsync: vi.fn().mockResolvedValue({ id: 7 }),
    isPending: false,
  }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

// We control isLoading via this variable, updated before each test.
let mockIsLoading = true;
let mockData: Array<{ currency: string; rate: number; loggedAt: string }> = [];

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
  useQuery: () => ({ data: mockData, isLoading: mockIsLoading }),
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks
// ---------------------------------------------------------------------------

import ExternalTripNew from "@/pages/external/new";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ExternalTripNew — live-rates spinner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the spinner while exchange rates are loading", async () => {
    mockIsLoading = true;
    mockData = [];

    render(<ExternalTripNew />);

    // Switch to a foreign currency so the rate section (and spinner) renders.
    await act(async () => {
      fireEvent.click(screen.getByTestId("select-item-USD"));
    });

    expect(screen.getByTestId("live-rates-spinner")).toBeInTheDocument();
  });

  it("hides the spinner once live rates have loaded", async () => {
    mockIsLoading = false;
    mockData = [
      { currency: "USD", rate: 23000, loggedAt: "2026-06-30T10:00:00Z" },
    ];

    render(<ExternalTripNew />);

    // Switch to a foreign currency so the rate section renders.
    await act(async () => {
      fireEvent.click(screen.getByTestId("select-item-USD"));
    });

    expect(screen.queryByTestId("live-rates-spinner")).toBeNull();
  });
});
