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

// Per-currency "cash brought" entry: the amount is in `currency` units (NOT a
// kip equivalent). The server derives trips.total_cash (LAK) from these rows
// using the trip's configured rates at write time.
const ExternalCashAmount = zod.object({
  currency: zod.string().min(1),
  amount: zod.number().positive().finite(),
});

const ExternalActivityInput = zod.object({
  name: zod.string().min(1),
  plannedAmount: zod.number().nonnegative().finite().nullish(),
  dayNumber: zod.number().int().positive().nullish(),
});

// Time-of-day slot an external expense is recorded for: morning / noon / night.
export const ExternalTimeSlot = zod.enum(["morning", "noon", "night"]);

// Funding source an external expense was paid with. Legacy rows (null) count
// as CASH everywhere.
export const ExternalPaymentMethod = zod.enum(["CASH", "CREDIT_CARD"]);

export const CreateExternalTripBody = zod.object({
  tripName: zod.string().min(1),
  destination: zod.string().nullish(),
  startDate: zod.string().min(1),
  endDate: zod.string().min(1),
  baseCurrency: zod.string().optional(),
  exchangeRates: zod.array(ExternalExchangeRate).optional(),
  activities: zod.array(ExternalActivityInput).optional(),
  // Total cash the traveller physically brought on the trip (LAK equivalent).
  // Legacy single-figure field; ignored when cashAmounts is provided.
  totalCash: zod.number().nonnegative().finite().nullish(),
  // Per-currency breakdown of the cash brought. When present the server
  // derives totalCash from it (rejecting currencies without a usable rate).
  cashAmounts: zod.array(ExternalCashAmount).nullish(),
  // Per-currency credit-card limit breakdown (same shape/rules as cashAmounts).
  // Omitted or null/empty = no credit card on the plan.
  creditCardAmounts: zod.array(ExternalCashAmount).nullish(),
});

export const CreateExternalTripResponse = zod.object({
  id: zod.number(),
});

export const UpdateExternalTripParams = zod.object({
  tripId: zod.coerce.number(),
});

export const UpdateExternalTripBody = zod.object({
  exchangeRates: zod.array(ExternalExchangeRate).optional(),
  // Legacy single-figure cash field; ignored when cashAmounts is provided.
  totalCash: zod.number().nonnegative().finite().nullish(),
  // Per-currency breakdown of the cash brought. Empty array or null clears
  // both the breakdown and the derived totalCash.
  cashAmounts: zod.array(ExternalCashAmount).nullish(),
  // Per-currency credit-card limit breakdown. Field-presence semantics match
  // cashAmounts: omitted = keep as-is; empty array or null = remove the card.
  creditCardAmounts: zod.array(ExternalCashAmount).nullish(),
  tripName: zod.string().min(1).optional(),
  destination: zod.string().nullish(),
  startDate: zod.string().optional(),
  endDate: zod.string().optional(),
});

export const ExternalSharePermission = zod.enum(["OWNER", "EDIT", "VIEW"]);

export const ExternalCurrencyTotal = zod.object({
  currency: zod.string(),
  amount: zod.number(),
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
  // Cash the traveller brought, stored as a LAK-equivalent (divide by baseRate
  // to show it in the trip's base currency). Null when never set.
  totalCash: zod.number().nullable(),
  // Per-currency breakdown of the cash brought. Null on legacy trips that only
  // carry the single totalCash figure.
  cashAmounts: zod.array(ExternalCashAmount).nullable(),
  // Per-currency credit-card limit breakdown + its derived LAK total. Null on
  // plans without a credit card.
  creditCardAmounts: zod.array(ExternalCashAmount).nullable(),
  totalCredit: zod.number().nullable(),
  // LAK per 1 unit of the trip's base currency. Null when the base currency is
  // LAK or no matching rate is configured; callers then treat amounts as LAK.
  baseRate: zod.number().nullable(),
  expenseCount: zod.number(),
  currencyTotals: zod.array(ExternalCurrencyTotal),
  // Caller's permission on this plan and whether they own it. Lets a shared
  // user's list distinguish owned vs shared plans and gate edit controls.
  permission: ExternalSharePermission,
  isOwner: zod.boolean(),
});

export const ListExternalTripsResponse = zod.array(ExternalTripListItem);

export const ExternalActivity = zod.object({
  id: zod.number(),
  tripId: zod.number(),
  name: zod.string(),
  plannedAmount: zod.number().nullable(),
  actualLak: zod.number(),
  dayNumber: zod.number().int().nullable(),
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
  dayNumber: zod.number().int().nullable(),
  timeSlot: ExternalTimeSlot.nullable(),
  // Funding source (CASH/CREDIT_CARD). Null on legacy rows — treat as CASH.
  paymentMethod: ExternalPaymentMethod.nullable(),
  attachments: zod.array(ExternalAttachment),
  // Who logged this expense — surfaced as "Recorded by" (avatar + name) in the
  // detail view. Null on older rows recorded before this was captured.
  recordedBy: zod.string().nullable(),
  recordedByUser: zod
    .object({
      userId: zod.number(),
      name: zod.string().nullable(),
      avatarUrl: zod.string().nullable().optional(),
    })
    .nullable(),
});

// A recorded cash exchange on an external plan: "gave X of currency A,
// received Y of currency B". The rate is always derived from the two amounts
// (never typed): `rate` = amountReceived / amountGiven (units of toCurrency
// per 1 unit of fromCurrency), for display like "1 USD = 1.35 SGD".
export const ExternalExchangeRecord = zod.object({
  id: zod.number(),
  tripId: zod.number(),
  fromCurrency: zod.string(),
  amountGiven: zod.number(),
  toCurrency: zod.string(),
  amountReceived: zod.number(),
  rate: zod.number(),
  createdAt: zod.string(),
});

