import { useQuery } from "@tanstack/react-query";
import type { Trip, Pagination } from "@workspace/api-client-react";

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
      const res = await fetch(url, { credentials: "include", signal });
      if (!res.ok) {
        const err = Object.assign(new Error("Failed to fetch trips"), { status: res.status });
        throw err;
      }
      return res.json() as Promise<TripsListResult>;
    },
    staleTime: 30_000,
  });
}
