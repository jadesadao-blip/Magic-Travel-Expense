import { useQuery, keepPreviousData } from "@tanstack/react-query";
import type { Trip, Pagination } from "@workspace/api-client-react";
import { customFetch, ApiError } from "@workspace/api-client-react";

export interface TripsParams {
  page?: number;
  limit?: number;
  status?: string;
  q?: string;
  department?: string;
  destination?: string;
  hasOverBudget?: boolean;
}

export interface TripsListResult {
  data: Trip[];
  pagination: Pagination;
  filters: Record<string, unknown>;
}

export function useTrips(params: TripsParams = {}) {
  const sp = new URLSearchParams();
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  if (params.limit && params.limit !== 20) sp.set("limit", String(params.limit));
  if (params.status) sp.set("status", params.status);
  if (params.q) sp.set("q", params.q);
  if (params.department) sp.set("department", params.department);
  if (params.destination) sp.set("destination", params.destination);
  if (params.hasOverBudget) sp.set("hasOverBudget", "1");
  const qs = sp.toString();
  const url = `/api/trips${qs ? `?${qs}` : ""}`;

  return useQuery<TripsListResult>({
    queryKey: ["/api/trips", params],
    queryFn: async ({ signal }) => {
      try {
        return await customFetch<TripsListResult>(url, { credentials: "include", signal });
      } catch (e) {
        if (e instanceof ApiError) {
          throw Object.assign(new Error("Failed to fetch trips", { cause: e }), {
            status: e.status,
          });
        }
        throw e;
      }
    },
    staleTime: 30_000,
    // Keep the previous page's data visible while a new filter/search/page
    // query is in flight.  Without this, every queryKey change (tab click,
    // search, pagination) unmounts the list into the skeleton state, which
    // both flashes the UI and makes the header RefreshIndicator spinner
    // unobservable (the heading it sits next to disappears).  With it, the
    // old list stays rendered and isFetching=true drives the spinner — the
    // "background refetch" behavior the refresh-indicator e2e suite asserts.
    placeholderData: keepPreviousData,
  });
}
