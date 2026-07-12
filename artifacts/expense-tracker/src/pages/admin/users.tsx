import React, { useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft, ShieldAlert, Users, Trash2, CheckCircle2, Clock,
  UserPlus, X, ShieldCheck, BanIcon, Pencil, Eye, EyeOff, UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
// Special department value for non-employee outsiders; they carry no employee
// level. Shared with onboarding.tsx and the API server via @workspace/external.
import { EXTERNAL_DEPT } from "@workspace/external";

interface EmployeeLevel {
  id: number;
  levelName: string;
}

interface AdminUser {
  id: number;
  clerkUserId: string | null;
  employeeCode: string | null;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  nickName: string | null;
  gender: string | null;
  email: string | null;
  role: string;
  status: string | null;
  department: string | null;
  position: string | null;
  createdAt: string;
  employeeLevelId: number | null;
  levelName: string | null;
}

type Gender = "MALE" | "FEMALE" | "UNSPECIFIED";

type AssignableRole = "EMPLOYEE" | "PRESIDENT" | "FINANCE" | "ADMIN" | "SUPER_ADMIN";

async function fetchAdminUsers(): Promise<AdminUser[]> {
  const res = await fetch("/api/admin/users");
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchLevels(): Promise<EmployeeLevel[]> {
  const res = await fetch("/api/employee-levels");
  if (!res.ok) return [];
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

async function patchUserLevel(userId: number, employeeLevelId: number | null): Promise<AdminUser> {
  const res = await fetch(`/api/admin/users/${userId}/level`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ employeeLevelId }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function patchUserStatus(userId: number, status: "PENDING" | "ACTIVE"): Promise<AdminUser> {
  const res = await fetch(`/api/admin/users/${userId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

async function deactivateUser(userId: number): Promise<void> {
  const res = await fetch(`/api/admin/users/${userId}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
}

async function createUser(body: {
  fullName: string;
  firstName: string;
  lastName: string;
  nickName: string;
  gender: Gender;
  email: string;
  password: string;
  role: AssignableRole;
  employeeLevelId: number | null;
  department: string;
}): Promise<AdminUser> {
  const res = await fetch("/api/admin/users/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

interface EditUserPayload {
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  nickName: string | null;
  gender: Gender;
  email: string;
  role: AssignableRole;
  employeeLevelId: number | null;
  department: string | null;
  position: string | null;
  status: "PENDING" | "ACTIVE" | "DEACTIVATED";
}

async function patchUserFull(userId: number, body: EditUserPayload): Promise<AdminUser> {
  const res = await fetch(`/api/admin/users/${userId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

type PendingRole = Record<number, AssignableRole>;
type PendingLevel = Record<number, number | null>;

const DEPARTMENTS = [
  { value: "President Assistant", label: "President Assistant" },
  { value: "Business Development", label: "Business Development" },
  { value: "Construction 1", label: "Construction 1" },
  { value: "HR and Administration", label: "HR and Administration" },
  { value: "Corporate Affairs", label: "Corporate Affairs" },
  { value: "Infrastructure & Digital Solutions", label: "Infrastructure & Digital Solutions" },
  { value: "Finance", label: "Finance" },
  { value: "Budgeting", label: "Budgeting" },
  { value: "Accounting", label: "Accounting" },
  { value: "Internal Audit", label: "Internal Audit" },
  { value: "Legal", label: "Legal" },
  { value: "Digital studio", label: "Digital studio" },
];

const EMPTY_CREATE = { fullName: "", firstName: "", lastName: "", nickName: "", gender: "UNSPECIFIED" as Gender, email: "", password: "", role: "EMPLOYEE" as AssignableRole, employeeLevelId: null as number | null, department: "" };

export default function AdminUsers() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();

  const GENDER_LABELS: Record<string, string> = {
    MALE: t.adminUsers.genderMale,
    FEMALE: t.adminUsers.genderFemale,
    UNSPECIFIED: t.adminUsers.genderUnspecified,
  };
  const GENDER_TITLE: Record<string, string> = {
    MALE: t.adminUsers.titleMale,
    FEMALE: t.adminUsers.titleFemale,
  };
  const ROLE_LABELS: Record<string, string> = t.status.roles;

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();
  const isAdmin = currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";

  const { data: users, isLoading, isError, refetch } = useQuery<AdminUser[]>({
    queryKey: ["/api/admin/users"],
    queryFn: fetchAdminUsers,
    enabled: isAdmin,
  });

  const { data: levels } = useQuery<EmployeeLevel[]>({
    queryKey: ["/api/employee-levels"],
    queryFn: fetchLevels,
    enabled: isAdmin,
  });

  const [pendingRoles, setPendingRoles] = useState<PendingRole>({});
  const [pendingLevels, setPendingLevels] = useState<PendingLevel>({});
  const [confirmDeactivate, setConfirmDeactivate] = useState<AdminUser | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE);
  const [showPassword, setShowPassword] = useState(false);
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [editForm, setEditForm] = useState<EditUserPayload | null>(null);

  const openEdit = (user: AdminUser) => {
    setEditUser(user);
    setEditForm({
      fullName: user.fullName,
      firstName: user.firstName ?? "",
      lastName: user.lastName ?? "",
      nickName: user.nickName ?? "",
      gender: (user.gender === "MALE" || user.gender === "FEMALE"
        ? user.gender
        : "UNSPECIFIED") as Gender,
      email: user.email ?? "",
      role: (["EMPLOYEE", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"].includes(user.role)
        ? user.role
        : "EMPLOYEE") as AssignableRole,
      employeeLevelId: user.employeeLevelId,
      department: user.department,
      position: user.position,
      status: (user.status === "ACTIVE" || user.status === "DEACTIVATED"
        ? user.status
        : "PENDING") as "PENDING" | "ACTIVE" | "DEACTIVATED",
    });
  };

  const closeEdit = () => {
    setEditUser(null);
    setEditForm(null);
  };

  const editMutation = useMutation({
    mutationFn: ({ userId, body }: { userId: number; body: EditUserPayload }) =>
      patchUserFull(userId, body),
    onSuccess: (updated) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        prev?.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)) ?? prev,
      );
      toast({ title: t.adminUsers.saveUserSuccess });
      closeEdit();
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminUsers.saveFailed, description: err.message });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, status }: { userId: number; status: "PENDING" | "ACTIVE" }) =>
      patchUserStatus(userId, status),
    onSuccess: (updated) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        prev?.map((u) => (u.id === updated.id ? { ...u, status: updated.status } : u)) ?? prev,
      );
      toast({ title: updated.status === "ACTIVE" ? t.adminUsers.approveSuccess : t.adminUsers.revertPendingSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.common.errorTitle, description: err.message });
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: AssignableRole }) =>
      patchUserRole(userId, role),
    onSuccess: (updated) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        prev?.map((u) => (u.id === updated.id ? { ...u, role: updated.role } : u)) ?? prev,
      );
      setPendingRoles((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      toast({ title: t.adminUsers.roleUpdateSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.common.errorTitle, description: err.message });
    },
  });

  const levelMutation = useMutation({
    mutationFn: ({ userId, employeeLevelId }: { userId: number; employeeLevelId: number | null }) =>
      patchUserLevel(userId, employeeLevelId),
    onSuccess: (updated) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        prev?.map((u) =>
          u.id === updated.id
            ? { ...u, employeeLevelId: updated.employeeLevelId, levelName: updated.levelName }
            : u,
        ) ?? prev,
      );
      setPendingLevels((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      toast({ title: t.adminUsers.levelUpdateSuccess });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.common.errorTitle, description: err.message });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (userId: number) => deactivateUser(userId),
    onSuccess: (_data, userId) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        isSuperAdmin
          ? prev?.map((u) => (u.id === userId ? { ...u, status: "DEACTIVATED" } : u)) ?? prev
          : prev?.filter((u) => u.id !== userId) ?? prev,
      );
      toast({ title: t.adminUsers.deactivateSuccess });
      setConfirmDeactivate(null);
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminUsers.deactivateFailed, description: err.message });
      setConfirmDeactivate(null);
    },
  });

  const createMutation = useMutation({
    mutationFn: createUser,
    onSuccess: (newUser) => {
      queryClient.setQueryData<AdminUser[]>(["/api/admin/users"], (prev) =>
        [...(prev ?? []), newUser],
      );
      toast({ title: t.adminUsers.createSuccess });
      setShowCreate(false);
      setCreateForm(EMPTY_CREATE);
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: t.adminUsers.createFailed, description: err.message });
    },
  });

  const handleRoleChange = (userId: number, role: AssignableRole) => {
    setPendingRoles((prev) => ({ ...prev, [userId]: role }));
  };

  const handleRoleSave = (userId: number) => {
    const role = pendingRoles[userId];
    if (!role) return;
    roleMutation.mutate({ userId, role });
  };

  const handleRoleCancel = (userId: number) => {
    setPendingRoles((prev) => {
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  };

  const handleLevelChange = (userId: number, val: string) => {
    const levelId = val === "" ? null : Number(val);
    setPendingLevels((prev) => ({ ...prev, [userId]: levelId }));
  };

  const handleLevelSave = (userId: number) => {
    const levelId = pendingLevels[userId];
    levelMutation.mutate({ userId, employeeLevelId: levelId ?? null });
  };

  const handleLevelCancel = (userId: number) => {
    setPendingLevels((prev) => {
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  };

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
        <p className="text-base font-semibold">{t.adminUsers.noAccess}</p>
        <p className="text-sm text-muted-foreground">{t.adminUsers.adminOnly}</p>
        <Button variant="outline" onClick={() => setLocation("/dashboard")}>{t.common.back}</Button>
      </div>
    );
  }

  const roleOptions: AssignableRole[] = isSuperAdmin
    ? ["EMPLOYEE", "PRESIDENT", "FINANCE", "ADMIN", "SUPER_ADMIN"]
    : ["EMPLOYEE", "PRESIDENT", "FINANCE", "ADMIN"];

  return (
    <>
      <div className="space-y-5 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setLocation("/dashboard")}
              className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2">
                {t.adminUsers.title}
                {isSuperAdmin && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 border border-amber-500/30">
                    <ShieldCheck className="w-3 h-3" />
                    GOD MODE
                  </span>
                )}
              </h1>
              <p className="text-xs text-muted-foreground">{t.adminUsers.subtitle}</p>
            </div>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              className="gap-1.5 shrink-0"
              onClick={() => setShowCreate(true)}
            >
              <UserPlus className="w-4 h-4" />
              {t.adminUsers.createUser}
            </Button>
          )}
        </div>

        <Card>
          <CardContent className="p-4">
            {isLoading && (
              <p className="text-sm text-muted-foreground py-6 text-center">{t.common.loading}...</p>
            )}

            {!isLoading && isError && (
              <div data-testid="users-error" className="flex flex-col items-center justify-center py-10 gap-3 text-center">
                <p className="text-sm font-semibold text-destructive">{t.common.loadFailed}</p>
                <button
                  data-testid="users-retry-button"
                  onClick={() => refetch()}
                  className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
                >
                  {t.common.retry}
                </button>
              </div>
            )}

            {!isLoading && !isError && (!users || users.length === 0) && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Users className="w-10 h-10 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">{t.adminUsers.noUsers}</p>
              </div>
            )}

            {!isLoading && users && users.length > 0 && (
              <div className="space-y-2">
                <div className="hidden md:grid md:grid-cols-[auto_1fr_1fr_150px_150px_auto] gap-3 px-3 pb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide border-b border-border">
                  <span className="w-16">{t.adminUsers.colCode}</span>
                  <span>{t.adminUsers.colName}</span>
                  <span>{t.adminUsers.colEmail}</span>
                  <span>{t.adminUsers.colRole}</span>
                  <span>{t.adminUsers.colLevel}</span>
                  <span></span>
                </div>

                {users.map((user) => {
                  const isSelf = user.id === currentUser?.id;
                  const isDeactivated = user.status === "DEACTIVATED";
                  const pendingRole = pendingRoles[user.id];
                  const isRoleDirty = pendingRole !== undefined && pendingRole !== user.role;
                  const isRoleSaving = roleMutation.isPending && roleMutation.variables?.userId === user.id;

                  const hasPendingLevel = user.id in pendingLevels;
                  const pendingLevel = pendingLevels[user.id];
                  const isLevelDirty =
                    hasPendingLevel && pendingLevel !== (user.employeeLevelId ?? null);
                  const isLevelSaving = levelMutation.isPending && levelMutation.variables?.userId === user.id;

                  const isDeactivating = deactivateMutation.isPending && deactivateMutation.variables === user.id;
                  const isStatusSaving = statusMutation.isPending && statusMutation.variables?.userId === user.id;
                  const isBusy = isRoleSaving || isLevelSaving || isDeactivating || isStatusSaving;

                  const levelSelectValue = hasPendingLevel
                    ? String(pendingLevel ?? "")
                    : String(user.employeeLevelId ?? "");

                  return (
                    <div
                      key={user.id}
                      className={`grid grid-cols-1 md:grid-cols-[auto_1fr_1fr_150px_150px_auto] gap-2 md:gap-3 items-start p-3 rounded-xl border bg-card/50 ${isDeactivated ? "opacity-50 border-border/50" : "border-border"}`}
                    >
                      <span className="text-xs font-mono text-muted-foreground w-16 shrink-0 truncate pt-1">
                        {user.employeeCode ?? `#${user.id}`}
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0 pt-1">
                        <span className="text-sm font-medium truncate">
                          {user.gender && GENDER_TITLE[user.gender] ? (
                            <span className="text-muted-foreground font-normal">
                              {GENDER_TITLE[user.gender]}{" "}
                            </span>
                          ) : null}
                          {user.fullName}
                          {user.nickName ? (
                            <span className="text-muted-foreground font-normal"> ({user.nickName})</span>
                          ) : null}
                        </span>
                        {user.department === EXTERNAL_DEPT && (
                          <span
                            data-testid={`external-badge-${user.id}`}
                            className="inline-flex items-center gap-1 self-start text-[10px] font-semibold text-amber-600 bg-amber-500/10 border border-amber-500/30 rounded-full px-2 py-0.5"
                          >
                            <UserRound className="w-3 h-3" />
                            {t.adminUsers.externalBadge}
                          </span>
                        )}
                        {isDeactivated && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                            <BanIcon className="w-3 h-3" />
                            DEACTIVATED
                          </span>
                        )}
                        {!isDeactivated && (!user.status || user.status === "PENDING") && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-500">
                            <Clock className="w-3 h-3" />
                            PENDING
                          </span>
                        )}
                        {!isDeactivated && user.status === "ACTIVE" && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-500">
                            <CheckCircle2 className="w-3 h-3" />
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground truncate pt-1">
                        {user.email ?? "—"}
                      </span>

                      {/* Role column */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-muted-foreground md:hidden">{t.adminUsers.colRole}</label>
                        {isSelf || isDeactivated ? (
                          <span className="text-sm px-2 py-1 rounded border border-border bg-muted text-muted-foreground">
                            {ROLE_LABELS[user.role] ?? user.role}
                          </span>
                        ) : (
                          <>
                            <select
                              value={pendingRole ?? user.role}
                              onChange={(e) =>
                                handleRoleChange(user.id, e.target.value as AssignableRole)
                              }
                              disabled={isBusy}
                              className="text-sm bg-background border border-border rounded px-2 py-1 w-full focus:outline-none focus:ring-1 focus:ring-primary"
                            >
                              {roleOptions.map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_LABELS[r]}
                                </option>
                              ))}
                            </select>
                            {isRoleDirty && (
                              <div className="flex gap-1">
                                <button
                                  onClick={() => handleRoleSave(user.id)}
                                  disabled={isRoleSaving}
                                  className="text-xs px-2 py-0.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                                >
                                  {isRoleSaving ? "..." : t.common.save}
                                </button>
                                <button
                                  onClick={() => handleRoleCancel(user.id)}
                                  disabled={isRoleSaving}
                                  className="text-xs px-2 py-0.5 rounded border border-border hover:bg-muted text-muted-foreground"
                                >
                                  {t.common.cancel}
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* Level column */}
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] text-muted-foreground md:hidden">{t.adminUsers.colLevel}</label>
                        <select
                          value={levelSelectValue}
                          onChange={(e) => handleLevelChange(user.id, e.target.value)}
                          disabled={isBusy || isDeactivated}
                          className="text-sm bg-background border border-border rounded px-2 py-1 w-full focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                        >
                          <option value="">{t.adminUsers.noLevel}</option>
                          {(levels ?? []).map((lv) => (
                            <option key={lv.id} value={String(lv.id)}>
                              {lv.levelName}
                            </option>
                          ))}
                        </select>
                        {isLevelDirty && (
                          <div className="flex gap-1">
                            <button
                              onClick={() => handleLevelSave(user.id)}
                              disabled={isLevelSaving}
                              className="text-xs px-2 py-0.5 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                            >
                              {isLevelSaving ? "..." : t.common.save}
                            </button>
                            <button
                              onClick={() => handleLevelCancel(user.id)}
                              disabled={isLevelSaving}
                              className="text-xs px-2 py-0.5 rounded border border-border hover:bg-muted text-muted-foreground"
                            >
                              {t.common.cancel}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex gap-2 items-center justify-end pt-1">
                        {isSuperAdmin && (
                          <button
                            onClick={() => openEdit(user)}
                            disabled={isBusy}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors disabled:opacity-40"
                            title={t.adminUsers.editUserTitle}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {!isSelf && !isDeactivated && (!user.status || user.status === "PENDING") && (
                          <button
                            onClick={() => statusMutation.mutate({ userId: user.id, status: "ACTIVE" })}
                            disabled={isBusy}
                            className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 font-semibold hover:bg-emerald-500/25 transition-colors disabled:opacity-40"
                            title={t.adminUsers.approveUserTitle}
                          >
                            {isStatusSaving ? (
                              <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            {t.adminUsers.approve}
                          </button>
                        )}
                        {!isSelf && !isDeactivated && (
                          <button
                            onClick={() => setConfirmDeactivate(user)}
                            disabled={isBusy}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-40"
                            title={t.adminUsers.deactivateUserTitle}
                          >
                            {isDeactivating ? (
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

      {/* Deactivate confirmation dialog */}
      <AlertDialog open={confirmDeactivate !== null} onOpenChange={(open) => { if (!open) setConfirmDeactivate(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.adminUsers.confirmDeactivateTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.adminUsers.deactivatePrompt}{" "}
              <span className="font-semibold text-foreground">{confirmDeactivate?.fullName}</span>
              {t.adminUsers.deactivateSuffix}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deactivateMutation.isPending}>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDeactivate && deactivateMutation.mutate(confirmDeactivate.id)}
              disabled={deactivateMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deactivateMutation.isPending ? t.adminUsers.deactivating : t.adminUsers.deactivate}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create user dialog (ADMIN / SUPER_ADMIN) */}
      <Dialog open={showCreate} onOpenChange={(open) => { if (!open) { setShowCreate(false); setCreateForm(EMPTY_CREATE); setShowPassword(false); } }}>
        <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="w-4 h-4" />
              {t.adminUsers.createTitle}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.emailLabel}</label>
              <input
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder="user@company.com"
                autoComplete="off"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t.adminUsers.passwordLabel} <span className="text-[10px] font-normal normal-case text-muted-foreground">{t.adminUsers.passwordHint}</span>
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={createForm.password}
                  onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 pr-9 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder={t.adminUsers.passwordPlaceholder}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.prefixLabel}</label>
              <select
                value={createForm.gender}
                onChange={(e) => setCreateForm((f) => ({ ...f, gender: e.target.value as Gender }))}
                className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {(["UNSPECIFIED", "MALE", "FEMALE"] as Gender[]).map((g) => (
                  <option key={g} value={g}>{GENDER_LABELS[g]}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.firstNameLabel}</label>
                <input
                  type="text"
                  value={createForm.firstName}
                  onChange={(e) => setCreateForm((f) => ({ ...f, firstName: e.target.value }))}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder={t.adminUsers.firstNamePlaceholder}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.lastNameLabel}</label>
                <input
                  type="text"
                  value={createForm.lastName}
                  onChange={(e) => setCreateForm((f) => ({ ...f, lastName: e.target.value }))}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder={t.adminUsers.lastNamePlaceholder}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.nickNameLabel}</label>
              <input
                type="text"
                value={createForm.nickName}
                onChange={(e) => setCreateForm((f) => ({ ...f, nickName: e.target.value }))}
                className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder={t.adminUsers.nickNamePlaceholder}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.roleLabel}</label>
              <select
                value={createForm.role}
                onChange={(e) => setCreateForm((f) => ({ ...f, role: e.target.value as AssignableRole }))}
                className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {roleOptions.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.deptLabel}</label>
              <select
                value={createForm.department}
                onChange={(e) => {
                  const dept = e.target.value;
                  setCreateForm((f) => ({
                    ...f,
                    department: dept,
                    employeeLevelId: dept === EXTERNAL_DEPT ? null : f.employeeLevelId,
                  }));
                }}
                className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">{t.adminUsers.selectDept}</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
                <option value={EXTERNAL_DEPT}>{t.adminUsers.externalDept}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.levelLabel}</label>
              <select
                value={createForm.department === EXTERNAL_DEPT ? "" : (createForm.employeeLevelId == null ? "" : String(createForm.employeeLevelId))}
                onChange={(e) => setCreateForm((f) => ({ ...f, employeeLevelId: e.target.value === "" ? null : Number(e.target.value) }))}
                disabled={createForm.department === EXTERNAL_DEPT}
                className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <option value="">{createForm.department === EXTERNAL_DEPT ? t.adminUsers.noLevelExternal : t.adminUsers.noLevel}</option>
                {(levels ?? []).map((lv) => (
                  <option key={lv.id} value={String(lv.id)}>{lv.levelName}</option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-muted-foreground pt-1">
              {t.adminUsers.createInfo}
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setShowCreate(false); setCreateForm(EMPTY_CREATE); setShowPassword(false); }}
              disabled={createMutation.isPending}
            >
              <X className="w-3.5 h-3.5 mr-1" />
              {t.common.cancel}
            </Button>
            <Button
              size="sm"
              disabled={
                createMutation.isPending ||
                !createForm.firstName.trim() ||
                !createForm.email.trim() ||
                createForm.password.length < 8
              }
              onClick={() =>
                createMutation.mutate({
                  ...createForm,
                  fullName: `${createForm.firstName.trim()} ${createForm.lastName.trim()}`.trim(),
                })
              }
            >
              {createMutation.isPending ? t.adminUsers.creating : t.adminUsers.createUser}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit user dialog (SUPER_ADMIN only) */}
      <Dialog open={editUser !== null} onOpenChange={(open) => { if (!open) closeEdit(); }}>
        <DialogContent className="max-w-sm max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="w-4 h-4" />
              {t.adminUsers.editUserTitle}
            </DialogTitle>
          </DialogHeader>
          {editForm && (
            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.prefixLabel}</label>
                <select
                  value={editForm.gender}
                  onChange={(e) => setEditForm((f) => f && { ...f, gender: e.target.value as Gender })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {(["UNSPECIFIED", "MALE", "FEMALE"] as Gender[]).map((g) => (
                    <option key={g} value={g}>{GENDER_LABELS[g]}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.firstNamePlaceholder}</label>
                  <input
                    type="text"
                    value={editForm.firstName ?? ""}
                    onChange={(e) =>
                      setEditForm((f) => {
                        if (!f) return f;
                        const firstName = e.target.value;
                        return {
                          ...f,
                          firstName,
                          fullName: `${firstName.trim()} ${(f.lastName ?? "").trim()}`.trim() || f.fullName,
                        };
                      })
                    }
                    className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                    placeholder={t.adminUsers.firstNamePlaceholder}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.lastNameLabel}</label>
                  <input
                    type="text"
                    value={editForm.lastName ?? ""}
                    onChange={(e) =>
                      setEditForm((f) => {
                        if (!f) return f;
                        const lastName = e.target.value;
                        return {
                          ...f,
                          lastName,
                          fullName: `${(f.firstName ?? "").trim()} ${lastName.trim()}`.trim() || f.fullName,
                        };
                      })
                    }
                    className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                    placeholder={t.adminUsers.lastNamePlaceholder}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.nickNameLabel}</label>
                <input
                  type="text"
                  value={editForm.nickName ?? ""}
                  onChange={(e) => setEditForm((f) => f && { ...f, nickName: e.target.value === "" ? null : e.target.value })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder={t.adminUsers.nickNamePlaceholder}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.fullNameLabel}</label>
                <input
                  type="text"
                  value={editForm.fullName}
                  onChange={(e) => setEditForm((f) => f && { ...f, fullName: e.target.value })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder={t.adminUsers.fullNamePlaceholder}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.emailLabel}</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm((f) => f && { ...f, email: e.target.value })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder="user@example.com"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.roleLabel}</label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm((f) => f && { ...f, role: e.target.value as AssignableRole })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {roleOptions.map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.levelLabel}</label>
                <select
                  value={editForm.department === EXTERNAL_DEPT ? "" : (editForm.employeeLevelId == null ? "" : String(editForm.employeeLevelId))}
                  onChange={(e) => setEditForm((f) => f && { ...f, employeeLevelId: e.target.value === "" ? null : Number(e.target.value) })}
                  disabled={editForm.department === EXTERNAL_DEPT}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="">{editForm.department === EXTERNAL_DEPT ? t.adminUsers.noLevelExternal : t.adminUsers.noLevel}</option>
                  {(levels ?? []).map((lv) => (
                    <option key={lv.id} value={String(lv.id)}>{lv.levelName}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.deptLabel}</label>
                <select
                  value={editForm.department ?? ""}
                  onChange={(e) => {
                    const dept = e.target.value;
                    setEditForm((f) => f && {
                      ...f,
                      department: dept === "" ? null : dept,
                      employeeLevelId: dept === EXTERNAL_DEPT ? null : f.employeeLevelId,
                    });
                  }}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">{t.adminUsers.selectDept}</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                  <option value={EXTERNAL_DEPT}>{t.adminUsers.externalDept}</option>
                  {editForm.department != null &&
                    editForm.department !== "" &&
                    editForm.department !== EXTERNAL_DEPT &&
                    !DEPARTMENTS.some((d) => d.value === editForm.department) && (
                      <option value={editForm.department}>{editForm.department}</option>
                    )}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.positionLabel}</label>
                <input
                  type="text"
                  value={editForm.position ?? ""}
                  onChange={(e) => setEditForm((f) => f && { ...f, position: e.target.value === "" ? null : e.target.value })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                  placeholder={t.adminUsers.positionPlaceholder}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.adminUsers.statusLabel}</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm((f) => f && { ...f, status: e.target.value as "PENDING" | "ACTIVE" | "DEACTIVATED" })}
                  className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="PENDING">PENDING</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DEACTIVATED">DEACTIVATED</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Clerk User ID</label>
                <input
                  type="text"
                  value={editUser?.clerkUserId ?? "—"}
                  readOnly
                  disabled
                  className="w-full text-sm bg-muted border border-border rounded-lg px-3 py-2 text-muted-foreground font-mono cursor-not-allowed"
                />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={closeEdit}
              disabled={editMutation.isPending}
            >
              <X className="w-3.5 h-3.5 mr-1" />
              {t.common.cancel}
            </Button>
            <Button
              size="sm"
              disabled={
                editMutation.isPending ||
                !editForm ||
                !editForm.fullName.trim() ||
                !editForm.email.trim()
              }
              onClick={() => {
                if (editUser && editForm) {
                  editMutation.mutate({
                    userId: editUser.id,
                    body: {
                      ...editForm,
                      fullName: editForm.fullName.trim(),
                      email: editForm.email.trim(),
                    },
                  });
                }
              }}
            >
              {editMutation.isPending ? `${t.common.saving}...` : t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
