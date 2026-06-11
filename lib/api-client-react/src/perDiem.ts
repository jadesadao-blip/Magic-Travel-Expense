import {
  useMutation,
  useQuery,
} from "@tanstack/react-query";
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
  ErrorEnvelope,
  GeneratePerDiemResponse,
  PerDiemRecord,
  PerDiemRecordPatch,
  PerDiemSummary,
} from "./generated/api.schemas";
import { customFetch } from "./custom-fetch";
import type { BodyType, ErrorType } from "./custom-fetch";

type SecondParameter<T extends (...args: never) => unknown> = Parameters<T>[1];

// ── GET /trips/:tripId/per-diem ──────────────────────────────────────────────

export const getGetTripPerDiemUrl = (tripId: number) =>
  `/api/trips/${tripId}/per-diem`;

export const getTripPerDiem = async (
  tripId: number,
  options?: RequestInit
): Promise<PerDiemSummary> =>
  customFetch<PerDiemSummary>(getGetTripPerDiemUrl(tripId), {
    ...options,
    method: "GET",
  });

export const getGetTripPerDiemQueryKey = (tripId: number) =>
  [`/api/trips/${tripId}/per-diem`] as const;

export const getGetTripPerDiemQueryOptions = <
  TData = Awaited<ReturnType<typeof getTripPerDiem>>,
  TError = ErrorType<ErrorEnvelope>
>(
  tripId: number,
  options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getTripPerDiem>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
  }
) => {
  const { query: queryOptions, request: requestOptions } = options ?? {};
  const queryKey = queryOptions?.queryKey ?? getGetTripPerDiemQueryKey(tripId);
  const queryFn: QueryFunction<Awaited<ReturnType<typeof getTripPerDiem>>> = ({
    signal,
  }) => getTripPerDiem(tripId, { signal, ...requestOptions });
  return {
    queryKey,
    queryFn,
    enabled: !!tripId,
    ...queryOptions,
  } as UseQueryOptions<Awaited<ReturnType<typeof getTripPerDiem>>, TError, TData> & {
    queryKey: QueryKey;
  };
};

export type GetTripPerDiemQueryResult = NonNullable<
  Awaited<ReturnType<typeof getTripPerDiem>>
>;
export type GetTripPerDiemQueryError = ErrorType<ErrorEnvelope>;

export function useGetTripPerDiem<
  TData = Awaited<ReturnType<typeof getTripPerDiem>>,
  TError = ErrorType<ErrorEnvelope>
>(
  tripId: number,
  options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getTripPerDiem>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
  }
): UseQueryResult<TData, TError> & { queryKey: QueryKey } {
  const queryOptions = getGetTripPerDiemQueryOptions(tripId, options);
  const query = useQuery(queryOptions) as UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
  };
  return { ...query, queryKey: queryOptions.queryKey };
}

// ── POST /trips/:tripId/per-diem/generate ────────────────────────────────────

export const getGeneratePerDiemUrl = (tripId: number) =>
  `/api/trips/${tripId}/per-diem/generate`;

export const generatePerDiem = async (
  tripId: number,
  options?: RequestInit
): Promise<GeneratePerDiemResponse> =>
  customFetch<GeneratePerDiemResponse>(getGeneratePerDiemUrl(tripId), {
    ...options,
    method: "POST",
  });

export const getGeneratePerDiemMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof generatePerDiem>>,
    TError,
    { tripId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof generatePerDiem>>,
  TError,
  { tripId: number },
  TContext
> => {
  const mutationKey = ["generatePerDiem"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof generatePerDiem>>,
    { tripId: number }
  > = ({ tripId }) => generatePerDiem(tripId, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export type GeneratePerDiemMutationResult = NonNullable<
  Awaited<ReturnType<typeof generatePerDiem>>
>;
export type GeneratePerDiemMutationError = ErrorType<ErrorEnvelope>;

export const useGeneratePerDiem = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof generatePerDiem>>,
    TError,
    { tripId: number },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof generatePerDiem>>,
  TError,
  { tripId: number },
  TContext
> => useMutation(getGeneratePerDiemMutationOptions(options));

// ── PATCH /per-diem/:recordId ────────────────────────────────────────────────

export const getPatchPerDiemRecordUrl = (recordId: number) =>
  `/api/per-diem/${recordId}`;

export const patchPerDiemRecord = async (
  recordId: number,
  perDiemRecordPatch: PerDiemRecordPatch,
  options?: RequestInit
): Promise<PerDiemRecord> =>
  customFetch<PerDiemRecord>(getPatchPerDiemRecordUrl(recordId), {
    ...options,
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...options?.headers },
    body: JSON.stringify(perDiemRecordPatch),
  });

export const getPatchPerDiemRecordMutationOptions = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof patchPerDiemRecord>>,
    TError,
    { recordId: number; data: BodyType<PerDiemRecordPatch> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationOptions<
  Awaited<ReturnType<typeof patchPerDiemRecord>>,
  TError,
  { recordId: number; data: BodyType<PerDiemRecordPatch> },
  TContext
> => {
  const mutationKey = ["patchPerDiemRecord"];
  const { mutation: mutationOptions, request: requestOptions } = options
    ? options.mutation && "mutationKey" in options.mutation && options.mutation.mutationKey
      ? options
      : { ...options, mutation: { ...options.mutation, mutationKey } }
    : { mutation: { mutationKey }, request: undefined };

  const mutationFn: MutationFunction<
    Awaited<ReturnType<typeof patchPerDiemRecord>>,
    { recordId: number; data: BodyType<PerDiemRecordPatch> }
  > = ({ recordId, data }) => patchPerDiemRecord(recordId, data, requestOptions);

  return { mutationFn, ...mutationOptions };
};

export type PatchPerDiemRecordMutationResult = NonNullable<
  Awaited<ReturnType<typeof patchPerDiemRecord>>
>;
export type PatchPerDiemRecordMutationBody = BodyType<PerDiemRecordPatch>;
export type PatchPerDiemRecordMutationError = ErrorType<ErrorEnvelope>;

export const usePatchPerDiemRecord = <
  TError = ErrorType<ErrorEnvelope>,
  TContext = unknown
>(options?: {
  mutation?: UseMutationOptions<
    Awaited<ReturnType<typeof patchPerDiemRecord>>,
    TError,
    { recordId: number; data: BodyType<PerDiemRecordPatch> },
    TContext
  >;
  request?: SecondParameter<typeof customFetch>;
}): UseMutationResult<
  Awaited<ReturnType<typeof patchPerDiemRecord>>,
  TError,
  { recordId: number; data: BodyType<PerDiemRecordPatch> },
  TContext
> => useMutation(getPatchPerDiemRecordMutationOptions(options));
