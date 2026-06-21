import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ShieldAlert, Layers, Plus, Trash2, Globe, Edit } from "lucide-react";
import { Button } from "@/components/ui/button";

// ── Types ────────────────────────────────────────────────────────────────────

interface EmployeeLevel {
  id: number;
  levelName: string;
  perDiemRate: number;
  accommodationRate: number;
}

interface OverseasCountryRates {
  country: string;
  countryCode: string;
  rates: { level: number; mealRateUsd: number }[];
}

// ── Country display names in Lao ─────────────────────────────────────────────

const LAO_COUNTRY_NAMES: Record<string, string> = {
  KH: "ກຳປູເຈຍ",
  TH: "ໄທ",
  VN: "ຫວຽດນາມ",
  MM: "ມຽນມາ",
  CN: "ຈີນ/ຮ່ອງກົງ",
  MY: "ມາເລເຊຍ/ອິນໂດ",
  SG: "ສິງກະໂປ",
  IN: "ອິນເດຍ",
  JP: "ຍີ່ປຸ່ນ",
  KR: "ເກົາຫຼີໃຕ້",
  US: "ອາເມລິກາ",
  AU: "ອົດສະຕາລີ/NZ",
  EU: "ຢູໂລບ",
  GB: "ອັງກິດ",
  RU: "ລັດເຊຍ",
  AE: "ສະຫະລັດອາລັບ",
};

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8];

// ── Fetch helpers ─────────────────────────────────────────────────────────────

