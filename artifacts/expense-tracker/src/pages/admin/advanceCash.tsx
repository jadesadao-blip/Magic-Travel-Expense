import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser, customFetch, ApiError } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { ArrowLeft, ShieldAlert, Tag, Plus, Pencil, Check, X, ToggleLeft, ToggleRight } from "lucide-react";

interface SubCategory {
  id: number;
  name: string;
  isActive: boolean;
}

const QK = "/api/advance-cash-sub-categories/all";

function apiErrorMessage(err: unknown): string | null {
  if (err instanceof ApiError) {
    return (err.data as { error?: string } | null)?.error ?? `HTTP ${err.status}`;
  }
  return null;
}

async function fetchAll(): Promise<SubCategory[]> {
  try {
    return await customFetch<SubCategory[]>(QK);
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function apiPost(name: string): Promise<SubCategory> {
  try {
    return await customFetch<SubCategory>("/api/advance-cash-sub-categories", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function apiPut(id: number, name: string): Promise<SubCategory> {
  try {
    return await customFetch<SubCategory>(`/api/advance-cash-sub-categories/${id}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

async function apiToggle(id: number): Promise<SubCategory> {
  try {
    return await customFetch<SubCategory>(`/api/advance-cash-sub-categories/${id}/toggle`, {
      method: "PATCH",
    });
  } catch (err) {
    const msg = apiErrorMessage(err);
    if (msg !== null) throw new Error(msg, { cause: err });
    throw err;
  }
}

export default function AdminAdvanceCash() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const { data: items, isLoading, isError, refetch } = useQuery<SubCategory[]>({
    queryKey: [QK],
    queryFn: fetchAll,
    enabled: currentUser?.role === "ADMIN",
  });

  const [editId, setEditId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [addValue, setAddValue] = useState("");

  const createMutation = useMutation({
    mutationFn: (name: string) => apiPost(name),
    onSuccess: (created) => {
      queryClient.setQueryData<SubCategory[]>([QK], (prev) => [...(prev ?? []), created]);
      setShowAdd(false);
      setAddValue("");
      toast({ title: t.adminAdvanceCash.toast.addSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminAdvanceCash.toast.addFail, description: err.message });
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => apiPut(id, name),
    onSuccess: (updated) => {
      queryClient.setQueryData<SubCategory[]>([QK], (prev) =>
        prev?.map((r) => (r.id === updated.id ? updated : r)) ?? prev,
      );
      setEditId(null);
      setEditValue("");
      toast({ title: t.adminAdvanceCash.toast.editSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminAdvanceCash.toast.editFail, description: err.message });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (id: number) => apiToggle(id),
    onSuccess: (updated) => {
      queryClient.setQueryData<SubCategory[]>([QK], (prev) =>
        prev?.map((r) => (r.id === updated.id ? updated : r)) ?? prev,
      );
      toast({
        title: updated.isActive ? t.adminAdvanceCash.toast.enabled : t.adminAdvanceCash.toast.disabled,
      });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminAdvanceCash.toast.toggleFail, description: err.message });
    },
  });

  const startEdit = (item: SubCategory) => {
    setEditId(item.id);
    setEditValue(item.name);
    setShowAdd(false);
  };

  const cancelEdit = () => {
    setEditId(null);
    setEditValue("");
  };

  const submitEdit = (id: number) => {
    const trimmed = editValue.trim();
    if (!trimmed) return;
    editMutation.mutate({ id, name: trimmed });
  };

  const submitAdd = () => {
    const trimmed = addValue.trim();
    if (!trimmed) return;
    createMutation.mutate(trimmed);
  };

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <p className="text-sm text-muted-foreground">{t.common.loading}...</p>
      </div>
    );
  }

  if (!currentUser || currentUser.role !== "ADMIN") {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">{t.adminAdvanceCash.noAccess}</p>
        <p className="text-sm text-muted-foreground">{t.adminAdvanceCash.adminOnly}</p>
        <button
          onClick={() => setLocation("/dashboard")}
          className="text-sm px-4 py-2 rounded border border-border hover:bg-muted"
        >
          {t.common.back}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLocation("/dashboard")}
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold">{t.adminAdvanceCash.title}</h1>
            <p className="text-xs text-muted-foreground">
              {t.adminAdvanceCash.subtitle}
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            setShowAdd(true);
            setAddValue("");
            setEditId(null);
          }}
          className="flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90"
        >
          <Plus className="w-4 h-4" />
          {t.adminAdvanceCash.addNew}
        </button>
      </div>

      <Card>
        <CardContent className="p-4">
          {isLoading && (
            <p className="text-sm text-muted-foreground py-6 text-center">{t.common.loading}...</p>
          )}

          {!isLoading && isError && (
            <div data-testid="advance-cash-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
              <button
                data-testid="advance-cash-retry-button"
                onClick={() => refetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                {t.common.retry}
              </button>
            </div>
          )}

          {!isLoading && !isError && (
            <div className="space-y-2">
              {showAdd && (
                <div className="flex items-center gap-2 p-3 rounded-xl border-2 border-primary/40 bg-primary/5">
                  <Tag className="w-4 h-4 text-muted-foreground shrink-0" />
                  <input
                    autoFocus
                    type="text"
                    value={addValue}
                    onChange={(e) => setAddValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitAdd();
                      if (e.key === "Escape") { setShowAdd(false); setAddValue(""); }
                    }}
                    placeholder={t.adminAdvanceCash.namePlaceholder}
                    maxLength={120}
                    className="flex-1 text-sm bg-transparent border-none outline-none placeholder:text-muted-foreground/50"
                  />
                  <button
                    onClick={submitAdd}
                    disabled={!addValue.trim() || createMutation.isPending}
                    className="p-1.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-40 hover:bg-primary/90"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => { setShowAdd(false); setAddValue(""); }}
                    className="p-1.5 rounded-lg border border-border hover:bg-muted text-muted-foreground"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {(!items || items.length === 0) && !showAdd && (
                <div className="flex flex-col items-center gap-3 py-10">
                  <Tag className="w-10 h-10 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">{t.adminAdvanceCash.empty}</p>
                </div>
              )}

              {items?.map((item) => {
                const isEditing = editId === item.id;
                const saving = editMutation.isPending && editMutation.variables?.id === item.id;
                const toggling = toggleMutation.isPending && toggleMutation.variables === item.id;

                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                      item.isActive
                        ? "border-border bg-card/50"
                        : "border-border/40 bg-muted/30 opacity-60"
                    }`}
                  >
                    <Tag className="w-4 h-4 text-muted-foreground shrink-0" />

                    {isEditing ? (
                      <input
                        autoFocus
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") submitEdit(item.id);
                          if (e.key === "Escape") cancelEdit();
                        }}
                        maxLength={120}
                        className="flex-1 text-sm bg-background border border-primary/40 rounded px-2 py-1 outline-none focus:ring-1 focus:ring-primary"
                      />
                    ) : (
                      <span className="flex-1 text-sm font-medium">{item.name}</span>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            onClick={() => submitEdit(item.id)}
                            disabled={!editValue.trim() || saving}
                            className="p-1.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-40 hover:bg-primary/90"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={cancelEdit}
                            className="p-1.5 rounded-lg border border-border hover:bg-muted text-muted-foreground"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => startEdit(item)}
                            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                            title={t.adminAdvanceCash.editNameTitle}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => toggleMutation.mutate(item.id)}
                            disabled={toggling}
                            className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 ${
                              item.isActive
                                ? "text-primary hover:bg-primary/10"
                                : "text-muted-foreground hover:bg-muted"
                            }`}
                            title={item.isActive ? t.adminAdvanceCash.deactivate : t.adminAdvanceCash.activate}
                          >
                            {item.isActive ? (
                              <ToggleRight className="w-5 h-5" />
                            ) : (
                              <ToggleLeft className="w-5 h-5" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground text-center px-4">
        {t.adminAdvanceCash.footer}
      </p>
    </div>
  );
}
