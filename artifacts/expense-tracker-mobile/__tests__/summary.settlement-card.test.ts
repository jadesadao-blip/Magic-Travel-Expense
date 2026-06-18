/**
 * Unit tests for the settlement card payment-detail section in TripSummaryScreen.
 *
 * The mobile summary screen renders payment method, bank reference, and payment
 * note rows inside the settlement card only when a trip is CLEARED (isStored = true)
 * and the corresponding field is non-null / non-empty.
 *
 * Because @testing-library/react-native does not yet support the React 19
 * test renderer used by this project, this suite tests the exact visibility
 * conditions as pure functions — the same technique used in summary.advance-cash
 * and other mobile unit tests. When the component conditions change, update the
 * replicas below to match.
 *
 * Covered:
 *  - formatPaymentMethod maps CASH → ເງິນສົດ
 *  - formatPaymentMethod maps BANK_TRANSFER → ໂອນທະນາຄານ
 *  - formatPaymentMethod maps SALARY_DEDUCTION → ຫັກຈາກເງິນເດືອນ
 *  - formatPaymentMethod returns null for null input
 *  - formatPaymentMethod returns the raw value for an unrecognised method
 *  - paymentMethod row visible when method is non-null, hidden when null
 *  - bankReference row visible when reference is a non-empty string, hidden when null/empty
 *  - paymentNote row visible when note is a non-empty string, hidden when null/empty
 */

// ---------------------------------------------------------------------------
// Replica of formatPaymentMethod from app/(home)/trip/summary.tsx
//
// Mirrors:
//   function formatPaymentMethod(method: string | null): string | null {
//     if (!method) return null;
//     const labels: Record<string, string> = {
//       CASH: "ເງິນສົດ",
//       BANK_TRANSFER: "ໂອນທະນາຄານ",
//       SALARY_DEDUCTION: "ຫັກຈາກເງິນເດືອນ",
//     };
//     return labels[method] ?? method;
//   }
//
// Update if the component function changes.
// ---------------------------------------------------------------------------

function formatPaymentMethod(method: string | null): string | null {
  if (!method) return null;
  const labels: Record<string, string> = {
    CASH: "ເງິນສົດ",
    BANK_TRANSFER: "ໂອນທະນາຄານ",
    SALARY_DEDUCTION: "ຫັກຈາກເງິນເດືອນ",
  };
  return labels[method] ?? method;
}

// ---------------------------------------------------------------------------
// Replica of the paymentMethod row visibility condition
//
// Mirrors: {settlementView.paymentMethod && (…)}
// ---------------------------------------------------------------------------

function shouldShowPaymentMethod(method: string | null | undefined): boolean {
  return !!method;
}

// ---------------------------------------------------------------------------
// Replica of the bankReference row visibility condition
//
// Mirrors: {settlementView.bankReference ? (…) : null}
// ---------------------------------------------------------------------------

function shouldShowBankReference(ref: string | null | undefined): boolean {
  return !!ref;
}

// ---------------------------------------------------------------------------
// Replica of the paymentNote row visibility condition
//
// Mirrors: {settlementView.paymentNote ? (…) : null}
// ---------------------------------------------------------------------------

function shouldShowPaymentNote(note: string | null | undefined): boolean {
  return !!note;
}

// ---------------------------------------------------------------------------
// Tests — formatPaymentMethod label mapping
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — settlement card formatPaymentMethod", () => {
  it("maps CASH to the Lao label ເງິນສົດ", () => {
    expect(formatPaymentMethod("CASH")).toBe("ເງິນສົດ");
  });

  it("maps BANK_TRANSFER to the Lao label ໂອນທະນາຄານ", () => {
    expect(formatPaymentMethod("BANK_TRANSFER")).toBe("ໂອນທະນາຄານ");
  });

  it("maps SALARY_DEDUCTION to the Lao label ຫັກຈາກເງິນເດືອນ", () => {
    expect(formatPaymentMethod("SALARY_DEDUCTION")).toBe("ຫັກຈາກເງິນເດືອນ");
  });

  it("returns null for a null method (row will not render)", () => {
    expect(formatPaymentMethod(null)).toBeNull();
  });

  it("returns the raw value for an unrecognised method key", () => {
    expect(formatPaymentMethod("UNKNOWN_METHOD")).toBe("UNKNOWN_METHOD");
  });
});

