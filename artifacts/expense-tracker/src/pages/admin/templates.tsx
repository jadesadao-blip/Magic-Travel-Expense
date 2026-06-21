import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Pencil,
  Trash2,
  ArrowLeft,
  ShieldAlert,
  LayoutTemplate,
  X,
} from "lucide-react";

const CURRENCIES = ["LAK", "USD", "THB", "EUR", "CNY", "SGD", "KRW", "JPY", "VND", "MYR", "GBP"];

const TEMPLATES_QUERY_KEY = ["/api/trip-templates"] as const;

interface TemplateCategory {
  categoryName: string;
  allocatedAmount: number;
}

interface TripTemplate {
  id: string;
  name: string;
  description?: string | null;
  baseCurrency: string;
  categories: TemplateCategory[];
}

interface CategoryRow {
  categoryName: string;
  allocatedAmount: string;
}

interface TemplateFormState {
  name: string;
  description: string;
  baseCurrency: string;
  categories: CategoryRow[];
}

function emptyForm(): TemplateFormState {
  return {
    name: "",
    description: "",
    baseCurrency: "LAK",
    categories: [{ categoryName: "", allocatedAmount: "" }],
  };
}

function templateToForm(t: TripTemplate): TemplateFormState {
  return {
    name: t.name,
    description: t.description ?? "",
    baseCurrency: t.baseCurrency,
    categories:
      t.categories.length > 0
        ? t.categories.map((c) => ({
            categoryName: c.categoryName,
            allocatedAmount: String(c.allocatedAmount),
          }))
        : [{ categoryName: "", allocatedAmount: "" }],
  };
}

async function fetchTemplates(): Promise<TripTemplate[]> {
  const res = await fetch("/api/trip-templates");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<TripTemplate[]>;
}

