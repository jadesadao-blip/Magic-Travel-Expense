import React, { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { ArrowLeft, ShieldAlert, DollarSign, MapPin, Globe } from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface DomesticRow {
  id: number;
  levelNumber: number;
  levelName: string;
  perDiemRate: number;
  accommodationRate: number;
}

interface OverseasRow {
  id: number;
  country: string;
  level: number;
  mealRate: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(n: number): string {
  return n.toLocaleString();
}

function parsePosNumber(s: string): number | null {
  const v = parseFloat(s.replace(/,/g, ""));
  return isNaN(v) || v < 0 ? null : v;
}

// ── Domestic Tab ──────────────────────────────────────────────────────────────

function DomesticTab({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();

  const { data: rows = [], isLoading, isError, refetch } = useQuery<DomesticRow[]>({
    queryKey: ["/api/domestic-allowances"],
    queryFn: async () => {
      const res = await fetch("/api/domestic-allowances");
      if (!res.ok) throw new Error("Load failed");
      return res.json();
    },
  });

  const [edits, setEdits] = useState<Record<number, { meal: string; hotel: string }>>({});
  const [saving, setSaving] = useState<number | null>(null);

  useEffect(() => {
    const init: Record<number, { meal: string; hotel: string }> = {};
    rows.forEach(r => {
      if (!edits[r.id]) {
        init[r.id] = { meal: fmt(r.perDiemRate), hotel: fmt(r.accommodationRate) };
      }
    });
    if (Object.keys(init).length > 0) setEdits(prev => ({ ...init, ...prev }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  async function handleSave(row: DomesticRow) {
    const e = edits[row.id];
    const meal = parsePosNumber(e.meal);
    const hotel = parsePosNumber(e.hotel);
    if (meal === null || hotel === null) {
      toast({ variant: "destructive", title: t.adminAllowances.invalidValue });
      return;
    }
    setSaving(row.id);
    try {
      const res = await fetch(`/api/domestic-allowances/${row.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ perDiemRate: meal, accommodationRate: hotel }),
      });
      if (!res.ok) throw new Error("Save failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/domestic-allowances"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/users/levels"] });
      toast({ title: t.common.savedTitle });
    } catch {
      toast({ variant: "destructive", title: t.adminAllowances.saveFailed });
    } finally {
      setSaving(null);
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground text-center py-8">{t.common.loading}…</p>;

  if (isError) {
    return (
      <div data-testid="allowances-domestic-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
        <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
        <button
          data-testid="allowances-domestic-retry-button"
          onClick={() => refetch()}
          className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
        >
          {t.common.retry}
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-border bg-muted/40">
            <th className="text-left px-3 py-2 font-medium text-muted-foreground w-16">{t.adminAllowances.colLevel}</th>
            <th className="text-left px-3 py-2 font-medium text-muted-foreground">{t.adminAllowances.colPosition}</th>
            <th className="text-right px-3 py-2 font-medium text-muted-foreground">{t.adminAllowances.colMeal}</th>
            <th className="text-right px-3 py-2 font-medium text-muted-foreground">{t.adminAllowances.colAccommodation}</th>
            {canEdit && <th className="px-3 py-2 w-20" />}
          </tr>
        </thead>
        <tbody>
          {[...rows].sort((a, b) => b.levelNumber - a.levelNumber).map(row => {
            const e = edits[row.id] ?? { meal: fmt(row.perDiemRate), hotel: fmt(row.accommodationRate) };
            const isSav = saving === row.id;
            return (
              <tr key={row.id} className="border-b border-border hover:bg-muted/20">
                <td className="px-3 py-2.5 font-semibold text-center text-primary">
                  Lvl {row.levelNumber}
                </td>
                <td className="px-3 py-2.5 text-foreground">{row.levelName}</td>
                <td className="px-3 py-2.5 text-right">
                  {canEdit ? (
                    <input
                      className="w-28 text-right bg-muted/50 border border-border rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                      value={e.meal}
                      onChange={ev => setEdits(p => ({ ...p, [row.id]: { ...e, meal: ev.target.value } }))}
                    />
                  ) : (
                    <span>{fmt(row.perDiemRate)}</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">
                  {canEdit ? (
                    <input
                      className="w-28 text-right bg-muted/50 border border-border rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                      value={e.hotel}
                      onChange={ev => setEdits(p => ({ ...p, [row.id]: { ...e, hotel: ev.target.value } }))}
                    />
                  ) : (
                    <span>{fmt(row.accommodationRate)}</span>
                  )}
                </td>
                {canEdit && (
                  <td className="px-3 py-2.5 text-center">
                    <button
                      onClick={() => handleSave(row)}
                      disabled={isSav}
                      className="text-xs px-3 py-1 rounded bg-primary text-primary-foreground font-medium hover:bg-primary/90 disabled:opacity-50"
                    >
                      {isSav ? "…" : t.common.save}
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Overseas Tab ──────────────────────────────────────────────────────────────

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function OverseasTab({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();

  const { data: rows = [], isLoading, isError, refetch } = useQuery<OverseasRow[]>({
    queryKey: ["overseas-allowances"],
    queryFn: async () => {
      const res = await fetch("/api/overseas-allowances");
      if (!res.ok) throw new Error("Load failed");
      return res.json();
    },
  });

  // Build map: country → level → row
  const dataMap = React.useMemo(() => {
    const m = new Map<string, Map<number, OverseasRow>>();
    for (const r of rows) {
      if (!m.has(r.country)) m.set(r.country, new Map());
      m.get(r.country)!.set(r.level, r);
    }
    return m;
  }, [rows]);

  const countries = React.useMemo(() => [...dataMap.keys()], [dataMap]);

  const [editingCountry, setEditingCountry] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  function startEdit(country: string) {
    const lvlMap = dataMap.get(country) ?? new Map<number, OverseasRow>();
    const vals: Record<number, string> = {};
    for (const lvl of LEVELS) {
      vals[lvl] = String(lvlMap.get(lvl)?.mealRate ?? 0);
    }
    setEditValues(vals);
    setEditingCountry(country);
  }

  async function saveEdit() {
    if (!editingCountry) return;
    setSaving(true);
    try {
      const lvlMap = dataMap.get(editingCountry) ?? new Map<number, OverseasRow>();
      for (const lvl of LEVELS) {
        const row = lvlMap.get(lvl);
        if (!row) continue;
        const val = parsePosNumber(editValues[lvl] ?? "0");
        if (val === null) {
          toast({ variant: "destructive", title: t.adminAllowances.levelInvalid(lvl) });
          setSaving(false);
          return;
        }
        const res = await fetch(`/api/overseas-allowances/${row.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mealRate: val }),
        });
        if (!res.ok) throw new Error(`Save failed for level ${lvl}`);
      }
      await queryClient.invalidateQueries({ queryKey: ["overseas-allowances"] });
      toast({ title: t.adminAllowances.ratesSaved });
      setEditingCountry(null);
    } catch {
      toast({ variant: "destructive", title: t.adminAllowances.saveFailed });
    } finally {
      setSaving(false);
    }
  }

  if (isLoading) return <p className="text-sm text-muted-foreground text-center py-8">{t.common.loading}…</p>;

  if (isError) {
    return (
      <div data-testid="allowances-overseas-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
        <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
        <button
          data-testid="allowances-overseas-retry-button"
          onClick={() => refetch()}
          className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
        >
          {t.common.retry}
        </button>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <p className="text-xs text-muted-foreground mb-3">{t.adminAllowances.overseasNote}</p>
      <table className="w-full text-sm border-collapse min-w-[700px]">
        <thead>
          <tr className="border-b border-border bg-muted/40">
            <th className="text-left px-3 py-2 font-medium text-muted-foreground min-w-[200px]">{t.adminAllowances.colCountry}</th>
            {LEVELS.map(l => (
              <th key={l} className="text-center px-2 py-2 font-medium text-muted-foreground w-16">Lvl {l}</th>
            ))}
            {canEdit && <th className="px-3 py-2 w-24" />}
          </tr>
        </thead>
        <tbody>
          {countries.map(country => {
            const lvlMap = dataMap.get(country) ?? new Map<number, OverseasRow>();
            const isEditing = editingCountry === country;
            return (
              <tr key={country} className="border-b border-border hover:bg-muted/20">
                <td className="px-3 py-2.5 font-medium text-foreground">{country}</td>
                {LEVELS.map(lvl => (
                  <td key={lvl} className="px-2 py-2.5 text-center">
                    {isEditing ? (
                      <input
                        type="number"
                        min="0"
                        step="1"
                        className="w-14 text-center bg-muted/50 border border-ring rounded px-1 py-0.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                        value={editValues[lvl] ?? ""}
                        onChange={ev => setEditValues(p => ({ ...p, [lvl]: ev.target.value }))}
                      />
                    ) : (
                      <span className="text-muted-foreground font-mono text-xs">
                        {lvlMap.get(lvl)?.mealRate ?? "—"}
                      </span>
                    )}
                  </td>
                ))}
                {canEdit && (
                  <td className="px-3 py-2.5 text-center">
                    {isEditing ? (
                      <div className="flex gap-1 justify-center">
                        <button
                          onClick={saveEdit}
                          disabled={saving}
                          className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground font-medium hover:bg-primary/90 disabled:opacity-50"
                        >
                          {saving ? "…" : t.common.save}
                        </button>
                        <button
                          onClick={() => setEditingCountry(null)}
                          disabled={saving}
                          className="text-xs px-2 py-1 rounded border border-border hover:bg-muted text-muted-foreground"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => startEdit(country)}
                        className="text-xs px-3 py-1 rounded border border-border hover:bg-muted text-muted-foreground font-medium"
                      >
                        {t.common.edit}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function AdminAllowances() {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const { data: currentUser } = useGetCurrentUser();
  const canView = currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const [tab, setTab] = useState<"domestic" | "overseas">("domestic");

  if (currentUser && !canView) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 p-4">
        <ShieldAlert className="w-12 h-12 text-destructive/60" />
        <p className="text-sm text-muted-foreground">{t.adminAllowances.adminOnly}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <div className="sticky top-0 z-10 bg-background border-b border-border px-4 py-3 flex items-center gap-3">
        <button
          onClick={() => setLocation("/settings")}
          className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-muted transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <DollarSign className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-bold">{t.adminAllowances.pageTitle}</h1>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 pt-4 space-y-4">
        <Card>
          <CardContent className="p-0">
            {/* Tab header */}
            <div className="flex border-b border-border">
              <button
                onClick={() => setTab("domestic")}
                className={`flex items-center gap-1.5 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                  tab === "domestic"
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <MapPin className="w-4 h-4" />
                {t.adminAllowances.tabDomestic}
              </button>
              <button
                onClick={() => setTab("overseas")}
                className={`flex items-center gap-1.5 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                  tab === "overseas"
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Globe className="w-4 h-4" />
                {t.adminAllowances.tabOverseas}
              </button>
            </div>

            <div className="p-4">
              {tab === "domestic" && <DomesticTab canEdit={canView} />}
              {tab === "overseas" && <OverseasTab canEdit={canView} />}
            </div>
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground text-center">
          {t.adminAllowances.footerNote}
        </p>
      </div>
    </div>
  );
}
