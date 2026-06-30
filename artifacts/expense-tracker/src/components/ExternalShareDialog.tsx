import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListExternalShares,
  useAddExternalShare,
  useUpdateExternalShare,
  useRemoveExternalShare,
  useSearchUsers,
  getSearchUsersQueryKey,
  getListExternalSharesQueryKey,
  type ExternalShare,
  type SearchedUser,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { Search, Trash2, Eye, Pencil, Crown, X } from "lucide-react";

type SharePermission = "EDIT" | "VIEW";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || parts[0] === "") return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function PermissionToggle({
  value,
  onChange,
  disabled,
}: {
  value: SharePermission;
  onChange: (v: SharePermission) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("VIEW")}
        className={`px-2.5 py-1.5 flex items-center gap-1 transition-colors disabled:opacity-50 ${
          value === "VIEW"
            ? "bg-primary text-primary-foreground"
            : "bg-card hover:bg-muted text-muted-foreground"
        }`}
      >
        <Eye className="h-3 w-3" />
        {t.external.view}
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange("EDIT")}
        className={`px-2.5 py-1.5 flex items-center gap-1 transition-colors disabled:opacity-50 ${
          value === "EDIT"
            ? "bg-primary text-primary-foreground"
            : "bg-card hover:bg-muted text-muted-foreground"
        }`}
      >
        <Pencil className="h-3 w-3" />
        {t.external.edit}
      </button>
    </div>
  );
}

export default function ExternalShareDialog({
  tripId,
  open,
  onOpenChange,
}: {
  tripId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();

  const { data: shares, isLoading } = useListExternalShares(tripId, {
    query: {
      queryKey: getListExternalSharesQueryKey(tripId),
      enabled: open && tripId > 0,
    },
  });

  const [search, setSearch] = useState("");
  const [addPermission, setAddPermission] = useState<SharePermission>("VIEW");
  const { data: results } = useSearchUsers(search.trim(), {
    query: {
      queryKey: getSearchUsersQueryKey(search.trim()),
      enabled: open && search.trim().length > 0,
    },
  });

  const addShare = useAddExternalShare();
  const updateShare = useUpdateExternalShare();
  const removeShare = useRemoveExternalShare();

  async function refresh() {
    await qc.invalidateQueries({
      queryKey: getListExternalSharesQueryKey(tripId),
    });
  }

  const sharedUserIds = new Set((shares ?? []).map((s) => s.userId));

  async function handleAdd(user: SearchedUser) {
    try {
      await addShare.mutateAsync({
        tripId,
        data: { userId: user.id, permission: addPermission },
      });
      setSearch("");
      await refresh();
      toast({ title: t.external.addUserSuccess });
    } catch {
      toast({ variant: "destructive", title: t.external.addUserFail });
    }
  }

  async function handleChange(share: ExternalShare, permission: SharePermission) {
    if (share.permission === permission) return;
    try {
      await updateShare.mutateAsync({
        tripId,
        userId: share.userId,
        data: { permission },
      });
      await refresh();
    } catch {
      toast({ variant: "destructive", title: t.external.changePermFail });
    }
  }

  async function handleRemove(share: ExternalShare) {
    if (!globalThis.confirm(t.external.removeUserConfirm(share.userName))) return;
    try {
      await removeShare.mutateAsync({ tripId, userId: share.userId });
      await refresh();
      toast({ title: t.external.removeUserSuccess });
    } catch {
      toast({ variant: "destructive", title: t.external.removeUserFail });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-share">
        <DialogHeader>
          <DialogTitle>{t.external.shareTitle}</DialogTitle>
          <p className="text-xs text-muted-foreground pt-1">
            {t.external.shareHint}
          </p>
        </DialogHeader>

        {/* People search + add */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                data-testid="input-share-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.external.searchPlaceholder}
                className="pl-8 h-9"
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <PermissionToggle value={addPermission} onChange={setAddPermission} />
          </div>

          {search.trim().length > 0 && (
            <div
              className="rounded-lg border border-border divide-y divide-border max-h-48 overflow-y-auto"
              data-testid="list-share-results"
            >
              {(results ?? []).filter((u) => !sharedUserIds.has(u.id)).length ===
              0 ? (
                <p className="text-xs text-muted-foreground px-3 py-3 text-center">
                  {t.external.noUsersFound}
                </p>
              ) : (
                (results ?? [])
                  .filter((u) => !sharedUserIds.has(u.id))
                  .map((u) => (
                    <button
                      key={u.id}
                      data-testid={`result-user-${u.id}`}
                      onClick={() => handleAdd(u)}
                      disabled={addShare.isPending}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-muted transition-colors disabled:opacity-50"
                    >
                      <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold shrink-0">
                        {initials(u.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{u.name}</p>
                        {(u.email || u.department) && (
                          <p className="text-[11px] text-muted-foreground truncate">
                            {u.email ?? u.department}
                          </p>
                        )}
                      </div>
                    </button>
                  ))
              )}
            </div>
          )}
        </div>

        {/* Current shares */}
        <div className="space-y-1.5 pt-1">
          <p className="text-xs font-medium text-muted-foreground">
            {t.external.peopleWithAccess}
          </p>
          {isLoading ? (
            <p className="text-xs text-muted-foreground py-2">{t.external.loading}</p>
          ) : (
            <div className="space-y-1.5" data-testid="list-shares">
              {(shares ?? []).map((s) => (
                <div
                  key={s.userId}
                  data-testid={`share-row-${s.userId}`}
                  className="flex items-center gap-2.5 rounded-lg border border-border px-2.5 py-2"
                >
                  <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold shrink-0">
                    {initials(s.userName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{s.userName}</p>
                    {(s.email || s.department) && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {s.email ?? s.department}
                      </p>
                    )}
                  </div>
                  {s.isOwner ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground px-2 py-1">
                      <Crown className="h-3.5 w-3.5" />
                      {t.external.owner}
                    </span>
                  ) : (
                    <>
                      <PermissionToggle
                        value={s.permission === "EDIT" ? "EDIT" : "VIEW"}
                        onChange={(v) => handleChange(s, v)}
                        disabled={updateShare.isPending}
                      />
                      <button
                        onClick={() => handleRemove(s)}
                        data-testid={`button-remove-share-${s.userId}`}
                        disabled={removeShare.isPending}
                        className="h-7 w-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
