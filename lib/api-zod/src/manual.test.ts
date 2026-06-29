import { describe, it, expect } from "vitest";
import {
  CreateExternalExpenseBody,
  UpdateExternalExpenseBody,
  CreateExternalTripBody,
  UpdateExternalActivityBody,
  CreateTemplateBody,
  UpdateTemplateBody,
} from "./manual";

const INFINITY_JSON_VALUE = 1e400;

describe("manual zod schemas — finite() guard", () => {
  describe("CreateExternalExpenseBody", () => {
    const base = {
      category: "Food",
      expenseDate: "2026-01-01",
      amountPaid: 100,
      currency: "LAK",
    };

    it("rejects Infinity amountPaid (e.g. JSON 1e400)", () => {
      const result = CreateExternalExpenseBody.safeParse({
        ...base,
        amountPaid: INFINITY_JSON_VALUE,
      });
      expect(result.success).toBe(false);
    });

    it("rejects -Infinity amountPaid", () => {
      const result = CreateExternalExpenseBody.safeParse({
        ...base,
        amountPaid: -Infinity,
      });
      expect(result.success).toBe(false);
    });

    it("rejects NaN amountPaid", () => {
      const result = CreateExternalExpenseBody.safeParse({
        ...base,
        amountPaid: NaN,
      });
      expect(result.success).toBe(false);
    });

    it("rejects Infinity exchangeRate", () => {
      const result = CreateExternalExpenseBody.safeParse({
        ...base,
        exchangeRate: INFINITY_JSON_VALUE,
      });
      expect(result.success).toBe(false);
    });

    it("accepts a valid finite amountPaid", () => {
      const result = CreateExternalExpenseBody.safeParse({ ...base });
      expect(result.success).toBe(true);
    });

    it("accepts a valid finite exchangeRate", () => {
      const result = CreateExternalExpenseBody.safeParse({
        ...base,
        exchangeRate: 8500,
      });
      expect(result.success).toBe(true);
    });
  });

  describe("UpdateExternalExpenseBody", () => {
    it("rejects Infinity amountPaid (e.g. JSON 1e400)", () => {
      const result = UpdateExternalExpenseBody.safeParse({
        amountPaid: INFINITY_JSON_VALUE,
      });
      expect(result.success).toBe(false);
    });

    it("rejects Infinity exchangeRate", () => {
      const result = UpdateExternalExpenseBody.safeParse({
        exchangeRate: INFINITY_JSON_VALUE,
      });
      expect(result.success).toBe(false);
    });

    it("accepts a partial update with finite values", () => {
      const result = UpdateExternalExpenseBody.safeParse({ amountPaid: 50 });
      expect(result.success).toBe(true);
    });
  });

  describe("CreateExternalTripBody — exchangeRates and plannedAmount", () => {
    const base = {
      tripName: "Test Trip",
      startDate: "2026-01-01",
      endDate: "2026-01-05",
    };

    it("rejects Infinity exchange rate", () => {
      const result = CreateExternalTripBody.safeParse({
        ...base,
        exchangeRates: [{ currency: "USD", rate: INFINITY_JSON_VALUE }],
      });
      expect(result.success).toBe(false);
    });

    it("rejects Infinity plannedAmount on activity", () => {
      const result = CreateExternalTripBody.safeParse({
        ...base,
        activities: [{ name: "Hotel", plannedAmount: INFINITY_JSON_VALUE }],
      });
      expect(result.success).toBe(false);
    });

    it("accepts a valid trip body", () => {
      const result = CreateExternalTripBody.safeParse({
        ...base,
        exchangeRates: [{ currency: "USD", rate: 18500 }],
        activities: [{ name: "Hotel", plannedAmount: 500000 }],
      });
      expect(result.success).toBe(true);
    });
  });

  describe("UpdateExternalActivityBody", () => {
    it("rejects Infinity plannedAmount", () => {
      const result = UpdateExternalActivityBody.safeParse({
        plannedAmount: INFINITY_JSON_VALUE,
      });
      expect(result.success).toBe(false);
    });

    it("accepts null plannedAmount", () => {
      const result = UpdateExternalActivityBody.safeParse({
        plannedAmount: null,
      });
      expect(result.success).toBe(true);
    });
  });

  describe("CreateTemplateBody — allocatedAmount", () => {
    it("rejects Infinity allocatedAmount", () => {
      const result = CreateTemplateBody.safeParse({
        name: "My Template",
        categories: [{ categoryName: "Food", allocatedAmount: INFINITY_JSON_VALUE }],
      });
      expect(result.success).toBe(false);
    });

    it("accepts finite allocatedAmount", () => {
      const result = CreateTemplateBody.safeParse({
        name: "My Template",
        categories: [{ categoryName: "Food", allocatedAmount: 1000000 }],
      });
      expect(result.success).toBe(true);
    });
  });

  describe("UpdateTemplateBody — allocatedAmount", () => {
    it("rejects Infinity allocatedAmount", () => {
      const result = UpdateTemplateBody.safeParse({
        categories: [{ categoryName: "Food", allocatedAmount: INFINITY_JSON_VALUE }],
      });
      expect(result.success).toBe(false);
    });
  });
});
