import * as zod from "zod";
import { ListTemplatesResponseItem } from "./generated/api";

export const GetTemplateParams = zod.object({
  id: zod.coerce.number(),
});

export const GetTemplateResponse = ListTemplatesResponseItem;

export const CreateTemplateBody = zod.object({
  name: zod.string().min(1),
  description: zod.string().nullish(),
  baseCurrency: zod.string().optional(),
  categories: zod.array(
    zod.object({
      categoryName: zod.string().min(1),
      allocatedAmount: zod.number().finite(),
    }),
  ),
});

export const CreateTemplateResponse = ListTemplatesResponseItem;

export const UpdateTemplateParams = zod.object({
  id: zod.coerce.number(),
});

export const UpdateTemplateBody = zod.object({
  name: zod.string().min(1).optional(),
  description: zod.string().nullish(),
  baseCurrency: zod.string().optional(),
  categories: zod
    .array(
      zod.object({
        categoryName: zod.string().min(1),
        allocatedAmount: zod.number().finite(),
      }),
    )
    .optional(),
});

export const UpdateTemplateResponse = ListTemplatesResponseItem;

export const DeleteTemplateParams = zod.object({
  id: zod.coerce.number(),
});

export const TripSettlementRecord = zod.object({
  id: zod.number(),
  tripId: zod.number(),
  actualTotalLak: zod.number(),
  advanceAmountLak: zod.number(),
  settlementAmount: zod.number(),
  settlementFormula: zod.string().nullish(),
  paymentMethod: zod.string(),
  bankReference: zod.string().nullish(),
  paymentNote: zod.string().nullish(),
  settledById: zod.number().nullish(),
  settledAt: zod.coerce.date().nullish(),
  createdAt: zod.coerce.date(),
  // Multi-currency settlement breakdown. Stored as Postgres numeric columns,
  // which serialize as strings, so coerce them back to numbers for the client.
  advanceUsd: zod.coerce.number().nullish(),
  exchangedUsd: zod.coerce.number().nullish(),
  remainingUsd: zod.coerce.number().nullish(),
  advanceFcy: zod.coerce.number().nullish(),
  spentFcy: zod.coerce.number().nullish(),
  remainingFcy: zod.coerce.number().nullish(),
  returnedFcyAsUsd: zod.coerce.number().nullish(),
  returnedUsd: zod.coerce.number().nullish(),
  returnedFcy: zod.coerce.number().nullish(),
  fcyCode: zod.string().nullish(),
  closingRate: zod.coerce.number().nullish(),
  netExpenseUsd: zod.coerce.number().nullish(),
});

export const GetTripSettlementParams = zod.object({
  tripId: zod.coerce.number(),
});

export const GetTripSettlementResponse = TripSettlementRecord;

export const SaveAsTemplateParams = zod.object({
  tripId: zod.coerce.number(),
});

export const SaveAsTemplateBody = zod.object({
  name: zod.string().min(1),
  description: zod.string().nullish(),
  baseCurrency: zod.string().optional(),
});

export const SaveAsTemplateResponse = ListTemplatesResponseItem;

// ---------------------------------------------------------------------------
// External-user (activities-based) mode. External accounts plan trips around a
// list of free-text activities with optional planned amounts and record
// free-typed expenses. These schemas are hand-maintained (no orval codegen).
// ---------------------------------------------------------------------------

const ExternalExchangeRate = zod.object({
  currency: zod.string().min(1),
  rate: zod.number().positive().finite(),
});

const ExternalActivityInput = zod.object({
  name: zod.string().min(1),
  plannedAmount: zod.number().nonnegative().finite().nullish(),
});

export const CreateExternalTripBody = zod.object({
  tripName: zod.string().min(1),
  destination: zod.string().nullish(),
  startDate: zod.string().min(1),
  endDate: zod.string().min(1),
  exchangeRates: zod.array(ExternalExchangeRate).optional(),
  activities: zod.array(ExternalActivityInput).optional(),
});

export const CreateExternalTripResponse = zod.object({
  id: zod.number(),
});

export const UpdateExternalTripParams = zod.object({
  tripId: zod.coerce.number(),
});

