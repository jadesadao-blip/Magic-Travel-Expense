import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser, customFetch, ApiError } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ShieldAlert, Trash2, RotateCcw, Filter, X } from "lucide-react";
import { parseLocalDate } from "@/lib/date";
import { useI18n } from "@/i18n";
import { localizeDestination } from "@/constants/destinations";

interface DeletedTrip {
  id: number;
  tripName: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  ownerId: number;
  ownerName: string | null;
  deletedAt: string;
  deletedById: number | null;
  createdAt: string;
}

interface DeletedExpense {
  id: number;
  tripId: number;
  categoryId: number | null;
  categoryName: string | null;
  expenseDate: string | null;
  amountLak: number;
  amountPaid: number | null;
  currency: string | null;
  description: string | null;
  deletedAt: string;
  deletedById: number | null;
}

function apiErrorMessage(err: unknown): string | null {
  if (err instanceof ApiError) {
    return (err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`;
  }
  return null;
}

async function fetchDeletedTrips(from?: string, to?: string): Promise<DeletedTrip[]> {
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const qs = params.toString();
  try {
    const body = await customFetch<{ data?: DeletedTrip[] }>(`/api/admin/trips/deleted${qs ? `?${qs}` : ""}`);
    return body.data ?? [];
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function fetchDeletedExpenses(tripId?: string): Promise<DeletedExpense[]> {
  const params = new URLSearchParams();
  if (tripId) params.set("tripId", tripId);
  const qs = params.toString();
  try {
    const body = await customFetch<{ data?: DeletedExpense[] }>(`/api/admin/expenses/deleted${qs ? `?${qs}` : ""}`);
    return body.data ?? [];
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function restoreTrip(tripId: number): Promise<void> {
  try {
    await customFetch(`/api/admin/trips/${tripId}/restore`, { method: "POST" });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function restoreExpense(expenseId: number): Promise<void> {
  try {
    await customFetch(`/api/admin/expenses/${expenseId}/restore`, { method: "POST" });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return parseLocalDate(iso).toLocaleDateString("lo-LA", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("lo-LA", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Tab = "trips" | "expenses";

export default function AdminDeletedRecords() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t, lang } = useI18n();
  const queryClient = useQueryClient();

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const [activeTab, setActiveTab] = useState<Tab>("trips");

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [tripIdFilter, setTripIdFilter] = useState("");

  const tripsQuery = useQuery<DeletedTrip[]>({
    queryKey: ["/api/admin/trips/deleted", fromDate, toDate],
    queryFn: () => fetchDeletedTrips(fromDate || undefined, toDate || undefined),
    enabled: !!(currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN"),
  });

  const expensesQuery = useQuery<DeletedExpense[]>({
    queryKey: ["/api/admin/expenses/deleted", tripIdFilter],
    queryFn: () => fetchDeletedExpenses(tripIdFilter || undefined),
    enabled: !!(currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN"),
  });

  const restoreTripMut = useMutation({
    mutationFn: restoreTrip,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/trips/deleted"] });
      toast({ title: t.adminDeleted.restoreTripSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminDeleted.restoreFailed, description: err.message });
    },
  });

  const restoreExpenseMut = useMutation({
    mutationFn: restoreExpense,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/expenses/deleted"] });
      toast({ title: t.adminDeleted.restoreExpenseSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminDeleted.restoreFailed, description: err.message });
    },
  });

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">{t.common.loading}...</p>
      </div>
    );
  }

  const isAdmin = currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <ShieldAlert className="h-10 w-10 text-destructive" />
        <p className="text-sm text-muted-foreground">{t.adminDeleted.noPermission}</p>
      </div>
    );
  }

  const deletedTrips = tripsQuery.data ?? [];
  const deletedExpenses = expensesQuery.data ?? [];

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setLocation("/dashboard")}
          className="shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-2">
          <Trash2 className="h-5 w-5 text-primary" />
          <h1 className="text-xl font-bold">{t.adminDeleted.title}</h1>
        </div>
      </div>

      <div className="flex gap-2 border-b border-border">
        <button
          onClick={() => setActiveTab("trips")}
          className={`pb-2 px-1 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "trips"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.adminDeleted.tabTrips}
          {deletedTrips.length > 0 && (
            <span className="ml-1.5 text-xs bg-destructive/20 text-destructive rounded-full px-1.5 py-0.5">
              {deletedTrips.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("expenses")}
          className={`pb-2 px-1 text-sm font-medium border-b-2 transition-colors ${
            activeTab === "expenses"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.adminDeleted.tabExpenses}
          {deletedExpenses.length > 0 && (
            <span className="ml-1.5 text-xs bg-destructive/20 text-destructive rounded-full px-1.5 py-0.5">
              {deletedExpenses.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === "trips" && (
        <div className="space-y-4">
          <Card className="bg-card border-border">
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">{t.adminDeleted.filterByDate}</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1 space-y-1">
                  <label className="text-xs text-muted-foreground">{t.adminDeleted.from}</label>
                  <Input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="flex-1 space-y-1">
                  <label className="text-xs text-muted-foreground">{t.adminDeleted.to}</label>
                  <Input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
                {(fromDate || toDate) && (
                  <div className="flex items-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setFromDate(""); setToDate(""); }}
                      className="h-8 gap-1.5 text-muted-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                      {t.adminDeleted.clear}
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {tripsQuery.isLoading ? (
            <p className="text-sm text-muted-foreground text-center py-8">{t.common.loading}...</p>
          ) : tripsQuery.isError ? (
            <div data-testid="deleted-trips-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
              <button
                data-testid="deleted-trips-retry-button"
                onClick={() => tripsQuery.refetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                {t.common.retry}
              </button>
            </div>
          ) : deletedTrips.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
              <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
                <Trash2 className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">{t.adminDeleted.noDeletedTrips}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {deletedTrips.map((trip) => (
                <Card key={trip.id} className="bg-card border-border">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm truncate">{trip.tripName}</p>
                        {trip.destination && (
                          <p className="text-xs text-muted-foreground mt-0.5">{localizeDestination(trip.destination, lang)}</p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          {(trip.startDate || trip.endDate) && (
                            <span>
                              {formatDate(trip.startDate)} – {formatDate(trip.endDate)}
                            </span>
                          )}
                          {trip.ownerName && (
                            <span>{t.adminDeleted.owner(trip.ownerName)}</span>
                          )}
                          <span className="text-destructive/80">
                            {t.adminDeleted.deletedAt(formatDateTime(trip.deletedAt))}
                          </span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0 gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                        disabled={restoreTripMut.isPending}
                        onClick={() => restoreTripMut.mutate(trip.id)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.adminDeleted.restore}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "expenses" && (
        <div className="space-y-4">
          <Card className="bg-card border-border">
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">{t.adminDeleted.filterByTripId}</span>
              </div>
              <div className="flex gap-3">
                <Input
                  type="number"
                  placeholder="Trip ID..."
                  value={tripIdFilter}
                  onChange={(e) => setTripIdFilter(e.target.value)}
                  className="h-8 text-sm max-w-48"
                />
                {tripIdFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setTripIdFilter("")}
                    className="h-8 gap-1.5 text-muted-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                    {t.adminDeleted.clear}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {expensesQuery.isLoading ? (
            <p className="text-sm text-muted-foreground text-center py-8">{t.common.loading}...</p>
          ) : expensesQuery.isError ? (
            <div data-testid="deleted-expenses-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
              <button
                data-testid="deleted-expenses-retry-button"
                onClick={() => expensesQuery.refetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                {t.common.retry}
              </button>
            </div>
          ) : deletedExpenses.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
              <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
                <Trash2 className="h-6 w-6 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">{t.adminDeleted.noDeletedExpenses}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {deletedExpenses.map((expense) => (
                <Card key={expense.id} className="bg-card border-border">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-2">
                          <p className="font-semibold text-sm">
                            {expense.categoryName ?? t.adminDeleted.categoryFallback(expense.categoryId ?? "?")}
                          </p>
                          <span className="text-xs text-muted-foreground">
                            Trip #{expense.tripId}
                          </span>
                        </div>
                        {expense.description && (
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {expense.description}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          {expense.expenseDate && (
                            <span>{formatDate(expense.expenseDate)}</span>
                          )}
                          <span className="font-mono text-foreground">
                            ₭{expense.amountLak.toLocaleString()}
                            {expense.currency && expense.currency !== "LAK" && expense.amountPaid != null && (
                              <span className="text-muted-foreground ml-1">
                                ({expense.amountPaid.toLocaleString()} {expense.currency})
                              </span>
                            )}
                          </span>
                          <span className="text-destructive/80">
                            {t.adminDeleted.deletedAt(formatDateTime(expense.deletedAt))}
                          </span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0 gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                        disabled={restoreExpenseMut.isPending}
                        onClick={() => restoreExpenseMut.mutate(expense.id)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.adminDeleted.restore}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
