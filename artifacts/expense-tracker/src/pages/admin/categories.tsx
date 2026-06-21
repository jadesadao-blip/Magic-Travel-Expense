import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetCurrentUser,
  useListMasterCategoriesAdmin,
  useCreateMasterCategory,
  useUpdateMasterCategory,
  useDeleteMasterCategory,
  getListMasterCategoriesQueryKey,
  getListMasterCategoriesAdminQueryKey,
  type MasterCategoryAdmin,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Plus, Pencil, Check, X, Trash2, ArrowLeft, ShieldAlert, Users, AlignLeft } from "lucide-react";

export default function AdminCategories() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: user, isLoading: userLoading } = useGetCurrentUser();

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: getListMasterCategoriesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListMasterCategoriesAdminQueryKey() });
  };

  const { data: categories, isLoading, isError, refetch } = useListMasterCategoriesAdmin();

  const createMut = useCreateMasterCategory({
    mutation: { onSuccess: invalidateAll },
  });
  const updateMut = useUpdateMasterCategory({
    mutation: { onSuccess: invalidateAll },
  });
  const deleteMut = useDeleteMasterCategory({
    mutation: { onSuccess: invalidateAll },
  });

  const [newName, setNewName] = useState("");
  const [newOrder, setNewOrder] = useState("0");

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editOrder, setEditOrder] = useState("0");
  const [editMode, setEditMode] = useState<"text" | "person">("text");
  const [editSuggestions, setEditSuggestions] = useState("");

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
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>ກັບຄືນ</Button>
      </div>
    );
  }

  const handleCreate = async () => {
    if (!newName.trim()) return;
    try {
      await createMut.mutateAsync({ data: { name: newName.trim(), displayOrder: Number(newOrder) || 0 } });
      setNewName("");
      setNewOrder("0");
      toast({ title: "ເພີ່ມໝວດໝູ່ສຳເລັດ" });
    } catch {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດເພີ່ມໄດ້" });
    }
  };

  const startEdit = (cat: MasterCategoryAdmin) => {
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditOrder(String(cat.displayOrder));
    setEditMode((cat.suggestionsMode as "text" | "person") ?? "text");
    setEditSuggestions((cat.subItemSuggestions ?? []).join("\n"));
  };

  const handleUpdate = async (id: number) => {
    if (!editName.trim()) return;
    const suggestions = editSuggestions
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    try {
      await updateMut.mutateAsync({
        id,
        data: {
          name: editName.trim(),
          displayOrder: Number(editOrder) || 0,
          suggestionsMode: editMode,
          subItemSuggestions: editMode === "text" ? suggestions : [],
        },
      });
      setEditingId(null);
      toast({ title: "ແກ້ໄຂສຳເລັດ" });
    } catch {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດແກ້ໄຂໄດ້" });
    }
  };

  const handleToggle = async (cat: MasterCategoryAdmin) => {
    try {
      await updateMut.mutateAsync({ id: cat.id, data: { isActive: !cat.isActive } });
      toast({ title: cat.isActive ? "ປິດໃຊ້ງານແລ້ວ" : "ເປີດໃຊ້ງານແລ້ວ" });
    } catch {
      toast({ variant: "destructive", title: "ຜິດພາດ" });
    }
  };

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`ລຶບ "${name}"? ໝວດໝູ່ນີ້ຈະຖືກປິດໃຊ້ງານ`)) return;
    try {
      await deleteMut.mutateAsync({ id });
      toast({ title: "ລຶບສຳເລັດ" });
    } catch {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດລຶບໄດ້" });
    }
  };

  const active = categories?.filter((c) => c.isActive) ?? [];
  const inactive = categories?.filter((c) => !c.isActive) ?? [];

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
          <h1 className="text-xl font-bold">ຈັດການໝວດໝູ່ຫຼັກ</h1>
          <p className="text-xs text-muted-foreground">ໝວດໝູ່ ແລະ ລາຍການ Suggestion ສຳລັບແຕ່ລະໝວດໝູ່</p>
        </div>
      </div>

      <Card>
        <CardContent className="p-4">
          <p className="text-sm font-bold mb-3">ເພີ່ມໝວດໝູ່ໃໝ່</p>
          <div className="flex gap-2">
            <Input
              placeholder="ຊື່ໝວດໝູ່ (ເຊັ່ນ: I. ຄ່າປີ້ຍົນໄປ-ກັບ)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="flex-1"
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            />
            <Input
              type="number"
              placeholder="ລຳດັບ"
              value={newOrder}
              onChange={(e) => setNewOrder(e.target.value)}
              className="w-24 shrink-0"
              title="ລຳດັບການສະແດງ"
            />
            <Button
              onClick={handleCreate}
              disabled={!newName.trim() || createMut.isPending}
              className="shrink-0"
            >
              <Plus className="w-4 h-4 mr-1" />
              ເພີ່ມ
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 space-y-2">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-bold">ໝວດໝູ່ທີ່ໃຊ້ງານ ({active.length})</p>
            <p className="text-xs text-muted-foreground">ກົດ ✏ ເພື່ອຕັ້ງ Suggestion</p>
          </div>

          {isLoading && <p className="text-sm text-muted-foreground py-4 text-center">ກຳລັງໂຫຼດ...</p>}

          {!isLoading && isError && (
            <div data-testid="categories-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <p className="text-sm font-semibold text-destructive">ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ</p>
              <button
                data-testid="categories-retry-button"
                onClick={() => refetch()}
                className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
              >
                ລອງໃໝ່
              </button>
            </div>
          )}

          {!isLoading && !isError && active.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">
              ຍັງບໍ່ມີໝວດໝູ່. ເພີ່ມໝວດໝູ່ທຳອິດຂ້າງເທິງ.
            </p>
          )}

          {active.map((cat) => (
            <div key={cat.id} className="rounded-xl border border-border bg-card/50 overflow-hidden">
              {editingId === cat.id ? (
                <div className="p-3 space-y-3">
                  {/* Row 1: name + order + actions */}
                  <div className="flex items-center gap-2">
                    <Input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="flex-1 h-8 text-sm"
                      onKeyDown={(e) => e.key === "Enter" && handleUpdate(cat.id)}
                      autoFocus
                    />
                    <Input
                      type="number"
                      value={editOrder}
                      onChange={(e) => setEditOrder(e.target.value)}
                      className="w-16 h-8 text-sm shrink-0"
                    />
                    <button
                      onClick={() => handleUpdate(cat.id)}
                      disabled={updateMut.isPending}
                      className="w-7 h-7 flex items-center justify-center rounded text-green-500 hover:bg-green-500/10 shrink-0"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="w-7 h-7 flex items-center justify-center rounded text-muted-foreground hover:bg-muted shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Row 2: suggestions mode */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      Suggestion ລາຍການຍ່ອຍ
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setEditMode("person")}
                        className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border font-medium transition-all ${
                          editMode === "person"
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-border text-muted-foreground hover:border-primary/40"
                        }`}
                      >
                        <Users className="w-3 h-3" />
                        ຊື່ຜູ້ເດີນທາງ
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditMode("text")}
                        className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border font-medium transition-all ${
                          editMode === "text"
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-border text-muted-foreground hover:border-primary/40"
                        }`}
                      >
                        <AlignLeft className="w-3 h-3" />
                        ລາຍການກຳໜົດເອງ
                      </button>
                    </div>

                    {editMode === "person" && (
                      <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg px-3 py-2">
                        ✓ Suggestion ຈະດຶງຊື່ຜູ້ເດີນທາງທີ່ເລືອກໃນ Trip ອັດຕໂນມັດ
                      </p>
                    )}

                    {editMode === "text" && (
                      <div className="space-y-1">
                        <p className="text-[10px] text-muted-foreground">
                          ໃສ່ລາຍການ 1 ຕໍ່ 1 ແຖວ (ກົດ Enter ຂຶ້ນແຖວໃໝ່)
                        </p>
                        <textarea
                          value={editSuggestions}
                          onChange={(e) => setEditSuggestions(e.target.value)}
                          rows={5}
                          placeholder={"ຄ່າອາຫານ (Meals)\nຄ່າເດີນທາງ (Transport)\nຄ່າຮັບຮອງ (VIP)\nຄ່າອື່ນໆ (Others)"}
                          className="w-full text-xs bg-background border border-border rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                        />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 p-3">
                  <span className="text-xs text-muted-foreground w-6 shrink-0 text-center font-mono">
                    {cat.displayOrder}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{cat.name}</p>
                    <div className="flex items-center gap-1 mt-0.5">
                      {cat.suggestionsMode === "person" ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-primary font-semibold">
                          <Users className="w-2.5 h-2.5" />
                          ຊື່ຜູ້ເດີນທາງ
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          <AlignLeft className="w-2.5 h-2.5" />
                          {(cat.subItemSuggestions ?? []).length > 0
                            ? `${(cat.subItemSuggestions ?? []).length} ລາຍການ`
                            : "ບໍ່ມີ Suggestion"}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => handleToggle(cat)}
                    disabled={updateMut.isPending}
                    className="text-xs px-2 py-0.5 rounded border border-border hover:bg-muted text-muted-foreground shrink-0"
                  >
                    ປິດ
                  </button>
                  <button
                    onClick={() => startEdit(cat)}
                    className="w-7 h-7 flex items-center justify-center rounded hover:bg-muted text-muted-foreground shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(cat.id, cat.name)}
                    disabled={deleteMut.isPending}
                    className="w-7 h-7 flex items-center justify-center rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}

          {inactive.length > 0 && (
            <>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide pt-3 pb-1">
                ປິດໃຊ້ງານ ({inactive.length})
              </p>
              {inactive.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center gap-2 p-3 rounded-xl border border-border/50 bg-muted/20 opacity-60"
                >
                  <span className="text-xs text-muted-foreground w-6 shrink-0 text-center font-mono">
                    {cat.displayOrder}
                  </span>
                  <span className="flex-1 text-sm font-medium text-muted-foreground line-through min-w-0 truncate">
                    {cat.name}
                  </span>
                  <button
                    onClick={() => handleToggle(cat)}
                    disabled={updateMut.isPending}
                    className="text-xs px-2 py-0.5 rounded border border-border hover:bg-muted text-muted-foreground shrink-0"
                  >
                    ເປີດ
                  </button>
                </div>
              ))}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
