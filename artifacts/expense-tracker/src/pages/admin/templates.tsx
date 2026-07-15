import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser, customFetch, ApiError } from "@workspace/api-client-react";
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
import { useI18n } from "@/i18n";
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
  try {
    return await customFetch<TripTemplate[]>("/api/trip-templates");
  } catch (err) {
    if (err instanceof ApiError) throw new Error(`HTTP ${err.status}`, { cause: err });
    throw err;
  }
}

export default function AdminTemplates() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useI18n();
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
    if (!form.name.trim()) return t.adminTemplates.validation.nameRequired;
    if (form.name.trim().length > 100) return t.adminTemplates.validation.nameTooLong;
    const validCats = form.categories.filter(
      (c) => c.categoryName.trim() && Number(c.allocatedAmount) > 0,
    );
    if (validCats.length === 0)
      return t.adminTemplates.validation.needCategory;
    return null;
  }

  async function handleSave() {
    const err = validate();
    if (err) {
      toast({ variant: "destructive", title: t.adminTemplates.validation.invalidTitle, description: err });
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
      try {
        await customFetch(url, { method, body: JSON.stringify(payload) });
      } catch (err) {
        if (err instanceof ApiError) {
          throw new Error(
            (err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`,
            { cause: err },
          );
        }
        throw err;
      }
      invalidate();
      setDialogOpen(false);
      toast({ title: editingId ? t.adminTemplates.toast.updated : t.adminTemplates.toast.created });
    } catch (e) {
      toast({
        variant: "destructive",
        title: t.common.errorTitle,
        description: e instanceof Error ? e.message : t.adminTemplates.toast.saveFailed,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tpl: TripTemplate) {
    if (!confirm(t.adminTemplates.confirmDelete(tpl.name))) return;
    try {
      try {
        await customFetch(`/api/trip-templates/${tpl.id}`, { method: "DELETE" });
      } catch (err) {
        if (err instanceof ApiError) {
          throw new Error((err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`, { cause: err });
        }
        throw err;
      }
      invalidate();
      toast({ title: t.adminTemplates.toast.deleted });
    } catch (e) {
      toast({
        variant: "destructive",
        title: t.common.errorTitle,
        description: e instanceof Error ? e.message : t.adminTemplates.toast.deleteFailed,
      });
    }
  }

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">{t.common.loading}</p>
      </div>
    );
  }

  if (!user || (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN")) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">{t.adminTemplates.noAccess}</p>
        <p className="text-sm text-muted-foreground">{t.adminTemplates.adminOnly}</p>
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>
          {t.common.back}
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
          <h1 className="text-xl font-bold">{t.adminTemplates.pageTitle}</h1>
          <p className="text-xs text-muted-foreground">{t.adminTemplates.pageSubtitle}</p>
        </div>
        <Button onClick={openCreate} size="sm" className="shrink-0">
          <Plus className="w-4 h-4 mr-1" />
          {t.adminTemplates.createNew}
        </Button>
      </div>

      <Card>
        <CardContent className="p-4 space-y-2">
          {isLoading && (
            <p className="text-sm text-muted-foreground py-4 text-center">{t.common.loading}</p>
          )}

          {!isLoading && isError && (
            <div data-testid="templates-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
              <button
                data-testid="templates-retry-button"
                onClick={() => refetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                {t.common.retry}
              </button>
            </div>
          )}

          {!isLoading && !isError && (!templates || templates.length === 0) && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <LayoutTemplate className="w-10 h-10 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">
                {t.adminTemplates.emptyHint}
              </p>
            </div>
          )}

          {(templates ?? []).map((tpl) => (
            <div
              key={tpl.id}
              className="flex items-start gap-3 p-3 rounded-xl border border-border bg-card/50"
            >
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{tpl.name}</p>
                {tpl.description && (
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">{tpl.description}</p>
                )}
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-[10px] bg-muted px-2 py-0.5 rounded font-mono font-semibold">
                    {tpl.baseCurrency}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {t.adminTemplates.categoriesCount(tpl.categories.length)}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => openEdit(tpl)}
                  className="w-8 h-8 flex items-center justify-center rounded hover:bg-muted text-muted-foreground"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(tpl)}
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
              {editingId ? t.adminTemplates.editTitle : t.adminTemplates.createTitle}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t.adminTemplates.nameLabel}
              </Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder={t.adminTemplates.namePlaceholder}
                maxLength={100}
              />
              <p className="text-[10px] text-muted-foreground text-right">
                {form.name.length}/100
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t.adminTemplates.descriptionLabel}
              </Label>
              <Input
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder={t.adminTemplates.descriptionPlaceholder}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t.adminTemplates.baseCurrencyLabel}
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
                  {t.adminTemplates.categoriesLabel}
                </Label>
                <button
                  type="button"
                  onClick={addCategory}
                  className="text-xs text-primary hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  {t.common.add}
                </button>
              </div>

              {form.categories.map((cat, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <Input
                    placeholder={t.adminTemplates.categoryNamePlaceholder}
                    value={cat.categoryName}
                    onChange={(e) => updateCategory(idx, "categoryName", e.target.value)}
                    className="flex-1 text-sm"
                  />
                  <Input
                    type="number"
                    placeholder={t.adminTemplates.amountPlaceholder}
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
                {t.adminTemplates.amountHint}
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              {t.common.cancel}
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-1" />
              ) : null}
              {editingId ? t.common.save : t.adminTemplates.create}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
