import { useMutation, useQuery } from "@tanstack/react-query";
import type {
  MutationFunction,
  QueryFunction,
  QueryKey,
  UseMutationOptions,
  UseMutationResult,
  UseQueryOptions,
  UseQueryResult,
} from "@tanstack/react-query";

import type {
  AddExternalShareBody,
  CreateExternalActivityBody,
  CreateExternalExchangeBody,
  CreateExternalExchangeResponse,
  CreateExternalExpenseBody,
  CreateExternalTripBody,
  CreateExternalTripResponse,
  ErrorEnvelope,
  ExternalMutationResponse,
  GetExternalTripResponse,
  ListExternalSharesResponse,
  ListExternalTripsResponse,
  RemapExternalCurrencyBody,
  UpdateExternalActivityBody,
  UpdateExternalExchangeBody,
  UpdateExternalExpenseBody,
  UpdateExternalShareBody,
  UpdateExternalTripBody,
} from "./generated/api.schemas";
import { customFetch } from "./custom-fetch";
import type { BodyType, ErrorType } from "./custom-fetch";

type SecondParameter<T extends (...args: never) => unknown> = Parameters<T>[1];

// ── GET /external/trips ──────────────────────────────────────────────────────

export const getListExternalTripsUrl = () => `/api/external/trips`;

export const listExternalTrips = async (
  options?: RequestInit
): Promise<ListExternalTripsResponse> =>
  customFetch<ListExternalTripsResponse>(getListExternalTripsUrl(), {
    ...options,
    method: "GET",
  });

export const getListExternalTripsQueryKey = () =>
  [`/api/external/trips`] as const;

export const getListExternalTripsQueryOptions = <
  TData = Awaited<ReturnType<typeof listExternalTrips>>,
  TError = ErrorType<ErrorEnvelope>
>(options?: {
  query?: UseQueryOptions<Awaited<ReturnType<typeof listExternalTrips>>, TError, TData>;
  request?: SecondParameter<typeof customFetch>;
}) => {
  const { query: queryOptions, request: requestOptions } = options ?? {};
  const queryKey = queryOptions?.queryKey ?? getListExternalTripsQueryKey();
  const queryFn: QueryFunction<Awaited<ReturnType<typeof listExternalTrips>>> = ({
    signal,
  }) => listExternalTrips({ signal, ...requestOptions });
  return {
    queryKey,
    queryFn,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof listExternalTrips>>, TError, TData> & {
    queryKey: QueryKey;
  };
};

export function useListExternalTrips<
  TData = Awaited<ReturnType<typeof listExternalTrips>>,
  TError = ErrorType<ErrorEnvelope>
>(options?: {
  query?: UseQueryOptions<Awaited<ReturnType<typeof listExternalTrips>>, TError, TData>;
  request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & { queryKey: QueryKey } {
  const queryOptions = getListExternalTripsQueryOptions(options);
  const query = useQuery(queryOptions) as UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
  };
  return { ...query, queryKey: queryOptions.queryKey };
}

// ── GET /external/trips/:tripId ──────────────────────────────────────────────

export const getGetExternalTripUrl = (tripId: number) =>
  `/api/external/trips/${tripId}`;

export const getExternalTrip = async (
  tripId: number,
  options?: RequestInit
): Promise<GetExternalTripResponse> =>
  customFetch<GetExternalTripResponse>(getGetExternalTripUrl(tripId), {
    ...options,
    method: "GET",
  });

export const getGetExternalTripQueryKey = (tripId: number) =>
  [`/api/external/trips/${tripId}`] as const;

export const getGetExternalTripQueryOptions = <
  TData = Awaited<ReturnType<typeof getExternalTrip>>,
  TError = ErrorType<ErrorEnvelope>
>(
  tripId: number,
  options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getExternalTrip>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
  }
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {};
  const queryKey = queryOptions?.queryKey ?? getGetExternalTripQueryKey(tripId);
  const queryFn: QueryFunction<Awaited<ReturnType<typeof getExternalTrip>>> = ({
    signal,
  }) => getExternalTrip(tripId, { signal, ...requestOptions });
  return {
    queryKey,
    queryFn,
    enabled: !!tripId,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getExternalTrip>>, TError, TData> & {
    queryKey: QueryKey;
  };
};

export function useGetExternalTrip<
  TData = Awaited<ReturnType<typeof getExternalTrip>>,
  TError = ErrorType<ErrorEnvelope>
>(
  tripId: number,
  options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getExternalTrip>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
  }
): UseQueryResult<TData, TError> & { queryKey: QueryKey } {
  const queryOptions = getGetExternalTripQueryOptions(tripId, options);
  const query = useQuery(queryOptions) as UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
  };
  return { ...query, queryKey: queryOptions.queryKey };
}

