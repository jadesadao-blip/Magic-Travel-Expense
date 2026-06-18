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
      allocatedAmount: zod.number(),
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
        allocatedAmount: zod.number(),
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