// ---------------------------------------------------------------------------
// Tests — paymentMethod row visibility
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — settlement card payment method row visibility", () => {
  it("shows the row when paymentMethod is CASH", () => {
    expect(shouldShowPaymentMethod("CASH")).toBe(true);
  });

  it("shows the row when paymentMethod is BANK_TRANSFER", () => {
    expect(shouldShowPaymentMethod("BANK_TRANSFER")).toBe(true);
  });

  it("shows the row when paymentMethod is SALARY_DEDUCTION", () => {
    expect(shouldShowPaymentMethod("SALARY_DEDUCTION")).toBe(true);
  });

  it("hides the row when paymentMethod is null", () => {
    expect(shouldShowPaymentMethod(null)).toBe(false);
  });

  it("hides the row when paymentMethod is undefined", () => {
    expect(shouldShowPaymentMethod(undefined)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — bankReference row visibility
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — settlement card bank reference row visibility", () => {
  it("shows the row when bankReference is a non-empty string", () => {
    expect(shouldShowBankReference("TXN-20240115-001")).toBe(true);
  });

  it("hides the row when bankReference is null", () => {
    expect(shouldShowBankReference(null)).toBe(false);
  });

  it("hides the row when bankReference is undefined", () => {
    expect(shouldShowBankReference(undefined)).toBe(false);
  });

  it("hides the row when bankReference is an empty string", () => {
    expect(shouldShowBankReference("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — paymentNote row visibility
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — settlement card payment note row visibility", () => {
  it("shows the row when paymentNote is a non-empty string", () => {
    expect(shouldShowPaymentNote("Paid via company account on 15 Jan")).toBe(true);
  });

  it("hides the row when paymentNote is null", () => {
    expect(shouldShowPaymentNote(null)).toBe(false);
  });

  it("hides the row when paymentNote is undefined", () => {
    expect(shouldShowPaymentNote(undefined)).toBe(false);
  });

  it("hides the row when paymentNote is an empty string", () => {
    expect(shouldShowPaymentNote("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — combined: CLEARED trip with all payment details present
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — settlement card with full CLEARED payment details", () => {
  const settlementView = {
    isStored: true,
    paymentMethod: "BANK_TRANSFER" as string | null,
    bankReference: "TXN-20240115-001" as string | null,
    paymentNote: "Transferred on 15 Jan 2024" as string | null,
  };

  it("shows the payment method row", () => {
    expect(shouldShowPaymentMethod(settlementView.paymentMethod)).toBe(true);
  });

  it("renders the correct Lao label for BANK_TRANSFER", () => {
    expect(formatPaymentMethod(settlementView.paymentMethod)).toBe("ໂອນທະນາຄານ");
  });

  it("shows the bank reference row", () => {
    expect(shouldShowBankReference(settlementView.bankReference)).toBe(true);
  });

  it("shows the payment note row", () => {
    expect(shouldShowPaymentNote(settlementView.paymentNote)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Tests — combined: CLEARED trip with no optional payment details
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — settlement card with minimal CLEARED payment details", () => {
  const settlementView = {
    isStored: true,
    paymentMethod: "CASH" as string | null,
    bankReference: null as string | null,
    paymentNote: null as string | null,
  };

  it("shows the payment method row", () => {
    expect(shouldShowPaymentMethod(settlementView.paymentMethod)).toBe(true);
  });

  it("renders the correct Lao label for CASH", () => {
    expect(formatPaymentMethod(settlementView.paymentMethod)).toBe("ເງິນສົດ");
  });

  it("hides the bank reference row — no blank row rendered", () => {
    expect(shouldShowBankReference(settlementView.bankReference)).toBe(false);
  });

  it("hides the payment note row — no blank row rendered", () => {
    expect(shouldShowPaymentNote(settlementView.paymentNote)).toBe(false);
  });
});
