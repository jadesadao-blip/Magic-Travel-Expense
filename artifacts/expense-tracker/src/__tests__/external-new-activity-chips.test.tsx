/**
 * Unit tests for the activity quick-pick suggestion chips on the external
 * create-trip form (artifacts/expense-tracker/src/pages/external/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The chips have non-trivial state logic inside `applySuggestion`:
 *   • fill the first empty row (no extra row created)
 *   • if all rows are filled, append a new named row
 *   • if the label is already present, focus that row and bail (no duplicate)
 *   • the ອື່ນໆ chip always appends a blank row regardless of state
 * Without tests a regression can silently duplicate rows or leave stray blanks.
 *
 * Covered
 *   ✓ named chip fills the default blank row (row count stays at 1)
 *   ✓ second distinct chip appends a new row (row count becomes 2)
 *   ✓ re-clicking an existing chip does not add a duplicate row
 *   ✓ ອື່ນໆ chip always appends a fresh blank row
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { externalLo } from "@/i18n/strings/external";

// ── lightweight stubs for UI primitives ───────────────────────────────────────

vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Plus: () => null,
  Trash2: () => null,
  Loader2: () => null,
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

// Radix Select is portal/pointer driven; stub it so SelectItem becomes a
// clickable button that invokes onValueChange.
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

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
  }),
  useQuery: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("@workspace/api-client-react", () => ({
  useCreateExternalTrip: () => ({
    mutateAsync: vi.fn().mockResolvedValue({ id: 7 }),
    isPending: false,
  }),
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

// ── import component AFTER all mocks ─────────────────────────────────────────

import ExternalTripNew from "@/pages/external/new";

// ── helpers ───────────────────────────────────────────────────────────────────

/** Returns the number of activity name inputs currently rendered. */
function rowCount(): number {
  return document.querySelectorAll('[data-testid^="input-activity-name-"]')
    .length;
}

/** Value of a specific activity name input by index. */
function rowValue(i: number): string {
  return (
    screen.getByTestId(`input-activity-name-${i}`) as HTMLInputElement
  ).value;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripNew — activity quick-pick chips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fills the default blank row when a named chip is clicked — no extra row added", () => {
    render(<ExternalTripNew />);

    // Form starts with exactly one blank row.
    expect(rowCount()).toBe(1);
    expect(rowValue(0)).toBe("");

    fireEvent.click(screen.getByTestId("chip-activity-suggestion-transport"));

    // The blank row is now filled; still only one row.
    expect(rowValue(0)).toBe(externalLo.activitySuggestions[0].label); // ຄ່າລົດ
    expect(rowCount()).toBe(1);
    expect(screen.queryByTestId("input-activity-name-1")).toBeNull();
  });

  it("appends a new named row when a second distinct chip is clicked on a filled form", () => {
    render(<ExternalTripNew />);

    fireEvent.click(screen.getByTestId("chip-activity-suggestion-transport"));
    fireEvent.click(screen.getByTestId("chip-activity-suggestion-food"));

    expect(rowCount()).toBe(2);
    expect(rowValue(0)).toBe(externalLo.activitySuggestions[0].label); // ຄ່າລົດ
    expect(rowValue(1)).toBe(externalLo.activitySuggestions[2].label); // ຄ່າອາຫານ
    expect(screen.queryByTestId("input-activity-name-2")).toBeNull();
  });

  it("does not add a duplicate row when a chip whose label is already present is clicked again", () => {
    render(<ExternalTripNew />);

    fireEvent.click(screen.getByTestId("chip-activity-suggestion-transport"));
    fireEvent.click(screen.getByTestId("chip-activity-suggestion-food"));

    // Click transport again — it already exists in row 0.
    fireEvent.click(screen.getByTestId("chip-activity-suggestion-transport"));

    // Row count stays at 2; row values unchanged.
    expect(rowCount()).toBe(2);
    expect(rowValue(0)).toBe(externalLo.activitySuggestions[0].label);
    expect(rowValue(1)).toBe(externalLo.activitySuggestions[2].label);
    expect(screen.queryByTestId("input-activity-name-2")).toBeNull();
  });

  it("appends a fresh blank row when the ອື່ນໆ chip is clicked", () => {
    render(<ExternalTripNew />);

    // Fill the initial blank row so there is no empty slot.
    fireEvent.click(screen.getByTestId("chip-activity-suggestion-transport"));

    // Expect 1 filled row, then click ອື່ນໆ.
    expect(rowCount()).toBe(1);
    fireEvent.click(screen.getByTestId("chip-activity-suggestion-other"));

    expect(rowCount()).toBe(2);
    expect(rowValue(0)).toBe(externalLo.activitySuggestions[0].label); // filled
    expect(rowValue(1)).toBe(""); // blank
    expect(screen.queryByTestId("input-activity-name-2")).toBeNull();
  });

  it("ອື່ນໆ always appends blank even when an empty slot already exists", () => {
    render(<ExternalTripNew />);

    // The default state already has one empty row.
    expect(rowCount()).toBe(1);
    expect(rowValue(0)).toBe("");

    fireEvent.click(screen.getByTestId("chip-activity-suggestion-other"));

    // A second blank row is appended; the first blank row is NOT consumed.
    expect(rowCount()).toBe(2);
    expect(rowValue(0)).toBe("");
    expect(rowValue(1)).toBe("");
  });
});
