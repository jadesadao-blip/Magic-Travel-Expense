/**
 * Tests for the receipt scan error path in ExpenseEntryModal.
 *
 * Strategy: all external mutation hooks from @workspace/api-client-react are
 * replaced with lightweight vi mocks so the suite runs fully offline with no
 * network calls. The upload step is mocked to succeed; only the AI scan step
 * is made to reject, exercising the exact error branch inside handleFile().
 *
 * What is covered:
 *  - After upload succeeds but scan returns a 500-style error, the
 *    [data-testid="scan-failed-notice"] element becomes visible.
 *  - The Save button remains enabled (not disabled) so the user can still
 *    submit manually-entered values after a scan failure.
 *  - The retry button ([data-testid="button-retry-scan"]) is rendered inside
 *    the notice, giving the user a second chance to scan.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TripDetail } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Module mocks — must be registered before any import of the component so
// vi.mock() hoisting places them at the top of the module graph.
// ---------------------------------------------------------------------------

const mockRequestUploadMutateAsync = vi.fn();
const mockScanReceiptMutateAsync = vi.fn();
const mockCreateExpenseMutate = vi.fn();

vi.mock("@workspace/api-client-react", () => ({
  useRequestUploadUrl: () => ({
    mutateAsync: mockRequestUploadMutateAsync,
  }),
  useScanReceipt: () => ({
    mutateAsync: mockScanReceiptMutateAsync,
    isPending: false,
  }),
  useCreateExpense: () => ({
    mutate: mockCreateExpenseMutate,
    isPending: false,
  }),
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  getGetTripQueryKey: (id: number) => ["/api/trips", id],
  getGetTripTimelineQueryKey: (id: number) => ["/api/trips", id, "timeline"],
  getGetDashboardQueryKey: () => ["/api/dashboard"],
  getGetTripSummaryQueryKey: (id: number) => ["/api/trips", id, "summary"],
  useListExchangeLogs: () => ({ data: { logs: [] } }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
}));

// ---------------------------------------------------------------------------
// Import the component AFTER mocks are registered
// ---------------------------------------------------------------------------

import ExpenseEntryModal from "../ExpenseEntryModal";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

const MOCK_TRIP: TripDetail = {
  id: 1,
  tripName: "Test Trip",
  destination: null,
  startDate: "2026-01-01T00:00:00.000Z",
  endDate: "2026-12-31T23:59:59.000Z",
  baseCurrency: "LAK",
  status: "ACTIVE",
  ownerId: 1,
  ownerName: "Alice",
  totalBudget: 5000000,
  totalSpent: 0,
  exchangeRates: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  planEdited: false,
  categories: [],
};

function renderModal(open = true) {
  const onOpenChange = vi.fn();
  const queryClient = makeQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <ExpenseEntryModal trip={MOCK_TRIP} open={open} onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return { onOpenChange };
}

function makeImageFile(name = "receipt.jpg") {
  return new File(["fake-image-content"], name, { type: "image/jpeg" });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ExpenseEntryModal — receipt scan failure", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // URL.createObjectURL / revokeObjectURL are not implemented in jsdom
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-url"),
      revokeObjectURL: vi.fn(),
    });

    // Mock fetch used for the S3 PUT upload — always succeeds
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true } as Response),
    );

    // Upload URL step succeeds
    mockRequestUploadMutateAsync.mockResolvedValue({
      uploadURL: "https://storage.example.com/put-url",
      objectPath: "/objects/uploads/1/receipt-uuid-abc.jpg",
    });
  });

  it("shows scan-failed-notice when the /ai/scan-receipt endpoint returns a 500 error", async () => {
    // Simulate the scan endpoint throwing (e.g. server responds with 500)
    mockScanReceiptMutateAsync.mockRejectedValue(
      Object.assign(new Error("Internal Server Error"), { status: 500 }),
    );

    renderModal();

    const fileInput = document.querySelector(
      '[data-testid="input-receipt-file"]',
    ) as HTMLInputElement;
    expect(fileInput).not.toBeNull();

    fireEvent.change(fileInput, {
      target: { files: [makeImageFile()] },
    });

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="scan-failed-notice"]'),
      ).toBeInTheDocument();
    });
  });

  it("keeps the Save button enabled after a scan failure so the user can submit manually", async () => {
    mockScanReceiptMutateAsync.mockRejectedValue(
      Object.assign(new Error("Internal Server Error"), { status: 500 }),
    );

    renderModal();

    const fileInput = document.querySelector(
      '[data-testid="input-receipt-file"]',
    ) as HTMLInputElement;

    fireEvent.change(fileInput, {
      target: { files: [makeImageFile()] },
    });

    // Wait for the failure notice to appear, which confirms the upload + scan
    // cycle has finished
    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="scan-failed-notice"]'),
      ).toBeInTheDocument();
    });

    const saveButton = document.querySelector(
      '[data-testid="button-save-expense"]',
    ) as HTMLButtonElement;
    expect(saveButton).not.toBeNull();
    expect(saveButton).not.toBeDisabled();
  });

  it("renders a retry button inside the scan-failed-notice", async () => {
    mockScanReceiptMutateAsync.mockRejectedValue(new Error("Gemini timeout"));

    renderModal();

    fireEvent.change(
      document.querySelector('[data-testid="input-receipt-file"]') as HTMLInputElement,
      { target: { files: [makeImageFile()] } },
    );

    await waitFor(() => {
      expect(
        document.querySelector('[data-testid="scan-failed-notice"]'),
      ).toBeInTheDocument();
    });

    expect(
      document.querySelector('[data-testid="button-retry-scan"]'),
    ).toBeInTheDocument();
  });

  it(
    "does NOT show scan-failed-notice when the scan succeeds",
    async () => {
      mockScanReceiptMutateAsync.mockResolvedValue({
        amount: 125.5,
        date: "2026-03-15",
        currency: "THB",
        merchant: "Cafe Amazon",
      });

      renderModal();

      fireEvent.change(
        document.querySelector('[data-testid="input-receipt-file"]') as HTMLInputElement,
        { target: { files: [makeImageFile()] } },
      );

      // Give async operations time to settle — under heavy parallel test load the
      // upload → fetch → scan chain can take well over the default 1 000 ms
      // waitFor window; extend both waitFor and the per-test timeout to survive
      // slow workers.
      await waitFor(
        () => {
          expect(mockScanReceiptMutateAsync).toHaveBeenCalledOnce();
        },
        { timeout: 20000 },
      );

      expect(
        document.querySelector('[data-testid="scan-failed-notice"]'),
      ).not.toBeInTheDocument();
    },
    30000,
  );
});
