/**
 * Tests for PrintableReport receipt thumbnail rendering and advance cash totals.
 *
 * What is covered:
 *  Receipt thumbnails:
 *  - Image attachment renders as an <img> with the correct src (storageUrl).
 *  - Non-image (PDF) attachment renders a Receipt icon and no <img> element.
 *  - Expenses with no attachments render without any thumbnail element.
 *
 *  Advance cash summary section:
 *  - Section renders with correct totalAdvanceLak and remainingAdvanceLak values.
 *  - Section renders when advanceAmountLak is used as the fallback field.
 *  - Section is hidden when both totalAdvanceLak and advanceAmountLak are null/undefined.
 *  - Negative remainingAdvanceLak renders in red (color style applied).
 *
 *  Advance cash disbursement detail section:
 *  - Records table renders when advanceCashRecords is non-empty.
 *  - Records table is hidden when advanceCashRecords is an empty array.
 *  - Records table is hidden when advanceCashRecords is absent.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
  overrides: Partial<TripSummary> = {},
): TripSummary {
  return {
    tripId: 1,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 1000000,
    totalSpent: 3_000_000,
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
    ...overrides,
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

// ---------------------------------------------------------------------------
// Advance cash summary section
// ---------------------------------------------------------------------------

describe("PrintableReport — advance cash summary section", () => {
  it("renders the advance summary cards when totalAdvanceLak and remainingAdvanceLak are provided", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 5_000_000,
      remainingAdvanceLak: 2_000_000,
      totalSpent: 3_000_000,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("ເງິນທົດລອງຈ່າຍລວມ (Total Advance)")).toBeInTheDocument();
    expect(screen.getByText("ໃຊ້ຈ່າຍຈາກທົດລອງ (Spent vs Advance)")).toBeInTheDocument();
    expect(screen.getByText("ຍອດຄົງເຫຼືອທົດລອງ (Advance Remaining)")).toBeInTheDocument();
  });

  it("renders totalAdvanceLak formatted correctly in the advance card", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 10_500_000,
      remainingAdvanceLak: 7_500_000,
      totalSpent: 3_000_000,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("10,500,000 ₭")).toBeInTheDocument();
    expect(screen.getByText("7,500,000 ₭")).toBeInTheDocument();
  });

  it("renders totalSpent in the 'Spent vs Advance' card (appears in both Total Spent and Spent vs Advance cards)", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 5_000_000,
      remainingAdvanceLak: 2_000_000,
      totalSpent: 3_000_000,
    });

    render(<PrintableReport summary={summary} />);

    const matches = screen.getAllByText("3,000,000 ₭");
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it("renders the section when advanceAmountLak is provided as the fallback field", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: undefined,
      advanceAmountLak: 8_000_000,
      totalSpent: 1_000_000,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("ເງິນທົດລອງຈ່າຍລວມ (Total Advance)")).toBeInTheDocument();
    expect(screen.getByText("8,000,000 ₭")).toBeInTheDocument();
  });

  it("does NOT render the advance summary section when totalAdvanceLak and advanceAmountLak are both absent", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: undefined,
      advanceAmountLak: undefined,
    });

    render(<PrintableReport summary={summary} />);

    expect(
      screen.queryByText("ເງິນທົດລອງຈ່າຍລວມ (Total Advance)"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("ຍອດຄົງເຫຼືອທົດລອງ (Advance Remaining)"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render the advance summary section when totalAdvanceLak is null", () => {
    const summary = {
      ...makeSummary([]),
      totalAdvanceLak: null as unknown as undefined,
      advanceAmountLak: undefined,
    } as TripSummary;

    render(<PrintableReport summary={summary} />);

    expect(
      screen.queryByText("ເງິນທົດລອງຈ່າຍລວມ (Total Advance)"),
    ).not.toBeInTheDocument();
  });

  it("applies red color style to remainingAdvanceLak when it is negative", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 2_000_000,
      remainingAdvanceLak: -500_000,
      totalSpent: 2_500_000,
    });

    render(<PrintableReport summary={summary} />);

    const valueEl = screen.getByText("-500,000 ₭") as HTMLElement;
    expect(valueEl).toBeInTheDocument();
    expect(valueEl.style.color).toBe("rgb(204, 0, 0)");
  });
});

// ---------------------------------------------------------------------------
// Advance cash disbursement detail section
// ---------------------------------------------------------------------------

describe("PrintableReport — advance cash disbursement detail section", () => {
  const ADVANCE_RECORDS = [
    {
      id: 1,
      tripId: 1,
      givenById: null,
      givenByName: "Finance Manager",
      givenAt: "2026-01-10T00:00:00Z",
      amount: 5_000_000,
      amountLak: 5_000_000,
      currency: "LAK" as const,
      exchangeRate: 1,
      note: "Travel advance",
      createdAt: "2026-01-10T00:00:00Z",
    },
    {
      id: 2,
      tripId: 1,
      givenById: null,
      givenByName: "Dept Head",
      givenAt: "2026-01-11T00:00:00Z",
      amount: 500,
      amountLak: 9_000_000,
      currency: "USD" as const,
      exchangeRate: 18000,
      note: null,
      createdAt: "2026-01-11T00:00:00Z",
    },
  ];

  it("renders the records heading when advanceCashRecords is non-empty", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: ADVANCE_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    expect(
      screen.getByText("ເງິນທົດລອງ (Advance Cash Disbursements)"),
    ).toBeInTheDocument();
  });

  it("renders each record row (givenByName) in the table", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: ADVANCE_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("Finance Manager")).toBeInTheDocument();
    expect(screen.getByText("Dept Head")).toBeInTheDocument();
  });

  it("renders a record's note when it is present", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 5_000_000,
      remainingAdvanceLak: 5_000_000,
      advanceCashRecords: [ADVANCE_RECORDS[0]],
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("Travel advance")).toBeInTheDocument();
  });

  it("renders the table footer with the formatted total advance", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: ADVANCE_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("ລວມທັງໝົດ (Total Advance)")).toBeInTheDocument();
  });

  it("does NOT render the records heading when advanceCashRecords is an empty array", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 0,
      remainingAdvanceLak: 0,
      advanceCashRecords: [],
    });

    render(<PrintableReport summary={summary} />);

    expect(
      screen.queryByText("ເງິນທົດລອງ (Advance Cash Disbursements)"),
    ).not.toBeInTheDocument();
  });

  it("does NOT render the records heading when advanceCashRecords is absent", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 5_000_000,
      remainingAdvanceLak: 5_000_000,
      advanceCashRecords: undefined,
    });

    render(<PrintableReport summary={summary} />);

    expect(
      screen.queryByText("ເງິນທົດລອງ (Advance Cash Disbursements)"),
    ).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Advance cash per-currency breakdown in tfoot
// ---------------------------------------------------------------------------

describe("PrintableReport — advance cash per-currency breakdown", () => {
  const MULTI_CURRENCY_RECORDS = [
    {
      id: 1,
      tripId: 1,
      givenById: null,
      givenByName: "Finance Manager",
      givenAt: "2026-01-10T00:00:00Z",
      amount: 5_000_000,
      amountLak: 5_000_000,
      currency: "LAK" as const,
      exchangeRate: 1,
      note: null,
      createdAt: "2026-01-10T00:00:00Z",
    },
    {
      id: 2,
      tripId: 1,
      givenById: null,
      givenByName: "Dept Head",
      givenAt: "2026-01-11T00:00:00Z",
      amount: 500,
      amountLak: 9_000_000,
      currency: "USD" as const,
      exchangeRate: 18000,
      note: null,
      createdAt: "2026-01-11T00:00:00Z",
    },
  ];

  const SAME_CURRENCY_RECORDS = [
    {
      id: 1,
      tripId: 1,
      givenById: null,
      givenByName: "Finance Manager",
      givenAt: "2026-01-10T00:00:00Z",
      amount: 5_000_000,
      amountLak: 5_000_000,
      currency: "LAK" as const,
      exchangeRate: 1,
      note: null,
      createdAt: "2026-01-10T00:00:00Z",
    },
    {
      id: 2,
      tripId: 1,
      givenById: null,
      givenByName: "Dept Head",
      givenAt: "2026-01-11T00:00:00Z",
      amount: 3_000_000,
      amountLak: 3_000_000,
      currency: "LAK" as const,
      exchangeRate: 1,
      note: null,
      createdAt: "2026-01-11T00:00:00Z",
    },
  ];

  it("renders per-currency subtotal rows in the tfoot when 2+ records with 2+ distinct currencies", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: MULTI_CURRENCY_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("ລວມ USD")).toBeInTheDocument();
    expect(screen.getByText("ລວມ LAK")).toBeInTheDocument();
  });

  it("shows original amount formatted in per-currency subtotal rows", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: MULTI_CURRENCY_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    const usdMatches = screen.getAllByText("$500");
    expect(usdMatches.length).toBeGreaterThanOrEqual(2);
  });

  it("shows LAK equivalent in per-currency subtotal rows for non-LAK currencies", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: MULTI_CURRENCY_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    const lakMatches = screen.getAllByText("9,000,000 ₭");
    expect(lakMatches.length).toBeGreaterThanOrEqual(1);
  });

  it("still renders the combined LAK total row when currency breakdown is shown", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 14_000_000,
      remainingAdvanceLak: 11_000_000,
      advanceCashRecords: MULTI_CURRENCY_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("ລວມທັງໝົດ (Total Advance)")).toBeInTheDocument();
    const totalMatches = screen.getAllByText("14,000,000 ₭");
    expect(totalMatches.length).toBeGreaterThanOrEqual(1);
  });

  it("does NOT render per-currency subtotal rows when all records share the same currency", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 8_000_000,
      remainingAdvanceLak: 5_000_000,
      advanceCashRecords: SAME_CURRENCY_RECORDS,
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.queryByText("ລວມ LAK")).not.toBeInTheDocument();
    expect(screen.getByText("ລວມທັງໝົດ (Total Advance)")).toBeInTheDocument();
  });

  it("does NOT render per-currency subtotal rows when there is only 1 advance record", () => {
    const summary = makeSummary([], {
      totalAdvanceLak: 500,
      remainingAdvanceLak: 500,
      advanceCashRecords: [MULTI_CURRENCY_RECORDS[1]],
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.queryByText("ລວມ USD")).not.toBeInTheDocument();
    expect(screen.getByText("ລວມທັງໝົດ (Total Advance)")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// advance-cash givenAt date rendering — date-only string UTC-5 regression
// ---------------------------------------------------------------------------

describe("PrintableReport — advance cash givenAt rendering with date-only YYYY-MM-DD string", () => {
  it("renders the correct local calendar date when givenAt is a date-only string", () => {
    // Under TZ=America/New_York (UTC-5):
    //   naive new Date("2026-01-15") = UTC midnight = Jan 14 19:00 local
    //   → format() would produce "14/01/2026" — WRONG
    //   parseLocalDate("2026-01-15") = local midnight Jan 15
    //   → format() produces "15/01/2026" — CORRECT
    const summary = makeSummary([], {
      totalAdvanceLak: 5_000_000,
      remainingAdvanceLak: 5_000_000,
      advanceCashRecords: [
        {
          id: 1,
          tripId: 1,
          givenById: null,
          givenByName: "Finance",
          givenAt: "2026-01-15",
          amount: 5_000_000,
          amountLak: 5_000_000,
          currency: "LAK" as const,
          exchangeRate: 1,
          note: null,
          createdAt: "2026-01-15T00:00:00Z",
        },
      ],
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText("15/01/2026")).toBeInTheDocument();
    expect(screen.queryByText("14/01/2026")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// day.date rendering — date-only string UTC-5 regression
// ---------------------------------------------------------------------------

describe("PrintableReport — day.date rendering with date-only YYYY-MM-DD string", () => {
  it("renders the correct local calendar date when day.date is a date-only string", () => {
    // Under TZ=America/New_York (UTC-5):
    //   naive new Date("2026-03-15") = UTC midnight = Mar 14 19:00 local
    //   → format() would produce "14/03/2026" — WRONG
    //   parseLocalDate("2026-03-15") = local midnight Mar 15
    //   → format() produces "15/03/2026" — CORRECT
    const summary = makeSummary([], {
      days: [
        {
          dayNumber: 1,
          date: "2026-03-15",
          totalLak: 50_000,
          dailyBudget: 100_000,
          expenses: [],
        },
      ],
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText(/15\/03\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/14\/03\/2026/)).not.toBeInTheDocument();
  });

  it("renders the correct date for a date-only string at a month boundary (Jan 1)", () => {
    const summary = makeSummary([], {
      days: [
        {
          dayNumber: 1,
          date: "2026-01-01",
          totalLak: 0,
          dailyBudget: 100_000,
          expenses: [],
        },
      ],
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText(/01\/01\/2026/)).toBeInTheDocument();
  });

  it("does not shift a date-only string backward when the component renders under a UTC-offset timezone", () => {
    // Under TZ=America/New_York:
    //   naive new Date("2026-09-22") = UTC midnight = Sep 21 local (UTC-4 EDT)
    //   → format() would produce "21/09/2026" — WRONG
    //   parseLocalDate("2026-09-22") = local midnight Sep 22
    //   → format() produces "22/09/2026" — CORRECT
    const summary = makeSummary([], {
      days: [
        {
          dayNumber: 3,
          date: "2026-09-22",
          totalLak: 200_000,
          dailyBudget: 100_000,
          expenses: [],
        },
      ],
    });

    render(<PrintableReport summary={summary} />);

    expect(screen.getByText(/22\/09\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/21\/09\/2026/)).not.toBeInTheDocument();
  });
});
