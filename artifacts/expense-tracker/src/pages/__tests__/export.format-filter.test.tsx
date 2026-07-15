/**
 * Unit tests for the export-history format filter (All / Excel / PDF) in
 * FinanceExportPage (artifacts/expense-tracker/src/pages/finance/export.tsx).
 *
 * The history card filter row contains a format toggle
 * (data-testid="history-format-filter") with three buttons:
 *   - history-format-all
 *   - history-format-excel
 *   - history-format-pdf
 *
 * Selecting Excel or PDF narrows the client-side rendered list to entries whose
 * `format` matches (entries with no format default to EXCEL). "All" shows
 * everything. The filter works alongside the existing user and date filters.
 *
 * fetch is mocked to return a mixed EXCEL/PDF history. The refetch hook is
 * mocked for determinism. useGetCurrentUser returns FINANCE so the page renders.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Wouter ─────────────────────────────────────────────────────────────── */

vi.mock("wouter", () => ({
  useLocation: () => ["/finance/export", vi.fn()],
}));

/* ── api-client-react ────────────────────────────────────────────────────── */

const mockUseGetCurrentUser = vi.fn();

vi.mock("@workspace/api-client-react", async (importActual) => {
  const actual = await importActual<typeof import("@workspace/api-client-react")>();
  return {
    useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
    customFetch: actual.customFetch,
    ApiError: actual.ApiError,
  };
});

/* ── use-refetch-indicator hook ──────────────────────────────────────────── */

vi.mock("@/hooks/use-refetch-indicator", () => ({
  useLastRefreshed: () => ({ isFetching: false, secondsAgo: 0 }),
}));

/* ── UI primitives (pass-through stubs) ──────────────────────────────────── */

vi.mock("@/components/ui/card", () => ({
  Card: ({
    children,
    className,
    ...rest
  }: {
    children: React.ReactNode;
    className?: string;
    [key: string]: unknown;
  }) => (
    <div className={className} {...rest}>
      {children}
    </div>
  ),
  CardContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
  CardHeader: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
  CardTitle: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <div className={className}>{children}</div>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    ...rest
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    [key: string]: unknown;
  }) => (
    <button onClick={onClick} disabled={disabled} {...rest}>
      {children}
    </button>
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
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => <label className={className}>{children}</label>,
}));

/* ── lib/date (used for formatting) ─────────────────────────────────────── */

vi.mock("@/lib/date", () => ({
  parseLocalDate: (s: string) => new Date(s + "T00:00:00"),
}));

/* ── Global fetch mock ───────────────────────────────────────────────────── */

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

/* ── Import subject under test (after all mocks) ─────────────────────────── */

const { default: FinanceExportPage } = await import("../finance/export");

/* ── Helpers ─────────────────────────────────────────────────────────────── */

interface HistoryEntry {
  id: number;
  userId: number;
  exportedAt: string;
  filters: { from: string | null; to: string | null; statuses: string[] };
  format?: "EXCEL" | "PDF";
  tripCount: number;
  expenseCount: number;
  displayName: string | null;
}

const SAMPLE: HistoryEntry[] = [
  {
    id: 1,
    userId: 1,
    exportedAt: "2026-06-01T10:00:00.000Z",
    filters: { from: null, to: null, statuses: [] },
    format: "EXCEL",
    tripCount: 5,
    expenseCount: 20,
    displayName: "Alice",
  },
  {
    id: 2,
    userId: 2,
    exportedAt: "2026-06-02T10:00:00.000Z",
    filters: { from: null, to: null, statuses: [] },
    format: "PDF",
    tripCount: 3,
    expenseCount: 12,
    displayName: "Bob",
  },
  {
    id: 3,
    userId: 3,
    exportedAt: "2026-06-03T10:00:00.000Z",
    filters: { from: null, to: null, statuses: [] },
    // no format -> defaults to EXCEL
    tripCount: 1,
    expenseCount: 4,
    displayName: "Carol",
  },
];

function setupFinanceUser() {
  mockUseGetCurrentUser.mockReturnValue({
    data: { id: 1, fullName: "Finance User", role: "FINANCE" },
    isLoading: false,
  });
}

function setupHistoryFetch(entries: HistoryEntry[]) {
  mockFetch.mockResolvedValue(
    new Response(JSON.stringify(entries), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

function getHistoryCard(): HTMLElement {
  return screen.getByTestId("export-history-card");
}

function formatBadges(): string[] {
  return within(getHistoryCard())
    .queryAllByTestId("export-history-format")
    .map((el) => el.textContent ?? "");
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("FinanceExportPage export-history — format filter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupFinanceUser();
    setupHistoryFetch(SAMPLE);
  });

  it("renders the format filter with All / EXCEL / PDF buttons", async () => {
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(screen.getByTestId("history-format-filter")).toBeInTheDocument();
    });
    expect(screen.getByTestId("history-format-all")).toBeInTheDocument();
    expect(screen.getByTestId("history-format-excel")).toBeInTheDocument();
    expect(screen.getByTestId("history-format-pdf")).toBeInTheDocument();
  });

  it("shows all entries by default (All selected)", async () => {
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(
        within(getHistoryCard()).getAllByTestId("export-history-item"),
      ).toHaveLength(3);
    });
    expect(screen.getByTestId("history-format-all")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("filters to only EXCEL entries when EXCEL is selected", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(
        within(getHistoryCard()).getAllByTestId("export-history-item"),
      ).toHaveLength(3);
    });

    await user.click(screen.getByTestId("history-format-excel"));

    // entry 1 (EXCEL) and entry 3 (no format -> EXCEL) remain
    expect(
      within(getHistoryCard()).getAllByTestId("export-history-item"),
    ).toHaveLength(2);
    expect(formatBadges().every((t) => t === "EXCEL")).toBe(true);
  });

  it("filters to only PDF entries when PDF is selected", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(
        within(getHistoryCard()).getAllByTestId("export-history-item"),
      ).toHaveLength(3);
    });

    await user.click(screen.getByTestId("history-format-pdf"));

    expect(
      within(getHistoryCard()).getAllByTestId("export-history-item"),
    ).toHaveLength(1);
    expect(formatBadges()).toEqual(["PDF"]);
  });

  it("returns to showing all entries when All is reselected", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(
        within(getHistoryCard()).getAllByTestId("export-history-item"),
      ).toHaveLength(3);
    });

    await user.click(screen.getByTestId("history-format-pdf"));
    expect(
      within(getHistoryCard()).getAllByTestId("export-history-item"),
    ).toHaveLength(1);

    await user.click(screen.getByTestId("history-format-all"));
    expect(
      within(getHistoryCard()).getAllByTestId("export-history-item"),
    ).toHaveLength(3);
  });

  it("shows the empty-match message when a format has no entries", async () => {
    setupHistoryFetch([SAMPLE[0]]); // only an EXCEL entry
    const user = (await import("@testing-library/user-event")).default.setup();
    render(<FinanceExportPage />);
    await waitFor(() => {
      expect(
        within(getHistoryCard()).getAllByTestId("export-history-item"),
      ).toHaveLength(1);
    });

    await user.click(screen.getByTestId("history-format-pdf"));

    expect(
      within(getHistoryCard()).queryAllByTestId("export-history-item"),
    ).toHaveLength(0);
    expect(
      within(getHistoryCard()).getByText("ບໍ່ພົບລາຍການທີ່ກົງກັບການຄົ້ນຫາ"),
    ).toBeInTheDocument();
  });
});
