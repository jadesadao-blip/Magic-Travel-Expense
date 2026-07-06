import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { UserCircle2, AlertTriangle } from "lucide-react";
import { useI18n } from "@/i18n";

/**
 * One-time, non-dismissable prompt shown when a user was auto-provisioned
 * without a real name (needsProfileUpdate flag). Collects first/last name,
 * saves them as the full name, and the backend clears the flag on save.
 */
export default function ProfileSetupGate() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const { data: user } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  const updateMutation = useUpdateCurrentUser();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [hasError, setHasError] = useState(false);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  if (!user || !user.needsProfileUpdate) {
    return null;
  }

  const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
  const canSave = firstName.trim().length > 0 && lastName.trim().length > 0;

  const handleSave = async () => {
    if (!canSave) return;
    setHasError(false);
    setErrorDetail(null);
    try {
      const updated = await updateMutation.mutateAsync({ data: { fullName } });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      toast({ title: t.pages.profileSetup.saveSuccess });
    } catch (err) {
      const detail = err instanceof Error ? err.message : null;
      setHasError(true);
      setErrorDetail(detail);
      toast({
        variant: "destructive",
        title: t.pages.profileSetup.saveFailed,
        description: detail ?? undefined,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-background p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="flex flex-col items-center text-center gap-2 mb-5">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
            <UserCircle2 className="w-6 h-6 text-primary" />
          </div>
          <h2 className="text-lg font-bold">{t.pages.profileSetup.title}</h2>
          <p className="text-xs text-muted-foreground">
            {t.pages.profileSetup.subtitle}
          </p>
        </div>
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              {t.pages.profileSetup.firstNameLabel} *
            </label>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
              placeholder={t.pages.profileSetup.firstNameLabel}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              {t.pages.profileSetup.lastNameLabel} *
            </label>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full text-sm bg-background border border-border rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary"
              placeholder={t.pages.profileSetup.lastNameLabel}
            />
          </div>
        </div>
        {hasError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-left"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-destructive">
                {t.pages.profileSetup.saveErrorHint}
              </p>
              {errorDetail && (
                <p className="text-xs text-destructive/80 break-words">
                  {errorDetail}
                </p>
              )}
            </div>
          </div>
        )}
        <Button
          className="w-full mt-5"
          disabled={!canSave || updateMutation.isPending}
          onClick={handleSave}
        >
          {updateMutation.isPending
            ? `${t.common.saving}...`
            : hasError
              ? t.common.retry
              : t.common.save}
        </Button>
      </div>
    </div>
  );
}