export const UpdateExternalTripBody = zod.object({
  exchangeRates: zod.array(ExternalExchangeRate),
});

export const ExternalTripListItem = zod.object({
  id: zod.number(),
  tripName: zod.string(),
  destination: zod.string().nullish(),
  startDate: zod.string(),
  endDate: zod.string(),
  baseCurrency: zod.string(),
  plannedTotal: zod.number(),
  actualTotalLak: zod.number(),
  expenseCount: zod.number(),
});

export const ListExternalTripsResponse = zod.array(ExternalTripListItem);

export const ExternalActivity = zod.object({
  id: zod.number(),
  tripId: zod.number(),
  name: zod.string(),
  plannedAmount: zod.number().nullable(),
  actualLak: zod.number(),
});

export const ExternalAttachment = zod.object({
  id: zod.number(),
  fileType: zod.string(),
  fileUrl: zod.string(),
});

export const ExternalExpense = zod.object({
  id: zod.number(),
  tripId: zod.number(),
  activityId: zod.number().nullable(),
  activityName: zod.string().nullable(),
  category: zod.string(),
  expenseDate: zod.string(),
  amountPaid: zod.number(),
  currency: zod.string(),
  exchangeRate: zod.number(),
  amountLak: zod.number(),
  remark: zod.string().nullable(),
  attachments: zod.array(ExternalAttachment),
});

export const ExternalSummaryRow = zod.object({
  key: zod.string(),
  plannedAmount: zod.number().nullable(),
  actualLak: zod.number(),
});

export const GetExternalTripParams = zod.object({
  tripId: zod.coerce.number(),
});

export const GetExternalTripResponse = zod.object({
  trip: zod.object({
    id: zod.number(),
    tripName: zod.string(),
    destination: zod.string().nullish(),
    startDate: zod.string(),
    endDate: zod.string(),
    baseCurrency: zod.string(),
    exchangeRates: zod.array(ExternalExchangeRate),
  }),
  activities: zod.array(ExternalActivity),
  expenses: zod.array(ExternalExpense),
  summary: zod.object({
    plannedTotal: zod.number(),
    actualTotal: zod.number(),
    byActivity: zod.array(ExternalSummaryRow),
    byCategory: zod.array(ExternalSummaryRow),
  }),
});

export const CreateExternalActivityParams = zod.object({
  tripId: zod.coerce.number(),
});

export const CreateExternalActivityBody = ExternalActivityInput;

export const UpdateExternalActivityParams = zod.object({
  activityId: zod.coerce.number(),
});

export const UpdateExternalActivityBody = zod.object({
  name: zod.string().min(1).optional(),
  plannedAmount: zod.number().nonnegative().finite().nullish(),
});

export const DeleteExternalActivityParams = zod.object({
  activityId: zod.coerce.number(),
});

export const ExternalAttachmentInput = zod.object({
  fileType: zod.string().min(1),
  fileUrl: zod.string().min(1),
});

export const CreateExternalExpenseParams = zod.object({
  tripId: zod.coerce.number(),
});

export const CreateExternalExpenseBody = zod.object({
  activityId: zod.number().nullish(),
  category: zod.string().min(1),
  expenseDate: zod.string().min(1),
  amountPaid: zod.number().nonnegative().finite(),
  currency: zod.string().min(1),
  exchangeRate: zod.number().positive().finite().optional(),
  remark: zod.string().nullish(),
  attachments: zod.array(ExternalAttachmentInput).optional(),
});

export const UpdateExternalExpenseParams = zod.object({
  expenseId: zod.coerce.number(),
});

export const UpdateExternalExpenseBody = zod.object({
  activityId: zod.number().nullish(),
  category: zod.string().min(1).optional(),
  expenseDate: zod.string().min(1).optional(),
  amountPaid: zod.number().nonnegative().finite().optional(),
  currency: zod.string().min(1).optional(),
  exchangeRate: zod.number().positive().finite().optional(),
  remark: zod.string().nullish(),
  attachments: zod.array(ExternalAttachmentInput).optional(),
});

export const DeleteExternalExpenseParams = zod.object({
  expenseId: zod.coerce.number(),
});

export const ExternalMutationResponse = zod.object({
  success: zod.boolean(),
});
