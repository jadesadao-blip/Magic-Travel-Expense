/**
 * Component tests for BalanceDirectionBanner — the direction badge inside the
 * summary-submit dialog that tells the employee whether they owe money back to
 * the company or the company owes them a reimbursement.
 *
 * What is covered:
 *
 *  Surplus  (netBalance > 0):
 *    → data-testid="banner-direction" present
 *    → data-direction="RETURN"
 *    → badge text "RETURN"
 *    → label text "ຍອດເຫຼືອ (ຕ້ອງສົ່ງຄືນ)"
 *    → formatted absolute amount rendered
 *
 *  Shortfall (netBalance < 0):
 *    → data-testid="banner-direction" present
 *    → data-direction="REIMBURSE"
 *    → badge text "REIMBURSE"
 *    → label text "ຄ່ຳຂາດ (ຕ້ອງເບີກເພີ່ມ)"
 *    → formatted absolute amount rendered
 *
 *  Exact match (netBalance === 0):
 *    → no banner-direction element in DOM (SETTLED — no badge)
 *    → label text "ຕ່ຽງກັນ"
 *
 * The component is self-contained (no API hooks), so no mocking is needed.
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { BalanceDirectionBanner } from "../BalanceDirectionBanner";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderBanner(netBalance: number) {
  render(<BalanceDirectionBanner netBalance={netBalance} />);
}

// ---------------------------------------------------------------------------
// Tests — surplus: employee must return money to the company
// ---------------------------------------------------------------------------

describe("BalanceDirectionBanner — surplus (netBalance > 0)", () => {
  it("renders data-testid=banner-direction", () => {
    renderBanner(500_000);
    expect(screen.getByTestId("banner-direction")).toBeInTheDocument();
  });

  it("sets data-direction=RETURN on the badge", () => {
    renderBanner(500_000);
    expect(screen.getByTestId("banner-direction")).toHaveAttribute(
      "data-direction",
      "RETURN",
    );
  });

  it("badge text is RETURN", () => {
    renderBanner(500_000);
    expect(screen.getByTestId("banner-direction")).toHaveTextContent("RETURN");
  });

  it("renders the surplus label ຍອດເຫຼືອ (ຕ້ອງສົ່ງຄືນ)", () => {
    renderBanner(500_000);
    expect(screen.getByText("ຍອດເຫຼືອ (ຕ້ອງສົ່ງຄືນ)")).toBeInTheDocument();
  });

  it("does not render the REIMBURSE label", () => {
    renderBanner(500_000);
    expect(screen.queryByText("ຄ່ຳຂາດ (ຕ້ອງເບີກເພີ່ມ)")).not.toBeInTheDocument();
  });

  it("renders the formatted absolute amount", () => {
    renderBanner(1_000_000);
    const row = screen.getByTestId("balance-direction-row");
    expect(row.textContent).toMatch(/1,000,000|₭/);
  });
});

// ---------------------------------------------------------------------------
// Tests — shortfall: company must reimburse the employee
// ---------------------------------------------------------------------------

describe("BalanceDirectionBanner — shortfall (netBalance < 0)", () => {
  it("renders data-testid=banner-direction", () => {
    renderBanner(-250_000);
    expect(screen.getByTestId("banner-direction")).toBeInTheDocument();
  });

  it("sets data-direction=REIMBURSE on the badge", () => {
    renderBanner(-250_000);
    expect(screen.getByTestId("banner-direction")).toHaveAttribute(
      "data-direction",
      "REIMBURSE",
    );
  });

  it("badge text is REIMBURSE", () => {
    renderBanner(-250_000);
    expect(screen.getByTestId("banner-direction")).toHaveTextContent("REIMBURSE");
  });

  it("renders the shortfall label ຄ່ຳຂາດ (ຕ້ອງເບີກເພີ່ມ)", () => {
    renderBanner(-250_000);
    expect(screen.getByText("ຄ່ຳຂາດ (ຕ້ອງເບີກເພີ່ມ)")).toBeInTheDocument();
  });

  it("does not render the RETURN label", () => {
    renderBanner(-250_000);
    expect(screen.queryByText("ຍອດເຫຼືອ (ຕ້ອງສົ່ງຄືນ)")).not.toBeInTheDocument();
  });

  it("renders the formatted absolute amount (not the raw negative number)", () => {
    renderBanner(-2_000_000);
    const row = screen.getByTestId("balance-direction-row");
    expect(row.textContent).toMatch(/2,000,000|₭/);
    expect(row.textContent).not.toMatch(/-2/);
  });
});

// ---------------------------------------------------------------------------
// Tests — exact match: advance equals spend, no direction badge
// ---------------------------------------------------------------------------

describe("BalanceDirectionBanner — exact match (netBalance === 0)", () => {
  it("does not render a banner-direction element (SETTLED — no badge)", () => {
    renderBanner(0);
    expect(screen.queryByTestId("banner-direction")).not.toBeInTheDocument();
  });

  it("renders the settled label ຕ່ຽງກັນ", () => {
    renderBanner(0);
    expect(screen.getByText("ຕ່ຽງກັນ")).toBeInTheDocument();
  });

  it("renders ₭0 as the formatted amount", () => {
    renderBanner(0);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/0/);
  });
});
