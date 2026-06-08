/**
 * Tests for PrintableReport receipt thumbnail rendering.
 *
 * What is covered:
 *  - Image attachment renders as an <img> with the correct src (storageUrl).
 *  - Non-image (PDF) attachment renders a Receipt icon and no <img> element.
 *  - Expenses with no attachments render without any thumbnail element.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { TripSummary } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Mock lucide-react so the Receipt icon renders a recognisable element.
// Must be registered before the component import so vi.mock() hoisting works.
// ---------------------------------------------------------------------------

vi.mock("lucide-react", () => ({
  Receipt: () => <span data-testid="receipt-icon" />,
}));

// ---------------------------------------------------------------------------
// Import the component AFTER mocks are registered.
// ---------------------------------------------------------------------------

import PrintableReport from "../PrintableReport";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeExpense(
  id: number,
  attachments: { id: number; fileType: string; fileUrl: string }[],
) {
  return {
    id,
    tripId: 1,
    categoryId: null,
    categoryName: null,
    expenseDate: "2026-01-01T00:00:00.000Z",
    dayNumber: 1,
    description: `Expense ${id}`,
    amountPaid: 100,
    currency: "LAK",
    exchangeRate: 1,
    amountLak: 100,
    isNoBill: false,
    remark: null,
    attachments: attachments.map((a) => ({ ...a, expenseId: id })),
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeSummary(
  expenses: ReturnType<typeof makeExpense>[],
): TripSummary {
  return {
    tripId: 1,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 1000000,
    totalSpent: 100,
    balance: 999900,
    balanceType: "BALANCED",
    categories: [],
    days: [
      {
        dayNumber: 1,
        date: "2026-01-01T00:00:00.000Z",
        totalLak: 100,
        dailyBudget: 100000,
        expenses,
      },
    ],
  };
}

// In vitest/jsdom, import.meta.env.BASE_URL defaults to "/", so
// STORAGE_PREFIX resolves to "/api/storage".
const EXPECTED_STORAGE_PREFIX = "/api/storage";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PrintableReport — receipt thumbnails", () => {
  it("renders an <img> with the correct src for an image attachment", () => {
    const fileUrl = "/objects/uploads/1/photo.jpg";
    const summary = makeSummary([
      makeExpense(1, [{ id: 10, fileType: "image/jpeg", fileUrl }]),
    ]);

    render(<PrintableReport summary={summary} />);

    const img = screen.getByAltText("ໃບບິນ") as HTMLImageElement;
    expect(img).toBeInTheDocument();
    expect(img.src).toContain(`${EXPECTED_STORAGE_PREFIX}${fileUrl}`);
  });

  it("renders a Receipt icon (no <img>) for a non-image (PDF) attachment", () => {
    const summary = makeSummary([
      makeExpense(2, [
        { id: 20, fileType: "application/pdf", fileUrl: "/objects/doc.pdf" },
      ]),
    ]);

    const { container } = render(<PrintableReport summary={summary} />);

    expect(screen.queryByAltText("ໃບບິນ")).not.toBeInTheDocument();
    expect(container.querySelector('[data-testid="receipt-icon"]')).toBeInTheDocument();
  });

  it("renders no thumbnail elements when an expense has no attachments", () => {
    const summary = makeSummary([makeExpense(3, [])]);

    const { container } = render(<PrintableReport summary={summary} />);

    expect(container.querySelector('[alt="ໃບບິນ"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-testid="receipt-icon"]')).not.toBeInTheDocument();
  });

  it("renders thumbnails for multiple mixed attachments on the same expense", () => {
    const imageUrl = "/objects/photo.png";
    const summary = makeSummary([
      makeExpense(4, [
        { id: 30, fileType: "image/png", fileUrl: imageUrl },
        { id: 31, fileType: "application/pdf", fileUrl: "/objects/doc.pdf" },
      ]),
    ]);

    const { container } = render(<PrintableReport summary={summary} />);

    const imgs = screen.getAllByAltText("ໃບບິນ") as HTMLImageElement[];
    expect(imgs).toHaveLength(1);
    expect(imgs[0].src).toContain(`${EXPECTED_STORAGE_PREFIX}${imageUrl}`);

    expect(container.querySelector('[data-testid="receipt-icon"]')).toBeInTheDocument();
  });

  it("renders no thumbnails at all when the expense list is empty", () => {
    const summary = makeSummary([]);

    const { container } = render(<PrintableReport summary={summary} />);

    expect(container.querySelector('[alt="ໃບບິນ"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-testid="receipt-icon"]')).not.toBeInTheDocument();
  });
});
