/**
 * External expense-type key normalization (src/lib/externalExpenseTypes.ts).
 *
 * The expense "category" is stored as a stable key so the tag can render in
 * the viewer's language. Legacy rows stored the localized label itself, so
 * the resolver must round-trip: key, Lao legacy label, English legacy label,
 * historical aliases, and free-typed categories (kept as-is).
 */
import { describe, expect, it } from "vitest";
import {
  externalExpenseTypeKey,
  formatExternalExpenseType,
} from "@/lib/externalExpenseTypes";
import { externalLo, externalEn } from "@/i18n/strings/external";

describe("externalExpenseTypeKey", () => {
  it("passes stable keys through unchanged", () => {
    expect(externalExpenseTypeKey("transport")).toBe("transport");
    expect(externalExpenseTypeKey("other")).toBe("other");
  });

  it("maps legacy Lao labels to their keys", () => {
    expect(externalExpenseTypeKey("ຄ່າລົດ")).toBe("transport");
    expect(externalExpenseTypeKey("ຄ່າອາຫານ")).toBe("food");
    expect(externalExpenseTypeKey("ຊື້ເຄື່ອງ")).toBe("shopping");
    expect(externalExpenseTypeKey("ອື່ນໆ")).toBe("other");
  });

  it("maps the historical ຄ່າຊອບປິ້ງ alias to shopping", () => {
    expect(externalExpenseTypeKey("ຄ່າຊອບປິ້ງ")).toBe("shopping");
  });

  it("maps the retired drinks category (key and labels) to food", () => {
    expect(externalExpenseTypeKey("drinks")).toBe("food");
    expect(externalExpenseTypeKey("ຄ່າເຄື່ອງດື່ມ")).toBe("food");
    expect(externalExpenseTypeKey("Drinks")).toBe("food");
  });

  it("maps legacy English labels to their keys", () => {
    expect(externalExpenseTypeKey("Transport")).toBe("transport");
    expect(externalExpenseTypeKey("Souvenirs")).toBe("souvenirs");
  });

  it("returns null for free-typed categories and empty values", () => {
    expect(externalExpenseTypeKey("Taxi to airport")).toBeNull();
    expect(externalExpenseTypeKey("")).toBeNull();
    expect(externalExpenseTypeKey(null)).toBeNull();
    expect(externalExpenseTypeKey(undefined)).toBeNull();
  });
});

describe("formatExternalExpenseType", () => {
  it("renders a stored key in the active locale", () => {
    expect(formatExternalExpenseType(externalLo.expenseTypes, "transport")).toBe("ຄ່າລົດ");
    expect(formatExternalExpenseType(externalEn.expenseTypes, "transport")).toBe("Transport");
  });

  it("renders a legacy Lao label in English when EN is active", () => {
    expect(formatExternalExpenseType(externalEn.expenseTypes, "ຄ່າເຄື່ອງດື່ມ")).toBe("Food & Drinks");
    expect(formatExternalExpenseType(externalEn.expenseTypes, "ຄ່າຊອບປິ້ງ")).toBe("Shopping");
  });

  it("renders retired drinks rows under the merged Food & Drinks label", () => {
    expect(formatExternalExpenseType(externalLo.expenseTypes, "drinks")).toBe("ຄ່າອາຫານ ແລະ ເຄື່ອງດື່ມ");
    expect(formatExternalExpenseType(externalEn.expenseTypes, "drinks")).toBe("Food & Drinks");
  });

  it("keeps free-typed categories as-is in both locales", () => {
    expect(formatExternalExpenseType(externalLo.expenseTypes, "Taxi to airport")).toBe("Taxi to airport");
    expect(formatExternalExpenseType(externalEn.expenseTypes, "Taxi to airport")).toBe("Taxi to airport");
  });
});
