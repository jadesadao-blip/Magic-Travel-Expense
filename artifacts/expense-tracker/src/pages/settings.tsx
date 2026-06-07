import React, { useState } from "react";
import { useUser } from "@clerk/clerk-react";
import { useGetCurrentUser, useUpdateCurrentUser, getGetCurrentUserQueryKey, type CurrentUser } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { useClerk } from "@clerk/clerk-react";
import { LogOut, Pencil, X, Save, User, BadgeCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useQueryClient } from "@tanstack/react-query";

const ROLE_LABELS: Record<string, { label: string; color: string }> = {
  EMPLOYEE: { label: "ພະນັກງານ", color: "secondary" },
  MANAGER: { label: "ຜູ້ຈັດການ", color: "default" },
  FINANCE: { label: "ການເງິນ", color: "default" },
};

function getInitials(name: string) {
  return name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function ProfileField({ label, value, editing, onChange, placeholder, readOnly }: {
  label: string;
  value: string;
  editing: boolean;
  onChange?: (v: string) => void;
  placeholder?: string;
  readOnly?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {editing && !readOnly ? (
        <Input
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          placeholder={placeholder}
          className="h-9"
        />
      ) : (
        <div className={`h-9 px-3 flex items-center rounded-md border text-sm ${readOnly ? "bg-muted/50 text-muted-foreground" : "bg-muted/30"}`}>
          {value || <span className="text-muted-foreground/50 italic text-xs">{placeholder || "—"}</span>}
        </div>
      )}
    </div>
  );
}

export default function Settings() {
  const { data: user, isLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  const { user: clerkUser } = useUser();
  const { signOut } = useClerk();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("");
  const [position, setPosition] = useState("");

  const updateMutation = useUpdateCurrentUser({
    mutation: {
      onSuccess: (updated) => {
        queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
        toast({ title: "ບັນທຶກສຳເລັດ", description: "ຂໍ້ມູນໂປຣໄຟລ໌ຖືກອັບເດດແລ້ວ." });
        setEditing(false);
      },
      onError: () => {
        toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດອັບເດດຂໍ້ມູນໄດ້." });
      },
    },
  });

  function startEditing(u: CurrentUser) {
    setFullName(u.fullName ?? "");
    setDepartment(u.department ?? "");
    setPosition(u.position ?? "");
    setEditing(true);
  }

  function cancelEditing(u: CurrentUser) {
    setFullName(u.fullName ?? "");
    setDepartment(u.department ?? "");
    setPosition(u.position ?? "");
    setEditing(false);
  }

  if (isLoading) {
    return (
      <div className="space-y-6 max-w-lg">
        <div className="flex items-center gap-4">
          <Skeleton className="w-20 h-20 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-28" />
          </div>
        </div>
        <Skeleton className="h-60 rounded-2xl" />
      </div>
    );
  }

  if (!user) return null;

  const roleInfo = ROLE_LABELS[user.role] ?? ROLE_LABELS["EMPLOYEE"];
  const avatarUrl = clerkUser?.imageUrl;
  const initials = getInitials(user.fullName || "U");

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10 max-w-lg">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">ໂປຣໄຟລ໌ຂອງຂ້ອຍ</h1>
        <p className="text-sm text-muted-foreground mt-1">ຂໍ້ມູນສ່ວນຕົວ ແລະ ຕຳແໜ່ງງານ</p>
      </div>

      <div className="flex items-center gap-4">
        <div className="relative shrink-0">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={user.fullName}
              className="w-20 h-20 rounded-full object-cover border-2 border-border shadow-sm"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-primary/10 border-2 border-border flex items-center justify-center shadow-sm">
              <span className="text-xl font-bold text-primary">{initials}</span>
            </div>
          )}
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-background border border-border flex items-center justify-center">
            <User className="w-3 h-3 text-muted-foreground" />
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold truncate">{user.fullName}</h2>
            <Badge variant={roleInfo.color as "default" | "secondary"} className="text-xs">
              {roleInfo.label}
            </Badge>
          </div>
          {user.email && (
            <p className="text-sm text-muted-foreground mt-0.5 truncate">{user.email}</p>
          )}
          {user.position && (
            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
              <BadgeCheck className="w-3 h-3" />
              {user.position}
              {user.department && ` · ${user.department}`}
            </p>
          )}
        </div>
      </div>

      <div className="rounded-2xl border bg-card shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/20">
          <span className="text-sm font-semibold">ຂໍ້ມູນໂປຣໄຟລ໌</span>
          {!editing ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => startEditing(user)}
            >
              <Pencil className="w-3.5 h-3.5" />
              ແກ້ໄຂ
            </Button>
          ) : (
            <div className="flex gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1 text-xs"
                onClick={() => cancelEditing(user)}
                disabled={updateMutation.isPending}
              >
                <X className="w-3.5 h-3.5" />
                ຍົກເລີກ
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1 text-xs"
                onClick={() =>
                  updateMutation.mutate({
                    data: {
                      fullName: fullName.trim() || user.fullName,
                      department: department.trim(),
                      position: position.trim(),
                    },
                  })
                }
                disabled={updateMutation.isPending || !fullName.trim()}
              >
                <Save className="w-3.5 h-3.5" />
                {updateMutation.isPending ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກ"}
              </Button>
            </div>
          )}
        </div>

        <div className="p-4 space-y-4">
          <ProfileField
            label="ຊື່ ແລະ ນາມສະກຸນ *"
            value={editing ? fullName : (user.fullName ?? "")}
            editing={editing}
            onChange={setFullName}
            placeholder="ຊື່ເຕັມ"
          />

          <ProfileField
            label="ລະຫັດພະນັກງານ"
            value={user.employeeCode ?? ""}
            editing={editing}
            readOnly
            placeholder="ກຳນົດໂດຍຜູ້ດູແລລະບົບ"
          />

          <div className="grid grid-cols-2 gap-3">
            <ProfileField
              label="ພະແນກ"
              value={editing ? department : (user.department ?? "")}
              editing={editing}
              onChange={setDepartment}
              placeholder="ເຊັ່ນ: ໄອທີ, ການຕະຫຼາດ"
            />
            <ProfileField
              label="ຕຳແໜ່ງ"
              value={editing ? position : (user.position ?? "")}
              editing={editing}
              onChange={setPosition}
              placeholder="ເຊັ່ນ: ວິສະວະກອນ"
            />
          </div>

          {!editing && (
            <p className="text-xs text-muted-foreground text-center pt-1">
              ກົດ "ແກ້ໄຂ" ເພື່ອປ່ຽນແປງຂໍ້ມູນ
            </p>
          )}
        </div>
      </div>

      <div className="rounded-2xl border bg-card shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b bg-muted/20">
          <span className="text-sm font-semibold">ບັນຊີ</span>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">ສິດທິການເຂົ້າເຖິງ</p>
              <p className="text-xs text-muted-foreground mt-0.5">ກຳນົດໂດຍຜູ້ດູແລລະບົບ</p>
            </div>
            <Badge variant={roleInfo.color as "default" | "secondary"}>
              {roleInfo.label}
            </Badge>
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">ອອກຈາກລະບົບ</p>
              <p className="text-xs text-muted-foreground mt-0.5">ສິ້ນສຸດ session ປະຈຸບັນ</p>
            </div>
            <Button
              variant="destructive"
              size="sm"
              className="gap-1.5"
              onClick={() => signOut()}
            >
              <LogOut className="w-4 h-4" />
              ອອກ
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
