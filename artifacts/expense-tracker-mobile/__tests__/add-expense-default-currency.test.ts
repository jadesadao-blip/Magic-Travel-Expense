import { computeDefaultCurrency } from "@/components/AddExpenseSheet";

describe("computeDefaultCurrency", () => {
  it("defaults to the single disbursed reserve currency (USD-only reserve)", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "LAK",
        categories: [
          { categoryName: "ຄ່າທີ່ພັກ", currency: "LAK" },
          { categoryName: "ເງິນແຮ", currency: "USD" },
        ],
      }),
    ).toBe("USD");
  });

  it("treats multiple V. sub-categories in the same currency as unambiguous", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "LAK",
        categories: [
          { categoryName: "V. ຄ່າອາຫານ", currency: "THB" },
          { categoryName: "V. ຄ່າເດີນທາງ", currency: "THB" },
        ],
      }),
    ).toBe("THB");
  });

  it("falls back to the base currency when reserve currencies are mixed", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "THB",
        categories: [
          { categoryName: "ເງິນແຮ", currency: "USD" },
          { categoryName: "V. ຄ່າອາຫານ", currency: "LAK" },
        ],
      }),
    ).toBe("THB");
  });

  it("falls back to the base currency when there is no reserve category", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "THB",
        categories: [{ categoryName: "ຄ່າທີ່ພັກ", currency: "THB" }],
      }),
    ).toBe("THB");
  });

  it("treats a null reserve currency as LAK", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "USD",
        categories: [{ categoryName: "ເງິນແຮ", currency: null }],
      }),
    ).toBe("LAK");
  });

  it("falls back to LAK when the base currency is not a known picker currency", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "XYZ",
        categories: [],
      }),
    ).toBe("LAK");
  });

  it("ignores an unknown single reserve currency and uses the base currency", () => {
    expect(
      computeDefaultCurrency({
        baseCurrency: "THB",
        categories: [{ categoryName: "ເງິນແຮ", currency: "XYZ" }],
      }),
    ).toBe("THB");
  });
});
