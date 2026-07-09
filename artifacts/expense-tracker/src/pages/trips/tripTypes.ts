import type { BudgetCurrency } from "@workspace/api-client-react";

export interface SubItem {
  id: string;
  description: string;
  rawAmount: string;
  currency: BudgetCurrency;
  autoCalc?: boolean;
  managerException?: boolean;
  autoPopulated?: boolean;
  roomType?: "single" | "shared";
  roomOccupantIds?: string[];
  reducedByPresident?: boolean;
}

export interface CategoryAttachment {
  fileType: string;
  fileUrl: string;
  fileName?: string;
}

export interface CategoryBlock {
  id: string;
  categoryName: string;
  subItems: SubItem[];
  attachments?: CategoryAttachment[];
}

export interface Participant {
  id: string;
  userId: number | null;
  userName: string;
  role: string;
  perDiemRate: number;
  accommodationRate: number;
  levelNumber: number | null;
  isExternalGuest?: boolean;
  gender?: "MALE" | "FEMALE" | "UNSPECIFIED";
}

export interface EmployeeLevel {
  levelNumber: number;
  levelName: string;
  perDiemRate: number;
  accommodationRate: number;
}

export interface EmployeeOption {
  id: number;
  fullName: string;
  employeeCode: string | null;
  role: string;
  perDiemRate: number;
  accommodationRate: number;
  levelNumber: number | null;
  gender?: "MALE" | "FEMALE" | "UNSPECIFIED";
}
