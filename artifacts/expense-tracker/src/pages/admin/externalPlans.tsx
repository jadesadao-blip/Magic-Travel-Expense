import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useGetCurrentUser, customFetch, ApiError } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ShieldAlert, Globe, Eye } from "lucide-react";
import { formatLocalDate } from "@/lib/date";
import { formatCurrency } from "@/lib/format";
import { localizeDestination } from "@/constants/destinations";
import { useI18n } from "@/i18n";

interface ExternalPlanRow {
  id: number;
  tripName: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  baseCurrency: string | null;
  ownerName: string | null;
  plannedTotal: number;
  actualTotalLak: number;
  expenseCount: number;
}

async function fetchExternalPlans(): Promise<ExternalPlanRow[]> {
  try {
    const body = await customFetch<{ data?: ExternalPlanRow[] }>("/api/admin/external-trips");
    return body.data ?? [];
  } catch (err) {
    if (err instanceof ApiError) {
      throw new Error((err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`, { cause: err });
    }
    throw err;
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return formatLocalDate(iso);
}

export default function AdminExternalPlans() {
  const [, setLocation] = useLocation();
  const { t, lang } = useI18n();

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();
  const isAdmin =
    currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const plansQuery = useQuery<ExternalPlanRow[]>({
    queryKey: ["/api/admin/external-trips"],
    queryFn: fetchExternalPlans,
    enabled: !!isAdmin,
  });

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">{t.common.loading}...</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <ShieldAlert className="h-10 w-10 text-destructive" />
        <p className="text-sm text-muted-foreground">
          {t.external.adminPlans.noPermission}
        </p>
      </div>
    );
  }

  const plans = plansQuery.data ?? [];
  const ap = t.external.adminPlans;

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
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
          <Globe className="h-5 w-5 text-primary" />
          <div>
            <h1 className="text-xl font-bold">{ap.title}</h1>
            <p className="text-xs text-muted-foreground">{ap.subtitle}</p>
          </div>
        </div>
      </div>

      {plansQuery.isLoading ? (
        <p className="text-sm text-muted-foreground py-12 text-center">
          {t.common.loading}...
        </p>
      ) : plansQuery.isError ? (
        <p className="text-sm text-destructive py-12 text-center">
          {ap.loadError}
        </p>
      ) : plans.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center text-sm text-muted-foreground">
            {ap.empty}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-4 py-3 font-medium">{ap.colName}</th>
                  <th className="px-4 py-3 font-medium">{ap.colOwner}</th>
                  <th className="px-4 py-3 font-medium">{ap.colDestination}</th>
                  <th className="px-4 py-3 font-medium">{ap.colDates}</th>
                  <th className="px-4 py-3 font-medium text-right">
                    {ap.colPlanned}
                  </th>
                  <th className="px-4 py-3 font-medium text-right">
                    {ap.colActual}
                  </th>
                  <th className="px-4 py-3 font-medium text-right">
                    {ap.colExpenses}
                  </th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr
                    key={p.id}
                    className="border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-medium">{p.tripName}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {p.ownerName || ap.unknownOwner}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {p.destination
                        ? localizeDestination(p.destination, lang)
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                      {formatDate(p.startDate)} – {formatDate(p.endDate)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {formatCurrency(p.plannedTotal, p.baseCurrency || "LAK")}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {formatCurrency(p.actualTotalLak, "LAK")}
                    </td>
                    <td className="px-4 py-3 text-right text-muted-foreground">
                      {p.expenseCount}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setLocation(`/external/trips/${p.id}`)
                        }
                      >
                        <Eye className="h-4 w-4 mr-1.5" />
                        {ap.view}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