async function fetchLevels(): Promise<EmployeeLevel[]> {
  const res = await fetch("/api/employee-levels");
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchOverseasRates(): Promise<OverseasCountryRates[]> {
  const res = await fetch("/api/admin/per-diem-rates?type=overseas");
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function postLevel(levelName: string, perDiemRate: number, accommodationRate: number): Promise<EmployeeLevel> {
  const res = await fetch("/api/employee-levels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ levelName, perDiemRate, accommodationRate }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function putLevel(id: number, perDiemRate: number, accommodationRate: number): Promise<EmployeeLevel> {
  const res = await fetch(`/api/employee-levels/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ perDiemRate, accommodationRate }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function deleteLevel(id: number): Promise<void> {
  const res = await fetch(`/api/employee-levels/${id}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
}

// ── Draft types ───────────────────────────────────────────────────────────────

type DraftRates = Record<number, { perDiem: string; accommodation: string }>;

interface NewLevelDraft {
  levelName: string;
  perDiem: string;
  accommodation: string;
}

const EMPTY_NEW: NewLevelDraft = { levelName: "", perDiem: "", accommodation: "" };

type TabId = "domestic" | "overseas";

// ── Component ─────────────────────────────────────────────────────────────────

export default function AdminLevels() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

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
    mutationFn: ({ levelName, perDiemRate, accommodationRate }: { levelName: string; perDiemRate: number; accommodationRate: number }) =>
      postLevel(levelName, perDiemRate, accommodationRate),
    onSuccess: (created) => {
      queryClient.setQueryData<EmployeeLevel[]>(["/api/employee-levels"], (prev) =>
        prev ? [...prev, created] : [created],
      );
      setShowAddForm(false);
      setNewDraft(EMPTY_NEW);
      toast({ title: `ສ້າງ ${created.levelName} ສຳເລັດ` });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "ສ້າງບໍ່ສຳເລັດ", description: err.message });
    },
  });

  const saveMutation = useMutation({
    mutationFn: ({ id, perDiemRate, accommodationRate }: { id: number; perDiemRate: number; accommodationRate: number }) =>
      putLevel(id, perDiemRate, accommodationRate),
    onSuccess: (updated) => {
      queryClient.setQueryData<EmployeeLevel[]>(["/api/employee-levels"], (prev) =>
        prev?.map((l) => (l.id === updated.id ? updated : l)) ?? prev,
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      toast({ title: `ບັນທຶກ ${updated.levelName} ສຳເລັດ` });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "ບັນທຶກບໍ່ສຳເລັດ", description: err.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteLevel(id),
    onSuccess: (_, id) => {
      queryClient.setQueryData<EmployeeLevel[]>(["/api/employee-levels"], (prev) =>
        prev?.filter((l) => l.id !== id) ?? prev,
      );
      setDeletingId(null);
      toast({ title: "ລຶບລະດັບສຳເລັດ" });
    },
    onError: (err: Error) => {
      setDeletingId(null);
      toast({ variant: "destructive", title: "ລຶບບໍ່ສຳເລັດ", description: err.message });
    },
  });

  const handleChange = (id: number, field: "perDiem" | "accommodation", value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        perDiem: field === "perDiem" ? value : (prev[id]?.perDiem ?? ""),
        accommodation: field === "accommodation" ? value : (prev[id]?.accommodation ?? ""),
      },
    }));
  };

  const getPerDiem = (level: EmployeeLevel) =>
    drafts[level.id]?.perDiem ?? String(level.perDiemRate);
  const getAccommodation = (level: EmployeeLevel) =>
    drafts[level.id]?.accommodation ?? String(level.accommodationRate);

  const isDirty = (level: EmployeeLevel) => {
    const d = drafts[level.id];
    if (!d) return false;
    return (
      d.perDiem !== String(level.perDiemRate) ||
      d.accommodation !== String(level.accommodationRate)
    );
  };

  const handleSave = (level: EmployeeLevel) => {
    const d = drafts[level.id];
    const perDiemRate = parseFloat(d?.perDiem ?? String(level.perDiemRate));
    const accommodationRate = parseFloat(d?.accommodation ?? String(level.accommodationRate));
    if (isNaN(perDiemRate) || isNaN(accommodationRate)) {
      toast({ variant: "destructive", title: "ກາລຸນາໃສ່ຕົວເລກທີ່ຖືກຕ້ອງ" });
      return;
    }
    saveMutation.mutate({ id: level.id, perDiemRate, accommodationRate });
  };

  const handleCancel = (id: number) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleCreate = () => {
    const perDiemRate = parseFloat(newDraft.perDiem);
    const accommodationRate = parseFloat(newDraft.accommodation);
    if (!newDraft.levelName.trim()) {
      toast({ variant: "destructive", title: "ກາລຸນາໃສ່ຊື່ລະດັບ" });
      return;
    }
    if (isNaN(perDiemRate) || isNaN(accommodationRate) || perDiemRate < 0 || accommodationRate < 0) {
      toast({ variant: "destructive", title: "ກາລຸນາໃສ່ຕົວເລກທີ່ຖືກຕ້ອງ" });
      return;
    }
    createMutation.mutate({ levelName: newDraft.levelName.trim(), perDiemRate, accommodationRate });
  };

  // ── Guards ──────────────────────────────────────────────────────────────────

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">ກຳລັງໂຫຼດ...</p>
      </div>
    );
  }

  if (!currentUser || !isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">ບໍ່ມີສິດເຂົ້າເຖິງ</p>
        <p className="text-sm text-muted-foreground">ໜ້ານີ້ສຳລັບ Admin ເທົ່ານັ້ນ</p>
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>ກັບຄືນ</Button>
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
            <h1 className="text-xl font-bold">ອັດຕາລະດັບພະນັກງານ</h1>
            <p className="text-xs text-muted-foreground">
              {activeTab === "domestic"
                ? "ຕັ້ງອັດຕາຄ່າກິນ ແລະ ຄ່າທີ່ພັກຕໍ່ລະດັບ (LAK)"
                : "ອັດຕາຄ່າກິນຕ່າງປະເທດຕໍ່ລະດັບ (USD)"}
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
            ເພີ່ມລະດັບ
          </Button>
        )}
        {activeTab === "overseas" && (
          <div title="ໄວໆນີ້">
            <Button size="sm" variant="outline" disabled className="shrink-0 gap-1.5 opacity-50 cursor-not-allowed">
              <Edit className="w-4 h-4" />
              ແກ້ໄຂ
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
          ພາຍໃນປະເທດ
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
          ຕ່າງປະເທດ
        </button>
      </div>

      {/* ── TAB 1: Domestic ─────────────────────────────────────────────────── */}
      {activeTab === "domestic" && (
        <Card>
          <CardContent className="p-4 space-y-3">
            {isLoading && (
              <p className="text-sm text-muted-foreground py-6 text-center">ກຳລັງໂຫຼດ...</p>
            )}

            {!isLoading && isError && (
              <div data-testid="levels-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
                <p className="text-sm font-semibold text-destructive">ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ</p>
                <button
                  data-testid="levels-retry-button"
                  onClick={() => refetch()}
                  className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
                >
                  ລອງໃໝ່
                </button>
              </div>
            )}

            {/* Add-level inline form */}
            {showAddForm && (
              <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-2 md:gap-3 items-end p-3 rounded-xl border-2 border-primary/40 bg-primary/5">
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">ຊື່ລະດັບ</label>
                  <input
                    type="text"
                    placeholder="ເຊັ່ນ: L1, Level A…"
                    value={newDraft.levelName}
                    onChange={(e) => setNewDraft((d) => ({ ...d, levelName: e.target.value }))}
                    className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">ຄ່າກິນ/ວັນ (LAK)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    placeholder="0"
                    value={newDraft.perDiem}
                    onChange={(e) => setNewDraft((d) => ({ ...d, perDiem: e.target.value }))}
                    className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wide">ຄ່າທີ່ພັກ/ວັນ (LAK)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    placeholder="0"
                    value={newDraft.accommodation}
                    onChange={(e) => setNewDraft((d) => ({ ...d, accommodation: e.target.value }))}
                    className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="flex gap-2 items-center justify-end md:pb-0">
                  <button
                    onClick={handleCreate}
                    disabled={createMutation.isPending}
                    className="text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                  >
                    {createMutation.isPending ? "..." : "ສ້າງ"}
                  </button>
                  <button
                    onClick={() => { setShowAddForm(false); setNewDraft(EMPTY_NEW); }}
                    disabled={createMutation.isPending}
                    className="text-xs px-2 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground"
                  >
                    ຍົກເລີກ
                  </button>
                </div>
              </div>
            )}

            {!isLoading && !isError && (!levels || levels.length === 0) && !showAddForm && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Layers className="w-10 h-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີລະດັບ — ກົດ "ເພີ່ມລະດັບ" ດ້ານເທິງ</p>
              </div>
            )}

            {!isLoading && !isError && levels && levels.length > 0 && (
              <div className="space-y-2">
                <div className="hidden md:grid md:grid-cols-[140px_1fr_1fr_auto] gap-3 px-3 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border">
                  <span>ລະດັບ</span>
                  <span>ຄ່າກິນ/ວັນ (LAK)</span>
                  <span>ຄ່າທີ່ພັກ/ວັນ (LAK)</span>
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
                      className="grid grid-cols-1 md:grid-cols-[140px_1fr_1fr_auto] gap-2 md:gap-3 items-center p-3 rounded-xl border border-border bg-card/50"
                    >
                      <span className="text-sm font-semibold">{level.levelName}</span>

                      <div className="flex flex-col gap-0.5">
                        <label className="text-[10px] text-muted-foreground md:hidden">ຄ່າກິນ/ວັນ (LAK)</label>
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={getPerDiem(level)}
                          onChange={(e) => handleChange(level.id, "perDiem", e.target.value)}
                          disabled={saving || deleting}
                          className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        />
                      </div>

                      <div className="flex flex-col gap-0.5">
                        <label className="text-[10px] text-muted-foreground md:hidden">ຄ່າທີ່ພັກ/ວັນ (LAK)</label>
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          value={getAccommodation(level)}
                          onChange={(e) => handleChange(level.id, "accommodation", e.target.value)}
                          disabled={saving || deleting}
                          className="text-sm bg-background border border-border rounded px-3 py-1.5 w-full focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        />
                      </div>

                      <div className="flex gap-2 items-center justify-end">
                        {dirty && (
                          <>
                            <button
                              onClick={() => handleSave(level)}
                              disabled={saving}
                              className="text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                            >
                              {saving ? "..." : "ບັນທຶກ"}
                            </button>
                            <button
                              onClick={() => handleCancel(level.id)}
                              disabled={saving}
                              className="text-xs px-2 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground"
                            >
                              ຍົກເລີກ
                            </button>
                          </>
                        )}
                        {!dirty && confirmingDelete && (
                          <>
                            <span className="text-xs text-destructive font-semibold">ລຶບ?</span>
                            <button
                              onClick={() => deleteMutation.mutate(level.id)}
                              className="text-xs px-2 py-1.5 rounded bg-destructive text-destructive-foreground font-semibold hover:bg-destructive/90"
                            >
                              ຢືນຢັນ
                            </button>
                            <button
                              onClick={() => setDeletingId(null)}
                              className="text-xs px-2 py-1.5 rounded border border-border hover:bg-muted text-muted-foreground"
                            >
                              ຍົກເລີກ
                            </button>
                          </>
                        )}
                        {!dirty && !confirmingDelete && (
                          <button
                            onClick={() => setDeletingId(level.id)}
                            disabled={deleting}
                            className="w-7 h-7 flex items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50"
                            title="ລຶບລະດັບ"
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
              <p className="text-sm text-muted-foreground py-6 text-center">ກຳລັງໂຫຼດ...</p>
            )}

            {!overseasLoading && overseasError && (
              <div data-testid="overseas-rates-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
                <p className="text-sm font-semibold text-destructive">ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ</p>
                <button
                  data-testid="overseas-rates-retry-button"
                  onClick={() => overseasRefetch()}
                  className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
                >
                  ລອງໃໝ່
                </button>
              </div>
            )}

            {!overseasLoading && !overseasError && (!overseasRates || overseasRates.length === 0) && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Globe className="w-10 h-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີຂໍ້ມູນ</p>
              </div>
            )}

            {!overseasLoading && overseasRates && overseasRates.length > 0 && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-sm border-collapse min-w-[560px]">
                    <thead>
                      <tr className="bg-muted/60">
                        <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border sticky left-0 bg-muted/60 min-w-[130px]">
                          ປະເທດ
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
                        const displayName = LAO_COUNTRY_NAMES[row.countryCode] ?? row.country;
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
                  * ອັດຕາກິນ (USD/ວັນ) — ຄ່າທີ່ພັກໃຊ້ຕາມໃບຮັບຕົວຈິງ
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
