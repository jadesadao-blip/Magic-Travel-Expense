import type { BudgetCurrency } from "@workspace/api-client-react";

export interface SubItem {
  id: string;
  description: string;
  rawAmount: string;
  currency: BudgetCurrency;
}

export interface CategoryBlock {
  id: string;
  categoryName: string;
  subItems: SubItem[];
}
