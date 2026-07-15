import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser, customFetch, ApiError } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ShieldAlert, Layers, Plus, Trash2, Globe, Edit } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

// ── Types ────────────────────────────────────────────────────────────────────

interface EmployeeLevel {
  id: number;
  levelName: string;
  levelNumber: number;
  perDiemRate: number;
  accommodationRate: number;
  roomType: string;
}

interface OverseasCountryRates {
  country: string;
  countryCode: string;
  rates: { level: number; mealRateUsd: number }[];
}

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8];

// ── Fetch helpers ─────────────────────────────────────────────────────────────

function apiErrorMessage(err: unknown): string | null {
  if (err instanceof ApiError) {
    return (err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`;
  }
  return null;
}

async function fetchLevels(): Promise<EmployeeLevel[]> {
  try {
    return await customFetch<EmployeeLevel[]>("/api/employee-levels");
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function fetchOverseasRates(): Promise<OverseasCountryRates[]> {
  try {
    return await customFetch<OverseasCountryRates[]>("/api/admin/per-diem-rates?type=overseas");
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

interface LevelInput {
  levelName: string;
  levelNumber: number;
  roomType: string;
}

async function postLevel(input: LevelInput): Promise<EmployeeLevel> {
  try {
    return await customFetch<EmployeeLevel>("/api/employee-levels", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function putLevel(id: number, input: LevelInput): Promise<EmployeeLevel> {
  try {
    return await customFetch<EmployeeLevel>(`/api/employee-levels/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function deleteLevel(id: number): Promise<void> {
  try {
    await customFetch(`/api/employee-levels/${id}`, { method: "DELETE" });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

// ── Draft types ───────────────────────────────────────────────────────────────

type DraftRates = Record<number, { levelName: string; levelNumber: string; roomType: string }>;

interface NewLevelDraft {
  levelName: string;
  levelNumber: string;
  roomType: string;
}

const EMPTY_NEW: NewLevelDraft = { levelName: "", levelNumber: "", roomType: "SHARED_BY_GENDER" };

type TabId = "domestic" | "overseas";

// ── Component ─────────────────────────────────────────────────────────────────

export default function AdminLevels() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const roomTypeOptions: { value: string; label: string }[] = [
    { value: "SHARED_BY_GENDER", label: t.adminLevels.roomType.shared },
    { value: "PRIVATE", label: t.adminLevels.roomType.private },
  ];

  const [activeTab, setActiveTab] = useState<TabId>("domestic");

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();
  const isAdmin = currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const { data: levels, isLoading, isError, refetch } = useQuery<EmployeeLevel[]>({
    queryKey: ["/api/employee-levels"],
    queryFn: fetchLevels,
    enabled: isAdmin,
  });

  const { data: overseasRates, isLoading: overseasLoading, isError: overseasError, refetch: overseasRefetch } = useQuery<OverseasCountryRates[]>({
    queryKey: ["/api/admin/per-diem-rates", "overseas"],
    queryFn: fetchOverseasRates,
    enabled: isAdmin && activeTab === "overseas",
  });

  const [drafts, setDrafts] = useState<DraftRates>({});
  const [showAddForm, setShowAddForm] = useState(false);
  const [newDraft, setNewDraft] = useState<NewLevelDraft>(EMPTY_NEW);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const createMutation = useMutation({
    mutationFn: (input: LevelInput) => postLevel(input),
    onSuccess: (created) => {
      queryClient.setQueryData<EmployeeLevel[]>(["/api/employee-levels"], (prev) =>
        prev ? [...prev, created] : [created],
      );
      setShowAddForm(false);
      setNewDraft(EMPTY_NEW);
      toast({ title: t.adminLevels.toast.createSuccess(created.levelName) });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminLevels.toast.createFail, description: err.message });
    },
  });

  const saveMutation = useMutation({
    mutationFn: ({ id, ...input }: LevelInput & { id: number }) => putLevel(id, input),
    onSuccess: (updated) => {
      queryClient.setQueryData<EmployeeLevel[]>(["/api/employee-levels"], (prev) =>
        prev?.map((l) => (l.id === updated.id ? updated : l)) ?? prev,
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      toast({ title: t.adminLevels.toast.saveSuccess(updated.levelName) });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminLevels.toast.saveFail, description: err.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteLevel(id),
    onSuccess: (_, id) => {
      queryClient.setQueryData<EmployeeLevel[]>(["/api/employee-levels"], (prev) =>
        prev?.filter((l) => l.id !== id) ?? prev,
      );
      setDeletingId(null);
      toast({ title: t.adminLevels.toast.deleteSuccess });
    },
    onError: (err: Error) => {
      setDeletingId(null);
      toast({ variant: "destructive", title: t.adminLevels.toast.deleteFail, description: err.message });
    },
  });

  const handleChange = (id: number, field: "levelName" | "levelNumber" | "roomType", value: string) => {
    setDrafts((prev) => {
      const base = prev[id] ?? {
        levelName: levels?.find((l) => l.id === id)?.levelName ?? "",
        levelNumber: String(levels?.find((l) => l.id === id)?.levelNumber ?? ""),
        roomType: levels?.find((l) => l.id === id)?.roomType ?? "",
      };
      return { ...prev, [id]: { ...base, [field]: value } };
    });
  };

  const getLevelName = (level: EmployeeLevel) =>
    drafts[level.id]?.levelName ?? level.levelName;
  const getLevelNumber = (level: EmployeeLevel) =>
    drafts[level.id]?.levelNumber ?? String(level.levelNumber);
  const getRoomType = (level: EmployeeLevel) =>
    drafts[level.id]?.roomType ?? level.roomType;

  const isDirty = (level: EmployeeLevel) => {
    const d = drafts[level.id];
    if (!d) return false;
    return (
      d.levelName !== level.levelName ||
      d.levelNumber !== String(level.levelNumber) ||
      d.roomType !== level.roomType
    );
  };

  const handleSave = (level: EmployeeLevel) => {
    const d = drafts[level.id];
    const levelName = (d?.levelName ?? level.levelName).trim();
    const levelNumber = parseInt(d?.levelNumber ?? String(level.levelNumber), 10);
    const roomType = d?.roomType ?? level.roomType;
    if (!levelName) {
      toast({ variant: "destructive", title: t.adminLevels.toast.missingName });
      return;
    }
    if (isNaN(levelNumber) || levelNumber < 0) {
      toast({ variant: "destructive", title: t.adminLevels.toast.invalidNumber });
      return;
    }
    saveMutation.mutate({ id: level.id, levelName, levelNumber, roomType });
  };

  const handleCancel = (id: number) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleCreate = () => {
    if (!newDraft.levelName.trim()) {
      toast({ variant: "destructive", title: t.adminLevels.toast.missingName });
      return;
    }
    const levelNumber = parseInt(newDraft.levelNumber, 10);
    if (isNaN(levelNumber) || levelNumber < 0) {
      toast({ variant: "destructive", title: t.adminLevels.toast.invalidNumber });
      return;
    }
    createMutation.mutate({
      levelName: newDraft.levelName.trim(),
      levelNumber,
      roomType: newDraft.roomType,
    });
  };

  // ── Guards ──────────────────────────────────────────────────────────────────

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">{t.common.loading}...</p>
      </div>
    );
  }

  if (!currentUser || !isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">{t.adminLevels.noAccessTitle}</p>
        <p className="text-sm text-muted-foreground">{t.adminLevels.adminOnly}</p>
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>{t.common.back}</Button>
      </div>
    );
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400">

      {/* Page header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLocation("/dashboard")}
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold">{t.adminLevels.pageTitle}</h1>
            <p className="text-xs text-muted-foreground">
              {activeTab === "domestic"
                ? t.adminLevels.subtitleDomestic
                : t.adminLevels.subtitleOverseas}
            </p>
          </div>
        </div>
        {activeTab === "domestic" && (
          <Button
            size="sm"
            className="shrink-0 gap-1.5"
            onClick={() => { setShowAddForm(true); setNewDraft(EMPTY_NEW); }}
          >
            <Plus className="w-4 h-4" />
            {t.adminLevels.addLevel}
          </Button>
        )}
        {activeTab === "overseas" && (
          <div title={t.adminLevels.comingSoon}>
            <Button size="sm" variant="outline" disabled className="shrink-0 gap-1.5 opacity-50 cursor-not-allowed">
              <Edit className="w-4 h-4" />
              {t.common.edit}
            </Button>
          </div>
        )}
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 p-1 rounded-xl bg-muted w-fit">
        <button
          type="button"
          onClick={() => setActiveTab("domestic")}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === "domestic"
              ? "bg-background shadow-sm text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          {t.adminLevels.tabDomestic}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("overseas")}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === "overseas"
              ? "bg-background shadow-sm text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          {t.adminLevels.tabOverseas}
        </button>
      </div>

      {/* ── TAB 1: Domestic ─────────────────────────────────────────────────── */}
      {activeTab === "domestic" && (
        <Card>
          <CardContent className="p-4 space-y-3">
            {isLoading && (
              <p className="text-sm text-muted-foreground py-6 text-center">{t.common.loading}...</p>
            )}

            {!isLoading && isError && (
              <div data-testid="levels-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
                <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
                <button
                  data-testid="levels-retry-button"
                  onClick={() => refetch()}
                  className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
                >
                  {t.common.retry}
                </button>
              </div>
            )}

            {/* Add-level inline form */}
            {showAddForm && (
              <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-2 md:gap-3 items-end p-3 rounded-xl border-2 border-primary/40 bg-primary/5">
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">{t.adminLevels.levelName}</label>
                  <input
                    type="text"
                    placeholder={t.adminLevels.levelNamePlaceholder}
                    value={newDraft.levelName}
                    onChange={(e) => setNewDraft((d) => ({ ...d, levelName: e.target.value }))}
                    className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">{t.adminLevels.levelNumber}</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    placeholder="0"
                    value={newDraft.levelNumber}
                    onChange={(e) => setNewDraft((d) => ({ ...d, levelNumber: e.target.value }))}
                    className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">{t.adminLevels.roomTypeLabel}</label>
                  <select
                    value={newDraft.roomType}
                    onChange={(e) => setNewDraft((d) => ({ ...d, roomType: e.target.value }))}
                    className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {roomTypeOptions.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2 items-center justify-end md:pb-0">
                  <button
                    onClick={handleCreate}
                    disabled={createMutation.isPending}
                    className="text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                  >
                    {createMutation.isPending ? "..." : t.adminLevels.create}
                  </button>
                  <button
                    onClick={() => { setShowAddForm(false); setNewDraft(EMPTY_NEW); }}
                    disabled={createMutation.isPending}
                    className="text-xs px-2 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground"
                  >
                    {t.common.cancel}
                  </button>
                </div>
              </div>
            )}

            {!isLoading && !isError && (!levels || levels.length === 0) && !showAddForm && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Layers className="w-10 h-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">{t.adminLevels.emptyDomestic}</p>
              </div>
            )}

            {!isLoading && !isError && levels && levels.length > 0 && (
              <div className="space-y-2">
                <div className="hidden md:grid md:grid-cols-[1.5fr_1fr_1fr_auto] gap-3 px-3 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border">
                  <span>{t.adminLevels.levelColumn}</span>
                  <span>{t.adminLevels.levelNumber}</span>
                  <span>{t.adminLevels.roomTypeLabel}</span>
                  <span></span>
                </div>

                {levels.map((level) => {
                  const saving = saveMutation.isPending && saveMutation.variables?.id === level.id;
                  const deleting = deleteMutation.isPending && deletingId === level.id;
                  const confirmingDelete = deletingId === level.id && !deleteMutation.isPending;
                  const dirty = isDirty(level);
                  return (
                    <div
                      key={level.id}
                      className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_1fr_auto] gap-2 md:gap-3 items-center p-3 rounded-xl border border-border bg-card/50"
                    >
                      <div className="flex flex-col gap-0.5">
                        <label className="text-[10px] text-muted-foreground md:hidden">{t.adminLevels.levelColumn}</label>
                        <input
                          type="text"
                          value={getLevelName(level)}
                          onChange={(e) => handleChange(level.id, "levelName", e.target.value)}
                          disabled={saving || deleting}
                          className="text-sm font-semibold bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        />
                      </div>

                      <div className="flex flex-col gap-0.5">
                        <label className="text-[10px] text-muted-foreground md:hidden">{t.adminLevels.levelNumber}</label>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={getLevelNumber(level)}
                          onChange={(e) => handleChange(level.id, "levelNumber", e.target.value)}
                          disabled={saving || deleting}
                          className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        />
                      </div>

                      <div className="flex flex-col gap-0.5">
                        <label className="text-[10px] text-muted-foreground md:hidden">{t.adminLevels.roomTypeLabel}</label>
                        <select
                          value={getRoomType(level)}
                          onChange={(e) => handleChange(level.id, "roomType", e.target.value)}
                          disabled={saving || deleting}
                          className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        >
                          {roomTypeOptions.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      </div>

                      <div className="flex gap-2 items-center justify-end">
                        {dirty && (
                          <>
                            <button
                              onClick={() => handleSave(level)}
                              disabled={saving}
                              className="text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                            >
                              {saving ? "..." : t.common.save}
                            </button>
                            <button
                              onClick={() => handleCancel(level.id)}
                              disabled={saving}
                              className="text-xs px-2 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground"
                            >
                              {t.common.cancel}
                            </button>
                          </>
                        )}
                        {!dirty && confirmingDelete && (
                          <>
                            <span className="text-xs text-destructive font-semibold">{t.adminLevels.deleteConfirm}</span>
                            <button
                              onClick={() => deleteMutation.mutate(level.id)}
                              className="text-xs px-2 py-1.5 rounded bg-destructive text-destructive-foreground font-semibold hover:bg-destructive/90"
                            >
                              {t.common.confirm}
                            </button>
                            <button
                              onClick={() => setDeletingId(null)}
                              className="text-xs px-2 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground"
                            >
                              {t.common.cancel}
                            </button>
                          </>
                        )}
                        {!dirty && !confirmingDelete && (
                          <button
                            onClick={() => setDeletingId(level.id)}
                            disabled={deleting}
                            className="w-7 h-7 flex items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50"
                            title={t.adminLevels.deleteLevelTitle}
                          >
                            {deleting ? "..." : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── TAB 2: Overseas ─────────────────────────────────────────────────── */}
      {activeTab === "overseas" && (
        <Card>
          <CardContent className="p-4">
            {overseasLoading && (
              <p className="text-sm text-muted-foreground py-6 text-center">{t.common.loading}...</p>
            )}

            {!overseasLoading && overseasError && (
              <div data-testid="overseas-rates-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
                <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
                <button
                  data-testid="overseas-rates-retry-button"
                  onClick={() => overseasRefetch()}
                  className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
                >
                  {t.common.retry}
                </button>
              </div>
            )}

            {!overseasLoading && !overseasError && (!overseasRates || overseasRates.length === 0) && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Globe className="w-10 h-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">{t.adminLevels.emptyOverseas}</p>
              </div>
            )}

            {!overseasLoading && overseasRates && overseasRates.length > 0 && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-sm border-collapse min-w-[560px]">
                    <thead>
                      <tr className="bg-muted/60">
                        <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border sticky left-0 bg-muted/60 min-w-[130px]">
                          {t.adminLevels.countryColumn}
                        </th>
                        {LEVELS.map((l) => (
                          <th
                            key={l}
                            className="px-3 py-2.5 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border min-w-[56px]"
                          >
                            L{l}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {overseasRates.map((row, idx) => {
                        const rateMap = new Map(row.rates.map((r) => [r.level, r.mealRateUsd]));
                        const displayName = t.adminLevels.countries[row.countryCode] ?? row.country;
                        return (
                          <tr
                            key={row.countryCode}
                            className={idx % 2 === 0 ? "bg-card" : "bg-muted/20"}
                          >
                            <td className={`px-4 py-2.5 font-semibold text-foreground border-b border-border/50 sticky left-0 ${idx % 2 === 0 ? "bg-card" : "bg-muted/20"}`}>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded shrink-0">
                                  {row.countryCode}
                                </span>
                                <span>{displayName}</span>
                              </div>
                            </td>
                            {LEVELS.map((l) => {
                              const rate = rateMap.get(l);
                              return (
                                <td
                                  key={l}
                                  className="px-3 py-2.5 text-center tabular-nums border-b border-border/50 text-foreground"
                                >
                                  {rate !== undefined ? (
                                    <span className="font-medium">${rate}</span>
                                  ) : (
                                    <span className="text-muted-foreground/40">—</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <p className="text-xs text-muted-foreground px-1">
                  {t.adminLevels.overseasNote}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
