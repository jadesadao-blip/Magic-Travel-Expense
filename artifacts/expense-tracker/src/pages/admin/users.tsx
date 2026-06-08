import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ShieldAlert, Users, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface AdminUser {
  id: number;
  employeeCode: string | null;
  fullName: string;
  email: string | null;
  role: string;
  department: string | null;
  createdAt: string;
}

const ROLE_OPTIONS = ["EMPLOYEE", "MANAGER", "FINANCE", "ADMIN"] as const;
type AssignableRole = (typeof ROLE_OPTIONS)[number];

const ROLE_LABELS: Record<string, string> = {
  EMPLOYEE: "ພະນັກງານ",
  MANAGER: "ຜູ້ຈັດການ",
  FINANCE: "ການເງິນ",
  ADMIN: "Admin",
};

async function fetchAdminUsers(): Promise<AdminUser[]> {
  const res = await fetch("/api/admin/users");
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function patchUserRole(userId: number, role: AssignableRole): Promise<AdminUser> {
  const res = await fetch(`/api/admin/users/${userId}/role`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function deleteUser(userId: number): Promise<void> {
  const res = await fetch(`/api/admin/users/${userId}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
}

export default function AdminUsers() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const { data: users, isLoading } = useQuery<AdminUser[]>({
    queryKey: ["/api/admin/users"],
    queryFn: fetchAdminUsers,
    enabled: currentUser?.role === "ADMIN",
  });

  const [pendingRoles, setPendingRoles] = useState<Record<number, AssignableRole>>({});
  const [confirmDelete, setConfirmDelete] = useState<AdminUser | null>(null);

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: AssignableRole }) =>
      patchUserRole(userId, role),
    onSuccess: (updated) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        prev?.map((u) => (u.id === updated.id ? updated : u)) ?? prev,
      );
      setPendingRoles((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      toast({ title: "ອັບເດດບົດບາດສຳເລັດ" });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: err.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (userId: number) => deleteUser(userId),
    onSuccess: (_data, userId) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        prev?.filter((u) => u.id !== userId) ?? prev,
      );
      toast({ title: "ລຶບບັນຊີຜູ້ໃຊ້ສຳເລັດ" });
      setConfirmDelete(null);
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "ລຶບບໍ່ສຳເລັດ", description: err.message });
      setConfirmDelete(null);
    },
  });

  const handleRoleChange = (userId: number, role: AssignableRole) => {
    setPendingRoles((prev) => ({ ...prev, [userId]: role }));
  };

  const handleSave = (userId: number) => {
    const role = pendingRoles[userId];
    if (!role) return;
    roleMutation.mutate({ userId, role });
  };

  const handleCancel = (userId: number) => {
    setPendingRoles((prev) => {
      const next = { ...prev };
      delete next[userId];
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
    <>
      <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLocation("/dashboard")}
            className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold">ລາຍຊື່ຜູ້ໃຊ້</h1>
            <p className="text-xs text-muted-foreground">ຈັດການບົດບາດຜູ້ໃຊ້ງານໃນລະບົບ</p>
          </div>
        </div>

        <Card>
          <CardContent className="p-4">
            {isLoading && (
              <p className="text-sm text-muted-foreground py-6 text-center">ກຳລັງໂຫຼດ...</p>
            )}

            {!isLoading && (!users || users.length === 0) && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Users className="w-10 h-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">ຍັງບໍ່ມີຜູ້ໃຊ້</p>
              </div>
            )}

            {!isLoading && users && users.length > 0 && (
              <div className="space-y-2">
                <div className="hidden md:grid md:grid-cols-[auto_1fr_1fr_160px_auto] gap-3 px-3 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border">
                  <span className="w-16">ລະຫັດ</span>
                  <span>ຊື່</span>
                  <span>ອີເມວ</span>
                  <span>ບົດບາດ</span>
                  <span></span>
                </div>

                {users.map((user) => {
                  const isSelf = user.id === currentUser?.id;
                  const pending = pendingRoles[user.id];
                  const isDirty = pending !== undefined && pending !== user.role;
                  const isSaving = roleMutation.isPending && roleMutation.variables?.userId === user.id;
                  const isDeleting = deleteMutation.isPending && deleteMutation.variables === user.id;
                  return (
                    <div
                      key={user.id}
                      className="grid grid-cols-1 md:grid-cols-[auto_1fr_1fr_160px_auto] gap-2 md:gap-3 items-center p-3 rounded-xl border border-border bg-card/50"
                    >
                      <span className="text-xs font-mono text-muted-foreground w-16 shrink-0 truncate">
                        {user.employeeCode ?? `#${user.id}`}
                      </span>
                      <span className="text-sm font-medium truncate">{user.fullName}</span>
                      <span className="text-xs text-muted-foreground truncate">
                        {user.email ?? "—"}
                      </span>

                      {isSelf ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm px-2 py-1 rounded border border-border bg-muted text-muted-foreground w-full md:w-auto">
                            {ROLE_LABELS[user.role] ?? user.role}
                          </span>
                          <span className="text-[10px] text-muted-foreground leading-tight">
                            ບໍ່ສາມາດປ່ຽນບົດບາດຕົນເອງ
                          </span>
                        </div>
                      ) : (
                        <select
                          value={pending ?? user.role}
                          onChange={(e) =>
                            handleRoleChange(user.id, e.target.value as AssignableRole)
                          }
                          disabled={isSaving || isDeleting}
                          className="text-sm bg-background border border-border rounded px-2 py-1 w-full md:w-auto focus:outline-none focus:ring-1 focus:ring-primary"
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="flex gap-2 items-center justify-end">
                        {!isSelf && isDirty && (
                          <>
                            <button
                              onClick={() => handleSave(user.id)}
                              disabled={isSaving}
                              className="text-xs px-3 py-1 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                            >
                              {isSaving ? "..." : "ບັນທຶກ"}
                            </button>
                            <button
                              onClick={() => handleCancel(user.id)}
                              disabled={isSaving}
                              className="text-xs px-2 py-1 rounded border border-border hover:bg-muted text-muted-foreground"
                            >
                              ຍົກເລີກ
                            </button>
                          </>
                        )}
                        {!isSelf && (
                          <button
                            onClick={() => setConfirmDelete(user)}
                            disabled={isDeleting || isSaving}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-40"
                            title="ລຶບຜູ້ໃຊ້"
                          >
                            {isDeleting ? (
                              <span className="text-xs">...</span>
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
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
      </div>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ຢືນຢັນການລຶບຜູ້ໃຊ້</AlertDialogTitle>
            <AlertDialogDescription>
              ທ່ານຕ້ອງການລຶບບັນຊີ{" "}
              <span className="font-semibold text-foreground">{confirmDelete?.fullName}</span>{" "}
              ອອກຈາກລະບົບບໍ? ການດຳເນີນການນີ້ບໍ່ສາມາດຍ້ອນກັບໄດ້.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>ຍົກເລີກ</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDelete && deleteMutation.mutate(confirmDelete.id)}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "ກຳລັງລຶບ..." : "ລຶບ"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
