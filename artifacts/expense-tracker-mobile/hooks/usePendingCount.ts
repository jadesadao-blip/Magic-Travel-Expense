import {
  useGetCurrentUser,
  useListTrips,
  getListTripsQueryKey,
} from "@workspace/api-client-react";

export interface PendingCounts {
  submitted: number;
  approved: number;
  total: number;
  isManager: boolean;
  isFinance: boolean;
}

/**
 * Counts the trips awaiting the current user's action.
 *
 * Managers (PRESIDENT / ADMIN / SUPER_ADMIN) act on SUBMITTED trips; finance
 * (FINANCE / ADMIN / SUPER_ADMIN) acts on APPROVED trips. A user who is both
 * sees both queues summed. Queries are disabled when the role can't act, so no
 * needless requests are made.
 */
export function usePendingCount(): PendingCounts {
  const { data: user } = useGetCurrentUser();
  const role = user?.role;
  const isSuperAdmin = role === "SUPER_ADMIN";
  const isManager = role === "PRESIDENT" || role === "ADMIN" || isSuperAdmin;
  const isFinance = role === "FINANCE" || role === "ADMIN" || isSuperAdmin;

  const wantsSubmitted = isManager;
  const wantsApproved = isFinance;

  const { data: submitted } = useListTrips(
    { status: "SUBMITTED" as never },
    {
      query: {
        enabled: wantsSubmitted,
        queryKey: getListTripsQueryKey({ status: "SUBMITTED" as never }),
      },
    },
  );
  const { data: approved } = useListTrips(
    { status: "APPROVED" as never },
    {
      query: {
        enabled: wantsApproved,
        queryKey: getListTripsQueryKey({ status: "APPROVED" as never }),
      },
    },
  );

  const submittedCount = wantsSubmitted
    ? (submitted?.pagination?.total ?? submitted?.data?.length ?? 0)
    : 0;
  const approvedCount = wantsApproved
    ? (approved?.pagination?.total ?? approved?.data?.length ?? 0)
    : 0;

  return {
    submitted: submittedCount,
    approved: approvedCount,
    total: submittedCount + approvedCount,
    isManager,
    isFinance,
  };
}
