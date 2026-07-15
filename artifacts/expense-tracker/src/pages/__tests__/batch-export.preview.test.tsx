/**
 * Tests for the Batch Export live preview panel and download handlers.
 *
 * The Batch Export page shows a live trip/expense count (driven by
 * GET /api/export/excel/preview) and disables the download buttons when zero
 * trips match the current filters. These behaviours have no other coverage, so
 * a regression — wrong count, buttons not disabling on zero results, or the
 * debounced query not re-firing when a filter changes — could ship unnoticed.
 *
 * Covers:
 *  - The preview panel renders the trip count, expense count, and date range
 *    returned by the (mocked) preview endpoint.
 *  - Both Export Excel and Export PDF buttons disable when the preview returns
 *    zero trips, and stay enabled when trips match.
 *  - The count stays accurate as filters change: toggling a status fires a new
 *    debounced preview request and the panel updates to the new count.
 *  - handleDownload fetches /api/export/excel with the current filter params
 *    and triggers a blob download via an anchor click.
 *  - handleDownload includes from/to/status query params set by the user.
 *  - handleDownloadPdf shows the "no data" toast when the server responds with
 *    JSON (content-type ≠ application/pdf).
 *  - handleDownloadPdf surfaces the abort/timeout message on an AbortError.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before component import (vi.mock hoisting)
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useLocation: () => ["/batch-export", vi.fn()],
}));

const mockUseGetCurrentUser = vi.fn();

vi.mock("@workspace/api-client-react", async (importActual) => {
  const actual = await importActual<typeof import("@workspace/api-client-react")>();
  return {
    useGetCurrentUser: () => mockUseGetCurrentUser(),
    customFetch: actual.customFetch,
    ApiError: actual.ApiError,
  };
});

const mockToast = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CardContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

// ---------------------------------------------------------------------------
// Import subject under test (after all mocks are registered)
// ---------------------------------------------------------------------------

import BatchExportPage from "../batch-export";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface PreviewShape {
  tripCount: number;
  expenseCount: number;
  dateRange: { from: string | null; to: string | null };
  statuses: string[];
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <BatchExportPage />
    </QueryClientProvider>,
  );
}

/** Build a Response-like object for the mocked global.fetch. */
function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status: ok ? status : status === 200 ? 500 : status,
    headers: { "content-type": "application/json" },
  });
}

function getExcelButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: /ດາວໂຫຼດ Excel/ }) as HTMLButtonElement;
}

function getPdfButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: /ດາວໂຫຼດ PDF/ }) as HTMLButtonElement;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("BatchExportPage — live preview panel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 1, role: "FINANCE" }, isLoading: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the trip count, expense count, and date range from the preview endpoint", async () => {
    const preview: PreviewShape = {
      tripCount: 7,
      expenseCount: 42,
      dateRange: { from: "2026-01-05", to: "2026-03-18" },
      statuses: [],
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(preview));

    renderPage();

    // Trip count is the large headline number.
    expect(await screen.findByText("7")).toBeInTheDocument();
    // Expense count appears next to its label.
    expect(screen.getByText("42")).toBeInTheDocument();
    // Date range is rendered from preview.dateRange (sliced to YYYY-MM-DD).
    await waitFor(() =>
      expect(screen.getByText(/2026-01-05\s*→\s*2026-03-18/)).toBeInTheDocument(),
    );
  });

  it("hits the preview endpoint with the expected URL", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        jsonResponse({ tripCount: 1, expenseCount: 1, dateRange: { from: null, to: null }, statuses: [] }),
      );

    renderPage();

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain("/api/export/excel/preview");
  });

  it("disables both Export Excel and Export PDF buttons when the preview returns zero trips", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ tripCount: 0, expenseCount: 0, dateRange: { from: null, to: null }, statuses: [] }),
    );

    renderPage();

    // Wait for the zero-state warning to confirm the preview has resolved.
    await screen.findByText(/ບໍ່ມີການເດີນທາງທີ່ກົງກັບການກັ່ນຕອງ/);

    expect(getExcelButton()).toBeDisabled();
    expect(getPdfButton()).toBeDisabled();
  });

  it("keeps both download buttons enabled when the preview returns matching trips", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ tripCount: 3, expenseCount: 9, dateRange: { from: null, to: null }, statuses: [] }),
    );

    renderPage();

    await screen.findByText("3");

    expect(getExcelButton()).not.toBeDisabled();
    expect(getPdfButton()).not.toBeDisabled();
  });

  it("updates the count when a status filter changes (debounced re-fetch)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      // The status toggle adds `status=DRAFT` to the query string.
      const body: PreviewShape = url.includes("status=DRAFT")
        ? { tripCount: 2, expenseCount: 5, dateRange: { from: null, to: null }, statuses: ["DRAFT"] }
        : { tripCount: 9, expenseCount: 40, dateRange: { from: null, to: null }, statuses: [] };
      return Promise.resolve(jsonResponse(body));
    });

    renderPage();

    // Initial (no-filter) count.
    expect(await screen.findByText("9")).toBeInTheDocument();

    // Toggle the DRAFT status filter.
    fireEvent.click(screen.getByRole("button", { name: "ຮ່າງ" }));

    // After the 400ms debounce, a new request fires and the count updates.
    // Generous timeout: under full-suite parallel load (6 workers) the
    // debounce + fetch + re-render chain can exceed the 3s that suffices
    // in an isolated run.
    expect(await screen.findByText("2", {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(
      fetchSpy.mock.calls.some(([input]) => String(input).includes("status=DRAFT")),
    ).toBe(true);
  });

  it("does not render the preview panel for users without export permission", () => {
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 2, role: "EMPLOYEE" }, isLoading: false });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ tripCount: 5, expenseCount: 5, dateRange: { from: null, to: null }, statuses: [] }),
    );

    renderPage();

    // Permission-gated: the access-denied message shows and no preview fetch fires.
    expect(screen.getByText("ບໍ່ມີສິດເຂົ້າເຖິງ")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Download handler tests
// ---------------------------------------------------------------------------

/** A Response-like object that returns a blob (for successful file downloads). */
function blobResponse(
  contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
): Response {
  return new Response(new Blob(["binary"], { type: contentType }), {
    status: 200,
    headers: { "content-type": contentType },
  });
}

/** A preview response used to put the buttons into an enabled state. */
const PREVIEW_WITH_TRIPS = {
  tripCount: 5,
  expenseCount: 20,
  dateRange: { from: null, to: null },
  statuses: [] as string[],
};

describe("BatchExportPage — download handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGetCurrentUser.mockReturnValue({ data: { id: 1, role: "FINANCE" }, isLoading: false });

    // Stub out the URL helpers used by the blob-download flow.
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake-url");
    vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);

    // Prevent the anchor click from navigating away.
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Excel: fetches /api/export/excel and triggers a blob download on success", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/preview")) return jsonResponse(PREVIEW_WITH_TRIPS);
        return blobResponse();
      });

    renderPage();

    // Wait for the buttons to become enabled (preview resolved).
    await screen.findByText("5");
    const excelBtn = getExcelButton();
    expect(excelBtn).not.toBeDisabled();

    fireEvent.click(excelBtn);

    await waitFor(() => {
      const downloadCall = fetchSpy.mock.calls.find(([input]) =>
        String(input).includes("/api/export/excel") &&
        !String(input).includes("/preview"),
      );
      expect(downloadCall).toBeDefined();
    });

    // A blob URL must have been created and handed to an anchor element.
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled();

    // Success toast must fire.
    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "ດາວໂຫຼດສຳເລັດ" }),
      );
    });
  });

  it("Excel: download URL carries from/to/status query params set by the user", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/preview")) return jsonResponse(PREVIEW_WITH_TRIPS);
        return blobResponse();
      });

    renderPage();

    // Wait for the preview to resolve.
    await screen.findByText("5");

    // Set date inputs — both start empty so use querySelectorAll by type.
    const [fromInput, toInput] = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="date"]'),
    );
    fireEvent.change(fromInput, { target: { value: "2026-01-01" } });
    fireEvent.change(toInput, { target: { value: "2026-03-31" } });

    // Toggle a status filter.
    fireEvent.click(screen.getByRole("button", { name: "ຮ່າງ" }));

    fireEvent.click(getExcelButton());

    await waitFor(() => {
      const downloadCall = fetchSpy.mock.calls.find(([input]) => {
        const url = String(input);
        return (
          url.includes("/api/export/excel") &&
          !url.includes("/preview") &&
          url.includes("from=2026-01-01") &&
          url.includes("to=2026-03-31") &&
          url.includes("status=DRAFT")
        );
      });
      expect(downloadCall).toBeDefined();
    });
  });

  it("PDF: shows the 'no data' toast when the server responds with JSON instead of a PDF", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/preview")) return jsonResponse(PREVIEW_WITH_TRIPS);
        // PDF endpoint returns JSON (zero-trip fallback).
        return new Response(
          JSON.stringify({ error: "ບໍ່ມີການເດີນທາງທີ່ກົງກັບການກັ່ນຕອງ" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    );

    renderPage();

    await screen.findByText("5");

    fireEvent.click(getPdfButton());

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "ບໍ່ມີຂໍ້ມູນ" }),
      );
    });

    // Must NOT have triggered a file download.
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("PDF: shows the timeout/abort message when fetch rejects with an AbortError", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/preview")) return jsonResponse(PREVIEW_WITH_TRIPS);
        // Simulate the 60-second timeout aborting the request.
        const err = new DOMException("The operation was aborted.", "AbortError");
        throw err;
      },
    );

    renderPage();

    await screen.findByText("5");

    fireEvent.click(getPdfButton());

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "ດາວໂຫຼດລົ້ມເຫລວ",
          description: expect.stringContaining("ໃຊ້ເວລາດົນເກີນໄປ"),
          variant: "destructive",
        }),
      );
    });
  });
});
