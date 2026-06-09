import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ShieldAlert, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EmployeeLevel {
  id: number;
  levelName: string;
  perDiemRate: number;
  accommodationRate: number;
}

async function fetchLevels(): Promise<EmployeeLevel[]> {
  const res = await fetch("/api/employee-levels");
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

type DraftRates = Record<number, { perDiem: string; accommodation: string }>;

export default function AdminLevels() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const { data: levels, isLoading } = useQuery<EmployeeLevel[]>({
    queryKey: ["/api/employee-levels"],
    queryFn: fetchLevels,
    enabled: currentUser?.role === "ADMIN",
  });

  const [drafts, setDrafts] = useState<DraftRates>({});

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

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">ກຳລັງໂຫຼດ...</p>
      </div>
    );
  }

  if (!currentUser || currentUser.role !== "ADMIN") {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">ບໍ່ມີສິດເຂົ້າເຖິງ</p>
        <p className="text-sm text-muted-foreground">ໜ້ານີ້ສຳລັບ Admin ເທົ່ານັ້ນ</p>
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>ກັບຄືນ</Button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/dashboard")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-bold">ອັດຕາລະດັບພະນັກງານ</h1>
          <p className="text-xs text-muted-foreground">ຕັ້ງອັດຕາຄ່າກິນ ແລະ ຄ່າທີ່ພັກຕໍ່ລະດັບ (LAK)</p>
        </div>
      </div>

      <Card>
        <CardContent className="p-4">
          {isLoading && (
            <p className="text-sm text-muted-foreground py-6 text-center">ກຳລັງໂຫຼດ...</p>
          )}

          {!isLoading && (!levels || levels.length === 0) && (
            <div className="flex flex-col items-center gap-3 py-10">
              <Layers className="w-10 h-10 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີລະດັບ</p>
            </div>
          )}

          {!isLoading && levels && levels.length > 0 && (
            <div className="space-y-2">
              <div className="hidden md:grid md:grid-cols-[140px_1fr_1fr_auto] gap-3 px-3 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border">
                <span>ລະດັບ</span>
                <span>ຄ່າກິນ/ວັນ (LAK)</span>
                <span>ຄ່າທີ່ພັກ/ວັນ (LAK)</span>
                <span></span>
              </div>

              {levels.map((level) => {
                const saving = saveMutation.isPending && saveMutation.variables?.id === level.id;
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
                        disabled={saving}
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
                        disabled={saving}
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
                      {!dirty && (
                        <span className="text-xs text-muted-foreground/50 select-none w-[80px] text-right">—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