export const CreateExternalExchangeParams = zod.object({
  tripId: zod.coerce.number(),
});

export const CreateExternalExchangeBody = zod.object({
  fromCurrency: zod.string().min(1),
  amountGiven: zod.number().positive().finite(),
  toCurrency: zod.string().min(1),
  amountReceived: zod.number().positive().finite(),
});

export const CreateExternalExchangeResponse = zod.object({
  id: zod.number(),
});

export const UpdateExternalExchangeParams = zod.object({
  exchangeId: zod.coerce.number(),
});

export const UpdateExternalExchangeBody = zod.object({
  fromCurrency: zod.string().min(1).optional(),
  amountGiven: zod.number().positive().finite().optional(),
  toCurrency: zod.string().min(1).optional(),
  amountReceived: zod.number().positive().finite().optional(),
});

export const DeleteExternalExchangeParams = zod.object({
  exchangeId: zod.coerce.number(),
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
    // Configured rates merged with exchange-derived rates (LAK per 1 unit).
    // For a currency the traveller actually exchanged into, the derived
    // volume-weighted rate takes precedence over any configured rate — spend
    // in that currency must convert at the rate the traveller actually got.
    effectiveRates: zod.array(ExternalExchangeRate),
    totalCash: zod.number().nullable(),
    // Per-currency breakdown of the cash brought. Null on legacy trips that
    // only carry the single totalCash figure.
    cashAmounts: zod.array(ExternalCashAmount).nullable(),
    // Per-currency credit-card limit breakdown + its derived LAK total. Null
    // on plans without a credit card.
    creditCardAmounts: zod.array(ExternalCashAmount).nullable(),
    totalCredit: zod.number().nullable(),
    // Trip owner (the traveller) — shown in the detail header. ownerAvatarUrl is
    // the object-storage path; clients load it via GET /users/:id/avatar.
    ownerId: zod.number(),
    ownerName: zod.string(),
    ownerAvatarUrl: zod.string().nullable(),
    // Caller's permission on this plan; the UI gates edit controls on it.
    permission: ExternalSharePermission,
    isOwner: zod.boolean(),
  }),
  activities: zod.array(ExternalActivity),
  expenses: zod.array(ExternalExpense),
  // Cash exchanges recorded on this plan, oldest first.
  exchanges: zod.array(ExternalExchangeRecord),
  summary: zod.object({
    plannedTotal: zod.number(),
    actualTotal: zod.number(),
    byActivity: zod.array(ExternalSummaryRow),
    byCategory: zod.array(ExternalSummaryRow),
    currencyTotals: zod.array(ExternalCurrencyTotal),
    // Per-currency cash on hand: cash brought − exchanged away + exchanged
    // into − cash (non-credit) spend, per currency. Negative values surface
    // data-entry problems rather than being hidden.
    cashBalances: zod.array(ExternalCurrencyTotal),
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
  dayNumber: zod.number().int().positive().nullish(),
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
  dayNumber: zod.number().int().positive().nullish(),
  timeSlot: ExternalTimeSlot.nullish(),
  // CASH (default when omitted/null) or CREDIT_CARD; the server rejects
  // CREDIT_CARD when the plan has no credit card configured.
  paymentMethod: ExternalPaymentMethod.nullish(),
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
  dayNumber: zod.number().int().positive().nullish(),
  timeSlot: ExternalTimeSlot.nullish(),
  // CASH (default when omitted/null) or CREDIT_CARD; the server rejects
  // CREDIT_CARD when the plan has no credit card configured.
  paymentMethod: ExternalPaymentMethod.nullish(),
  attachments: zod.array(ExternalAttachmentInput).optional(),
});

export const DeleteExternalExpenseParams = zod.object({
  expenseId: zod.coerce.number(),
});

export const ExternalMutationResponse = zod.object({
  success: zod.boolean(),
});

export const RemapExternalCurrencyParams = zod.object({
  tripId: zod.coerce.number(),
});

export const RemapExternalCurrencyBody = zod.object({
  fromCurrency: zod.string().min(1),
  toCurrency: zod.string().min(1),
});

// ── Plan sharing ─────────────────────────────────────────────────────────────
// An external plan owner shares their plan with other users (external OR
// employee), each granted VIEW (read-only) or EDIT. Backed by trip_collaborators
// (OWNER/EDITOR/VIEWER); the API speaks OWNER/EDIT/VIEW.

export const ExternalShareParams = zod.object({
  tripId: zod.coerce.number(),
});

export const ExternalShareUserParams = zod.object({
  tripId: zod.coerce.number(),
  userId: zod.coerce.number(),
});

export const AddExternalShareBody = zod.object({
  userId: zod.number().int().positive(),
  permission: zod.enum(["EDIT", "VIEW"]),
});

export const UpdateExternalShareBody = zod.object({
  permission: zod.enum(["EDIT", "VIEW"]),
});

export const ExternalShare = zod.object({
  userId: zod.number(),
  userName: zod.string(),
  email: zod.string().nullable(),
  avatarUrl: zod.string().nullable(),
  department: zod.string().nullable(),
  permission: ExternalSharePermission,
  isOwner: zod.boolean(),
  joinedAt: zod.string(),
});

export const ListExternalSharesResponse = zod.array(ExternalShare);