export default function AdminTemplates() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: user, isLoading: userLoading } = useGetCurrentUser();
  const { data: templates, isLoading, isError, refetch } = useQuery<TripTemplate[]>({
    queryKey: TEMPLATES_QUERY_KEY,
    queryFn: fetchTemplates,
    enabled: !!user,
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<TemplateFormState>(emptyForm());

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY });
  };

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setDialogOpen(true);
  }

  function openEdit(t: TripTemplate) {
    setEditingId(t.id);
    setForm(templateToForm(t));
    setDialogOpen(true);
  }

  function updateCategory(idx: number, field: keyof CategoryRow, value: string) {
    setForm((prev) => {
      const cats = [...prev.categories];
      cats[idx] = { ...cats[idx], [field]: value };
      return { ...prev, categories: cats };
    });
  }

  function addCategory() {
    setForm((prev) => ({
      ...prev,
      categories: [...prev.categories, { categoryName: "", allocatedAmount: "" }],
    }));
  }

  function removeCategory(idx: number) {
    setForm((prev) => ({
      ...prev,
      categories: prev.categories.filter((_, i) => i !== idx),
    }));
  }

  function validate(): string | null {
    if (!form.name.trim()) return "ກະລຸນາໃສ່ຊື່ແມ່ແບບ";
    if (form.name.trim().length > 100) return "ຊື່ແມ່ແບບຕ້ອງບໍ່ເກີນ 100 ຕົວອັກສອນ";
    const validCats = form.categories.filter(
      (c) => c.categoryName.trim() && Number(c.allocatedAmount) > 0,
    );
    if (validCats.length === 0)
      return "ຕ້ອງມີໝວດໝູ່ຢ່າງໜ້ອຍ 1 ອັນທີ່ມີຈຳນວນເງິນ > 0";
    return null;
  }

  async function handleSave() {
    const err = validate();
    if (err) {
      toast({ variant: "destructive", title: "ຂໍ້ມູນບໍ່ຖືກຕ້ອງ", description: err });
      return;
    }
    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      baseCurrency: form.baseCurrency,
      categories: form.categories
        .filter((c) => c.categoryName.trim() && Number(c.allocatedAmount) > 0)
        .map((c) => ({
          categoryName: c.categoryName.trim(),
          allocatedAmount: Number(c.allocatedAmount),
        })),
    };
    setSaving(true);
    try {
      const url = editingId
        ? `/api/trip-templates/${editingId}`
        : "/api/trip-templates";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      invalidate();
      setDialogOpen(false);
      toast({ title: editingId ? "ອັບເດດສຳເລັດ" : "ສ້າງແມ່ແບບສຳເລັດ" });
    } catch (e) {
      toast({
        variant: "destructive",
        title: "ຜິດພາດ",
        description: e instanceof Error ? e.message : "ບໍ່ສາມາດບັນທຶກໄດ້",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(t: TripTemplate) {
    if (!confirm(`ລຶບແມ່ແບບ "${t.name}"?`)) return;
    try {
      const res = await fetch(`/api/trip-templates/${t.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      invalidate();
      toast({ title: "ລຶບສຳເລັດ" });
    } catch (e) {
      toast({
        variant: "destructive",
        title: "ຜິດພາດ",
        description: e instanceof Error ? e.message : "ບໍ່ສາມາດລຶບໄດ້",
      });
    }
  }

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">ກຳລັງໂຫຼດ...</p>
      </div>
    );
  }

  if (!user || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">ບໍ່ມີສິດເຂົ້າເຖິງ</p>
        <p className="text-sm text-muted-foreground">ໜ້ານີ້ສຳລັບ Admin ເທົ່ານັ້ນ</p>
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>
          ກັບຄືນ
        </Button>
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
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold">ແມ່ແບບງົບປະມານ</h1>
          <p className="text-xs text-muted-foreground">ສ້າງ ແລະ ຈັດການແມ່ແບບໝວດໝູ່ງົບ</p>
        </div>
        <Button onClick={openCreate} size="sm" className="shrink-0">
          <Plus className="w-4 h-4 mr-1" />
          ສ້າງໃໝ່
        </Button>
      </div>

      <Card>
        <CardContent className="p-4 space-y-2">
          {isLoading && (
            <p className="text-sm text-muted-foreground py-4 text-center">ກຳລັງໂຫຼດ...</p>
          )}

          {!isLoading && isError && (
            <div data-testid="templates-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ</p>
              <button
                data-testid="templates-retry-button"
                onClick={() => refetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                ລອງໃໝ່
              </button>
            </div>
          )}

          {!isLoading && !isError && (!templates || templates.length === 0) && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <LayoutTemplate className="w-10 h-10 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">
                ຍັງບໍ່ມີແມ່ແບບ. ກົດ "ສ້າງໃໝ່" ເພື່ອເລີ່ມ.
              </p>
            </div>
          )}

          {(templates ?? []).map((t) => (
            <div
              key={t.id}
              className="flex items-start gap-3 p-3 rounded-xl border border-border bg-card/50"
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{t.name}</p>
                {t.description && (
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{t.description}</p>
                )}
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-[10px] bg-muted px-2 py-0.5 rounded font-mono font-semibold">
                    {t.baseCurrency}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {t.categories.length} ໝວດໝູ່
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => openEdit(t)}
                  className="w-8 h-8 flex items-center justify-center rounded hover:bg-muted text-muted-foreground"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(t)}
                  className="w-8 h-8 flex items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "ແກ້ໄຂແມ່ແບບ" : "ສ້າງແມ່ແບບໃໝ່"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                ຊື່ແມ່ແບບ *
              </Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="ເຊັ່ນ: ການເດີນທາງພາຍໃນ"
                maxLength={100}
              />
              <p className="text-[10px] text-muted-foreground text-right">
                {form.name.length}/100
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                ຄຳອະທິບາຍ (ບໍ່ບັງຄັບ)
              </Label>
              <Input
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="ໝາຍເຫດ ຫຼື ຄຳອະທິບາຍ"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                ສະກຸນເງິນຫຼັກ
              </Label>
              <Select
                value={form.baseCurrency}
                onValueChange={(v) => setForm((p) => ({ ...p, baseCurrency: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  ໝວດໝູ່ງົບ *
                </Label>
                <button
                  type="button"
                  onClick={addCategory}
                  className="text-xs text-primary hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  ເພີ່ມ
                </button>
              </div>

              {form.categories.map((cat, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <Input
                    placeholder="ຊື່ໝວດໝູ່"
                    value={cat.categoryName}
                    onChange={(e) => updateCategory(idx, "categoryName", e.target.value)}
                    className="flex-1 text-sm"
                  />
                  <Input
                    type="number"
                    placeholder="ຈຳນວນ"
                    value={cat.allocatedAmount}
                    onChange={(e) => updateCategory(idx, "allocatedAmount", e.target.value)}
                    className="w-28 text-sm font-mono shrink-0"
                    min={0}
                  />
                  {form.categories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeCategory(idx)}
                      className="w-7 h-7 shrink-0 flex items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <p className="text-[10px] text-muted-foreground">
                ແຕ່ລະໝວດໝູ່ຕ້ອງມີຈຳນວນເງິນ &gt; 0
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              ຍົກເລີກ
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-1" />
              ) : null}
              {editingId ? "ບັນທຶກ" : "ສ້າງ"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