// ── POST /external/trips ─────────────────────────────────────────────────────

export const createExternalTrip = async (
  createExternalTripBody: CreateExternalTripBody,
  options?: RequestInit
): Promise<CreateExternalTripResponse> =>
  customFetch<CreateExternalTripResponse>(getListExternalTripsUrl(), {
    ...options,
    method: "POST",
    headers: { "Content-Type": "application/json", ...options?.headers },
    body: JSON.stringify(createExternalTripBody),
  });

export const getCreateExternalTripMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalTrip>>,
    TError,
    { data: BodyType<CreateExternalTripBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof createExternalTrip>>,
  TError,
  { data: BodyType<CreateExternalTripBody> },
  TContext
> => {
  const mutationKey = ["createExternalTrip"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createExternalTrip>>,
    { data: BodyType<CreateExternalTripBody> }
  > = ({ data }) => createExternalTrip(data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useCreateExternalTrip = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalTrip>>,
    TError,
    { data: BodyType<CreateExternalTripBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof createExternalTrip>>,
  TError,
  { data: BodyType<CreateExternalTripBody> },
  TContext
> => useMutation(getCreateExternalTripMutationOptions(options));

// ── PATCH /external/trips/:tripId ────────────────────────────────────────────

export const updateExternalTrip = async (
  tripId: number,
  updateExternalTripBody: UpdateExternalTripBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(getGetExternalTripUrl(tripId), {
    ...options,
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...options?.headers },
    body: JSON.stringify(updateExternalTripBody),
  });

export const getUpdateExternalTripMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalTrip>>,
    TError,
    { tripId: number; data: BodyType<UpdateExternalTripBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateExternalTrip>>,
  TError,
  { tripId: number; data: BodyType<UpdateExternalTripBody> },
  TContext
> => {
  const mutationKey = ["updateExternalTrip"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateExternalTrip>>,
    { tripId: number; data: BodyType<UpdateExternalTripBody> }
  > = ({ tripId, data }) => updateExternalTrip(tripId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useUpdateExternalTrip = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalTrip>>,
    TError,
    { tripId: number; data: BodyType<UpdateExternalTripBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof updateExternalTrip>>,
  TError,
  { tripId: number; data: BodyType<UpdateExternalTripBody> },
  TContext
> => useMutation(getUpdateExternalTripMutationOptions(options));

// ── POST /external/trips/:tripId/activities ──────────────────────────────────

export const createExternalActivity = async (
  tripId: number,
  createExternalActivityBody: CreateExternalActivityBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/trips/${tripId}/activities`,
    {
      ...options,
      method: "POST",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(createExternalActivityBody),
    }
  );

export const getCreateExternalActivityMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalActivity>>,
    TError,
    { tripId: number; data: BodyType<CreateExternalActivityBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof createExternalActivity>>,
  TError,
  { tripId: number; data: BodyType<CreateExternalActivityBody> },
  TContext
> => {
  const mutationKey = ["createExternalActivity"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createExternalActivity>>,
    { tripId: number; data: BodyType<CreateExternalActivityBody> }
  > = ({ tripId, data }) => createExternalActivity(tripId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useCreateExternalActivity = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalActivity>>,
    TError,
    { tripId: number; data: BodyType<CreateExternalActivityBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof createExternalActivity>>,
  TError,
  { tripId: number; data: BodyType<CreateExternalActivityBody> },
  TContext
> => useMutation(getCreateExternalActivityMutationOptions(options));

// ── PATCH /external/activities/:activityId ───────────────────────────────────

export const updateExternalActivity = async (
  activityId: number,
  updateExternalActivityBody: UpdateExternalActivityBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/activities/${activityId}`,
    {
      ...options,
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(updateExternalActivityBody),
    }
  );

export const getUpdateExternalActivityMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalActivity>>,
    TError,
    { activityId: number; data: BodyType<UpdateExternalActivityBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateExternalActivity>>,
  TError,
  { activityId: number; data: BodyType<UpdateExternalActivityBody> },
  TContext
> => {
  const mutationKey = ["updateExternalActivity"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateExternalActivity>>,
    { activityId: number; data: BodyType<UpdateExternalActivityBody> }
  > = ({ activityId, data }) =>
    updateExternalActivity(activityId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useUpdateExternalActivity = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalActivity>>,
    TError,
    { activityId: number; data: BodyType<UpdateExternalActivityBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof updateExternalActivity>>,
  TError,
  { activityId: number; data: BodyType<UpdateExternalActivityBody> },
  TContext
> => useMutation(getUpdateExternalActivityMutationOptions(options));

// ── DELETE /external/activities/:activityId ──────────────────────────────────

export const deleteExternalActivity = async (
  activityId: number,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/activities/${activityId}`,
    { ...options, method: "DELETE" }
  );

export const getDeleteExternalActivityMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteExternalActivity>>,
    TError,
    { activityId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteExternalActivity>>,
  TError,
  { activityId: number },
  TContext
> => {
  const mutationKey = ["deleteExternalActivity"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteExternalActivity>>,
    { activityId: number }
  > = ({ activityId }) => deleteExternalActivity(activityId, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useDeleteExternalActivity = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteExternalActivity>>,
    TError,
    { activityId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof deleteExternalActivity>>,
  TError,
  { activityId: number },
  TContext
> => useMutation(getDeleteExternalActivityMutationOptions(options));

// ── POST /external/trips/:tripId/expenses ────────────────────────────────────

export const createExternalExpense = async (
  tripId: number,
  createExternalExpenseBody: CreateExternalExpenseBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/trips/${tripId}/expenses`,
    {
      ...options,
      method: "POST",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(createExternalExpenseBody),
    }
  );

export const getCreateExternalExpenseMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalExpense>>,
    TError,
    { tripId: number; data: BodyType<CreateExternalExpenseBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof createExternalExpense>>,
  TError,
  { tripId: number; data: BodyType<CreateExternalExpenseBody> },
  TContext
> => {
  const mutationKey = ["createExternalExpense"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof createExternalExpense>>,
    { tripId: number; data: BodyType<CreateExternalExpenseBody> }
  > = ({ tripId, data }) => createExternalExpense(tripId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useCreateExternalExpense = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalExpense>>,
    TError,
    { tripId: number; data: BodyType<CreateExternalExpenseBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof createExternalExpense>>,
  TError,
  { tripId: number; data: BodyType<CreateExternalExpenseBody> },
  TContext
> => useMutation(getCreateExternalExpenseMutationOptions(options));

// ── PATCH /external/expenses/:expenseId ──────────────────────────────────────

export const updateExternalExpense = async (
  expenseId: number,
  updateExternalExpenseBody: UpdateExternalExpenseBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/expenses/${expenseId}`,
    {
      ...options,
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(updateExternalExpenseBody),
    }
  );

export const getUpdateExternalExpenseMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalExpense>>,
    TError,
    { expenseId: number; data: BodyType<UpdateExternalExpenseBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof updateExternalExpense>>,
  TError,
  { expenseId: number; data: BodyType<UpdateExternalExpenseBody> },
  TContext
> => {
  const mutationKey = ["updateExternalExpense"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof updateExternalExpense>>,
    { expenseId: number; data: BodyType<UpdateExternalExpenseBody> }
  > = ({ expenseId, data }) =>
    updateExternalExpense(expenseId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useUpdateExternalExpense = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalExpense>>,
    TError,
    { expenseId: number; data: BodyType<UpdateExternalExpenseBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof updateExternalExpense>>,
  TError,
  { expenseId: number; data: BodyType<UpdateExternalExpenseBody> },
  TContext
> => useMutation(getUpdateExternalExpenseMutationOptions(options));

// ── POST /external/trips/:tripId/remap-currency ──────────────────────────────

export const remapExternalCurrency = async (
  tripId: number,
  body: RemapExternalCurrencyBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/trips/${tripId}/remap-currency`,
    {
      ...options,
      method: "POST",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(body),
    }
  );

export const getRemapExternalCurrencyMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof remapExternalCurrency>>,
    TError,
    { tripId: number; data: BodyType<RemapExternalCurrencyBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof remapExternalCurrency>>,
  TError,
  { tripId: number; data: BodyType<RemapExternalCurrencyBody> },
  TContext
> => {
  const mutationKey = ["remapExternalCurrency"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof remapExternalCurrency>>,
    { tripId: number; data: BodyType<RemapExternalCurrencyBody> }
  > = ({ tripId, data }) => remapExternalCurrency(tripId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useRemapExternalCurrency = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof remapExternalCurrency>>,
    TError,
    { tripId: number; data: BodyType<RemapExternalCurrencyBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof remapExternalCurrency>>,
  TError,
  { tripId: number; data: BodyType<RemapExternalCurrencyBody> },
  TContext
> => useMutation(getRemapExternalCurrencyMutationOptions(options));

// ── DELETE /external/expenses/:expenseId ─────────────────────────────────────

export const deleteExternalExpense = async (
  expenseId: number,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/expenses/${expenseId}`,
    { ...options, method: "DELETE" }
  );

export const getDeleteExternalExpenseMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteExternalExpense>>,
    TError,
    { expenseId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof deleteExternalExpense>>,
  TError,
  { expenseId: number },
  TContext
> => {
  const mutationKey = ["deleteExternalExpense"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof deleteExternalExpense>>,
    { expenseId: number }
  > = ({ expenseId }) => deleteExternalExpense(expenseId, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export const useDeleteExternalExpense = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteExternalExpense>>,
    TError,
    { expenseId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof deleteExternalExpense>>,
  TError,
  { expenseId: number },
  TContext
> => useMutation(getDeleteExternalExpenseMutationOptions(options));

// ── POST /external/trips/:tripId/exchanges ───────────────────────────────────

export const createExternalExchange = async (
  tripId: number,
  createExternalExchangeBody: CreateExternalExchangeBody,
  options?: RequestInit
): Promise<CreateExternalExchangeResponse> =>
  customFetch<CreateExternalExchangeResponse>(
    `/api/external/trips/${tripId}/exchanges`,
    {
      ...options,
      method: "POST",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(createExternalExchangeBody),
    }
  );

export const useCreateExternalExchange = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof createExternalExchange>>,
    TError,
    { tripId: number; data: BodyType<CreateExternalExchangeBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof createExternalExchange>>,
  TError,
  { tripId: number; data: BodyType<CreateExternalExchangeBody> },
  TContext
> => {
  const { mutation: mutationOptions, request: requestOptions } = options ?? {};
  return useMutation({
    mutationFn: ({ tripId, data }) =>
      createExternalExchange(tripId, data, requestOptions),
    ...mutationOptions,
  });
};

// ── PATCH /external/exchanges/:exchangeId ────────────────────────────────────

export const updateExternalExchange = async (
  exchangeId: number,
  updateExternalExchangeBody: UpdateExternalExchangeBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/exchanges/${exchangeId}`,
    {
      ...options,
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(updateExternalExchangeBody),
    }
  );

export const useUpdateExternalExchange = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalExchange>>,
    TError,
    { exchangeId: number; data: BodyType<UpdateExternalExchangeBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof updateExternalExchange>>,
  TError,
  { exchangeId: number; data: BodyType<UpdateExternalExchangeBody> },
  TContext
> => {
  const { mutation: mutationOptions, request: requestOptions } = options ?? {};
  return useMutation({
    mutationFn: ({ exchangeId, data }) =>
      updateExternalExchange(exchangeId, data, requestOptions),
    ...mutationOptions,
  });
};

// ── DELETE /external/exchanges/:exchangeId ───────────────────────────────────

export const deleteExternalExchange = async (
  exchangeId: number,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/exchanges/${exchangeId}`,
    { ...options, method: "DELETE" }
  );

export const useDeleteExternalExchange = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof deleteExternalExchange>>,
    TError,
    { exchangeId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof deleteExternalExchange>>,
  TError,
  { exchangeId: number },
  TContext
> => {
  const { mutation: mutationOptions, request: requestOptions } = options ?? {};
  return useMutation({
    mutationFn: ({ exchangeId }) =>
      deleteExternalExchange(exchangeId, requestOptions),
    ...mutationOptions,
  });
};

// ── GET /external/trips/:tripId/shares ───────────────────────────────────────

export const getListExternalSharesUrl = (tripId: number) =>
  `/api/external/trips/${tripId}/shares`;

export const listExternalShares = async (
  tripId: number,
  options?: RequestInit
): Promise<ListExternalSharesResponse> =>
  customFetch<ListExternalSharesResponse>(getListExternalSharesUrl(tripId), {
    ...options,
    method: "GET",
  });

export const getListExternalSharesQueryKey = (tripId: number) =>
  [`/api/external/trips/${tripId}/shares`] as const;

export const getListExternalSharesQueryOptions = <
  TData = Awaited<ReturnType<typeof listExternalShares>>,
  TError = ErrorType<ErrorEnvelope>
>(
  tripId: number,
  options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof listExternalShares>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
  }
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {};
  const queryKey = queryOptions?.queryKey ?? getListExternalSharesQueryKey(tripId);
  const queryFn: QueryFunction<Awaited<ReturnType<typeof listExternalShares>>> = ({
    signal,
  }) => listExternalShares(tripId, { signal, ...requestOptions });
  return {
    queryKey,
    queryFn,
    enabled: !!tripId,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof listExternalShares>>, TError, TData> & {
    queryKey: QueryKey;
  };
};

export function useListExternalShares<
  TData = Awaited<ReturnType<typeof listExternalShares>>,
  TError = ErrorType<ErrorEnvelope>
>(
  tripId: number,
  options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof listExternalShares>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
  }
): UseQueryResult<TData, TError> & { queryKey: QueryKey } {
  const queryOptions = getListExternalSharesQueryOptions(tripId, options);
  const query = useQuery(queryOptions) as UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
  };
  return { ...query, queryKey: queryOptions.queryKey };
}

// ── POST /external/trips/:tripId/shares ──────────────────────────────────────

export const addExternalShare = async (
  tripId: number,
  addExternalShareBody: AddExternalShareBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(getListExternalSharesUrl(tripId), {
    ...options,
    method: "POST",
    headers: { "Content-Type": "application/json", ...options?.headers },
    body: JSON.stringify(addExternalShareBody),
  });

export const useAddExternalShare = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof addExternalShare>>,
    TError,
    { tripId: number; data: BodyType<AddExternalShareBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof addExternalShare>>,
  TError,
  { tripId: number; data: BodyType<AddExternalShareBody> },
  TContext
> => {
  const { mutation: mutationOptions, request: requestOptions } = options ?? {};
  return useMutation({
    mutationFn: ({ tripId, data }) => addExternalShare(tripId, data, requestOptions),
    ...mutationOptions,
  });
};

// ── PATCH /external/trips/:tripId/shares/:userId ─────────────────────────────

export const updateExternalShare = async (
  tripId: number,
  userId: number,
  updateExternalShareBody: UpdateExternalShareBody,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/trips/${tripId}/shares/${userId}`,
    {
      ...options,
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...options?.headers },
      body: JSON.stringify(updateExternalShareBody),
    }
  );

export const useUpdateExternalShare = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof updateExternalShare>>,
    TError,
    { tripId: number; userId: number; data: BodyType<UpdateExternalShareBody> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof updateExternalShare>>,
  TError,
  { tripId: number; userId: number; data: BodyType<UpdateExternalShareBody> },
  TContext
> => {
  const { mutation: mutationOptions, request: requestOptions } = options ?? {};
  return useMutation({
    mutationFn: ({ tripId, userId, data }) =>
      updateExternalShare(tripId, userId, data, requestOptions),
    ...mutationOptions,
  });
};

// ── DELETE /external/trips/:tripId/shares/:userId ────────────────────────────

export const removeExternalShare = async (
  tripId: number,
  userId: number,
  options?: RequestInit
): Promise<ExternalMutationResponse> =>
  customFetch<ExternalMutationResponse>(
    `/api/external/trips/${tripId}/shares/${userId}`,
    { ...options, method: "DELETE" }
  );

export const useRemoveExternalShare = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof removeExternalShare>>,
    TError,
    { tripId: number; userId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof removeExternalShare>>,
  TError,
  { tripId: number; userId: number },
  TContext
> => {
  const { mutation: mutationOptions, request: requestOptions } = options ?? {};
  return useMutation({
    mutationFn: ({ tripId, userId }) =>
      removeExternalShare(tripId, userId, requestOptions),
    ...mutationOptions,
  });
};
