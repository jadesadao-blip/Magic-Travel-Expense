import { useEffect, useRef, useState } from "react";
import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  useRequestUploadUrl,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Loader2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import UserAvatar from "@/components/UserAvatar";

interface ExternalProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Lightweight profile editor for external users: change the display name and
 * upload an avatar photo. Mirrors the avatar upload flow in settings.tsx
 * (request signed URL → PUT file → finalize) but without the crop step.
 */
export default function ExternalProfileModal({ open, onOpenChange }: ExternalProfileModalProps) {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: user } = useGetCurrentUser();
  const requestUpload = useRequestUploadUrl();
  const updateMutation = useUpdateCurrentUser();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);

  useEffect(() => {
    if (open && user) {
      setFullName(user.fullName ?? "");
      setAvatarPreview(null);
    }
  }, [open, user]);

  async function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({ variant: "destructive", title: t.external.uploadFail });
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setAvatarPreview(previewUrl);
    setAvatarUploading(true);
    try {
      const { uploadURL, objectPath } = await requestUpload.mutateAsync({
        data: { name: file.name, size: file.size, contentType: file.type },
      });
      await fetch(uploadURL, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      const finalizeRes = await fetch("/api/me/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objectPath }),
      });
      if (!finalizeRes.ok) throw new Error("Avatar finalize failed");
      await qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
      toast({ title: t.external.profileSaveSuccess });
    } catch {
      setAvatarPreview(null);
      toast({ variant: "destructive", title: t.external.uploadFail });
    } finally {
      setAvatarUploading(false);
    }
  }

  async function handleSave() {
    const name = fullName.trim();
    if (!name) {
      toast({ variant: "destructive", title: t.external.profileNameRequired });
      return;
    }
    try {
      await updateMutation.mutateAsync({ data: { fullName: name } });
      await qc.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
      toast({ title: t.external.profileSaveSuccess });
      onOpenChange(false);
    } catch {
      toast({ variant: "destructive", title: t.external.profileSaveFail });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.external.profileTitle}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 py-2">
          <div className="relative">
            <UserAvatar
              userId={user?.id}
              name={fullName || user?.fullName || "?"}
              hasAvatar={!!user?.avatarUrl}
              src={avatarPreview}
              size={88}
              data-testid="external-profile-avatar"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={avatarUploading}
              data-testid="button-external-avatar-upload"
              className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform active:scale-95 disabled:opacity-60"
              aria-label={t.external.changePhoto}
            >
              {avatarUploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarSelect}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="external-display-name">{t.external.displayNameLabel}</Label>
          <Input
            id="external-display-name"
            data-testid="input-external-display-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t.external.cancel}
          </Button>
          <Button
            onClick={handleSave}
            disabled={updateMutation.isPending}
            data-testid="button-save-external-profile"
          >
            {updateMutation.isPending ? t.external.saving : t.external.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
