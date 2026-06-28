import React, { useState, useRef, useEffect } from "react";
import { useUser } from "@clerk/react";
import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  useRequestUploadUrl,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { useClerk } from "@clerk/react";
import {
  LogOut,
  Camera,
  Save,
  User,
  BadgeCheck,
  Eye,
  EyeOff,
  Lock,
  Globe,
  Shield,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "@/i18n";
import type { Locale } from "@/i18n";

const ROLE_COLORS: Record<string, string> = {
  EMPLOYEE: "secondary",
  PRESIDENT: "default",
  FINANCE: "default",
  ADMIN: "default",
};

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

const LANGUAGES: { value: "lo" | "en" }[] = [
  { value: "lo" },
  { value: "en" },
];

const HONORIFICS = new Set(["mr", "mrs", "ms", "miss", "dr", "prof", "asst", "assoc"]);

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/);
  const meaningful = (parts.length > 1 && HONORIFICS.has(parts[0].replace(/\.$/, "").toLowerCase()))
    ? parts.slice(1)
    : parts;
  return meaningful
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function SectionCard({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b bg-muted/20">
        <span className="text-muted-foreground">{icon}</span>
        <span className="text-sm font-semibold">{title}</span>
      </div>
      <div className="p-4 space-y-4">{children}</div>
    </div>
  );
}

function PasswordInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <div className="relative">
        <Input
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="h-9 pr-9"
          autoComplete="new-password"
        />
        <button
          type="button"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
          onClick={() => setShow((s) => !s)}
          tabIndex={-1}
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}

export default function Settings() {
  const { data: user, isLoading, isError, isFetching, refetch } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  const { user: clerkUser } = useUser();
  const { signOut } = useClerk();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const [cropScale, setCropScale] = useState(1);
  const [cropNatural, setCropNatural] = useState({ w: 1, h: 1 });
  const [cropFileRef, setCropFileRef] = useState<File | null>(null);
  const cropDragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("");
  const [gender, setGender] = useState<"MALE" | "FEMALE" | "UNSPECIFIED">("UNSPECIFIED");
  const [profileSaving, setProfileSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [language, setLanguage] = useState("lo");
  const [langSaving, setLangSaving] = useState(false);
  const { t, setLang } = useI18n();

  const requestUpload = useRequestUploadUrl();
  const updateMutation = useUpdateCurrentUser();

  useEffect(() => {
    if (user) {
      setFullName(user.fullName ?? "");
      setPhone(user.phone ?? "");
      setDepartment(user.department ?? "");
      setLanguage(user.languagePreference ?? "lo");
      setGender((user.gender ?? "UNSPECIFIED") as "MALE" | "FEMALE" | "UNSPECIFIED");
    }
  }, [user]);

  const CROP_D = 280;

  function getCropDisplaySize(natW: number, natH: number, scale: number) {
    const aspect = natW / natH;
    let dw: number, dh: number;
    if (aspect >= 1) { dh = CROP_D; dw = dh * aspect; }
    else { dw = CROP_D; dh = dw / aspect; }
    dw *= scale; dh *= scale;
    const cover = Math.max(CROP_D / dw, CROP_D / dh);
    if (cover > 1) { dw *= cover; dh *= cover; }
    return { dw, dh };
  }

  function clampCropOffset(ox: number, oy: number, dw: number, dh: number) {
    const mx = Math.max(0, (dw - CROP_D) / 2);
    const my = Math.max(0, (dh - CROP_D) / 2);
    return { x: Math.max(-mx, Math.min(mx, ox)), y: Math.max(-my, Math.min(my, oy)) };
  }

  const avatarSrc = avatarPreview
    ? avatarPreview
    : user?.avatarUrl
    ? `/api/me/avatar`
    : clerkUser?.imageUrl ?? null;

  async function uploadAvatarFile(file: File, previewUrl: string) {
    setAvatarPreview(previewUrl);
    setAvatarUploading(true);
    try {
      const { uploadURL, objectPath } = await requestUpload.mutateAsync({
        data: { name: file.name, size: file.size, contentType: file.type },
      });
      await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      const finalizeRes = await fetch("/api/me/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objectPath }),
      });
      if (!finalizeRes.ok) throw new Error("Avatar finalize failed");
      const updated = await finalizeRes.json();
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      toast({ title: t.settings.toast.uploadOk, description: t.settings.toast.uploadOkDesc });
    } catch {
      setAvatarPreview(null);
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.uploadFail });
    } finally {
      setAvatarUploading(false);
    }
  }

  function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.selectImage });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.imageTooLarge });
      return;
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setCropNatural({ w: img.naturalWidth, h: img.naturalHeight });
      setCropSrc(url);
      setCropFileRef(file);
      setCropOffset({ x: 0, y: 0 });
      setCropScale(1);
      setCropModalOpen(true);
    };
    img.src = url;
  }

  function handleCropDragStart(e: React.MouseEvent) {
    cropDragRef.current = { sx: e.clientX, sy: e.clientY, ox: cropOffset.x, oy: cropOffset.y };
  }

  function handleCropDragMove(e: React.MouseEvent) {
    if (!cropDragRef.current) return;
    const { dw, dh } = getCropDisplaySize(cropNatural.w, cropNatural.h, cropScale);
    const ox = cropDragRef.current.ox + (e.clientX - cropDragRef.current.sx);
    const oy = cropDragRef.current.oy + (e.clientY - cropDragRef.current.sy);
    setCropOffset(clampCropOffset(ox, oy, dw, dh));
  }

  function handleCropTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    cropDragRef.current = { sx: t.clientX, sy: t.clientY, ox: cropOffset.x, oy: cropOffset.y };
  }

  function handleCropTouchMove(e: React.TouchEvent) {
    if (!cropDragRef.current) return;
    e.preventDefault();
    const t = e.touches[0];
    const { dw, dh } = getCropDisplaySize(cropNatural.w, cropNatural.h, cropScale);
    const ox = cropDragRef.current.ox + (t.clientX - cropDragRef.current.sx);
    const oy = cropDragRef.current.oy + (t.clientY - cropDragRef.current.sy);
    setCropOffset(clampCropOffset(ox, oy, dw, dh));
  }

  function handleCropDragEnd() {
    cropDragRef.current = null;
  }

  function closeCropModal() {
    setCropModalOpen(false);
    if (cropSrc) { URL.revokeObjectURL(cropSrc); setCropSrc(null); }
    setCropFileRef(null);
  }

  async function handleCropConfirm() {
    if (!cropSrc || !cropFileRef) return;
    const img = new Image();
    img.src = cropSrc;
    await new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); });
    const OUT = 400;
    const canvas = document.createElement("canvas");
    canvas.width = OUT; canvas.height = OUT;
    const ctx = canvas.getContext("2d")!;
    ctx.beginPath();
    ctx.arc(OUT / 2, OUT / 2, OUT / 2, 0, Math.PI * 2);
    ctx.clip();
    const { dw, dh } = getCropDisplaySize(cropNatural.w, cropNatural.h, cropScale);
    const ratio = OUT / CROP_D;
    ctx.drawImage(img, ((CROP_D - dw) / 2 + cropOffset.x) * ratio, ((CROP_D - dh) / 2 + cropOffset.y) * ratio, dw * ratio, dh * ratio);
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const previewUrl = URL.createObjectURL(blob);
      const croppedFile = new File([blob], "avatar.jpg", { type: "image/jpeg" });
      closeCropModal();
      await uploadAvatarFile(croppedFile, previewUrl);
    }, "image/jpeg", 0.92);
  }

  async function saveProfile() {
    if (!fullName.trim()) {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.enterName });
      return;
    }
    setProfileSaving(true);
    try {
      const updated = await updateMutation.mutateAsync({
        data: {
          fullName: fullName.trim(),
          phone: phone.trim(),
          department: department,
          gender: gender,
        },
      });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      toast({ title: t.settings.toast.saveOk, description: t.settings.toast.profileUpdated });
    } catch {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.saveFail });
    } finally {
      setProfileSaving(false);
    }
  }

  async function changePassword() {
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.fillAllFields });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.passwordMismatch });
      return;
    }
    if (newPassword.length < 8) {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.passwordTooShort });
      return;
    }
    setPasswordSaving(true);
    try {
      await clerkUser?.updatePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({ title: t.settings.toast.passwordChanged });
    } catch (err: unknown) {
      const msg =
        (err as { errors?: Array<{ message?: string }> })?.errors?.[0]?.message ??
        t.settings.toast.wrongCurrentPassword;
      toast({ variant: "destructive", title: t.settings.toast.error, description: msg });
    } finally {
      setPasswordSaving(false);
    }
  }

  async function saveLanguage(val: string) {
    setLanguage(val);
    if (val === "lo" || val === "en") setLang(val as Locale);
    setLangSaving(true);
    try {
      const updated = await updateMutation.mutateAsync({
        data: { languagePreference: val },
      });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      toast({ title: t.settings.toast.saveOk, description: t.settings.toast.languageUpdated });
    } catch {
      toast({ variant: "destructive", title: t.settings.toast.error, description: t.settings.toast.saveFail });
    } finally {
      setLangSaving(false);
    }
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

  if (isError) {
    return (
      <div data-testid="settings-error" className="flex flex-col items-center justify-center py-20 gap-3 text-center">
        <p className="text-sm font-semibold text-destructive">{t.settings.loadError}</p>
        <button
          data-testid="settings-retry-button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isFetching ? t.settings.loading : t.settings.retry}
        </button>
      </div>
    );
  }

  if (!user) return null;

  const roleColor = ROLE_COLORS[user.role] ?? ROLE_COLORS["EMPLOYEE"];
  const roleLabel = t.settings.roleLabels[user.role] ?? t.settings.roleLabels["EMPLOYEE"];
  const initials = getInitials(user.fullName || "U");
  const hasPasswordAuth = clerkUser?.passwordEnabled;

  return (
    <>
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10 max-w-lg">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t.settings.pageTitle}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.settings.pageSubtitle}</p>
      </div>

      <div className="flex items-center gap-4">
        <div className="relative shrink-0 group">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarSelect}
          />
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={user.fullName}
              className="w-20 h-20 rounded-full object-cover border-2 border-border"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-primary/10 border-2 border-border flex items-center justify-center">
              <span className="text-xl font-bold text-primary">{initials}</span>
            </div>
          )}
          <button
            type="button"
            className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            onClick={() => fileInputRef.current?.click()}
            disabled={avatarUploading}
          >
            {avatarUploading ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Camera className="w-5 h-5 text-white" />
            )}
          </button>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold truncate">{user.fullName}</h2>
            <Badge
              data-testid="text-user-role"
              variant={roleColor as "default" | "secondary"}
              className="text-xs"
            >
              {roleLabel}
            </Badge>
          </div>
          {user.email && (
            <p className="text-sm text-muted-foreground mt-0.5 truncate">{user.email}</p>
          )}
          {user.department && (
            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
              <BadgeCheck className="w-3 h-3" />
              {user.department}
            </p>
          )}
          <p className="text-xs text-muted-foreground/60 mt-1">{t.settings.tapPhotoToChange}</p>
        </div>
      </div>

      <SectionCard icon={<User className="w-4 h-4" />} title={t.settings.profileSection}>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.fullNameLabel}</Label>
          <Input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder={t.settings.fullNamePlaceholder}
            className="h-9"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{t.settings.firstNameLabel}</Label>
            <div className="h-9 px-3 flex items-center rounded-md border text-sm bg-muted/50 text-muted-foreground truncate">
              {user.firstName || "—"}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{t.settings.lastNameLabel}</Label>
            <div className="h-9 px-3 flex items-center rounded-md border text-sm bg-muted/50 text-muted-foreground truncate">
              {user.lastName || "—"}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.nickNameLabel}</Label>
          <div className="h-9 px-3 flex items-center rounded-md border text-sm bg-muted/50 text-muted-foreground truncate">
            {user.nickName || "—"}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.emailLabel}</Label>
          <div className="h-9 px-3 flex items-center rounded-md border text-sm bg-muted/50 text-muted-foreground">
            {user.email || "—"}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.phoneLabel}</Label>
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={t.settings.phonePlaceholder}
            className="h-9"
            type="tel"
          />
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.departmentLabel}</Label>
          <Select value={department} onValueChange={setDepartment}>
            <SelectTrigger className="h-9">
              <SelectValue placeholder={t.settings.departmentPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {DEPARTMENTS.map((d) => (
                <SelectItem key={d.value} value={d.value}>
                  {d.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.genderLabel}</Label>
          <Select value={gender} onValueChange={(v) => setGender(v as "MALE" | "FEMALE" | "UNSPECIFIED")}>
            <SelectTrigger className="h-9">
              <SelectValue placeholder={t.settings.genderPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="MALE">{t.settings.genderMale}</SelectItem>
              <SelectItem value="FEMALE">{t.settings.genderFemale}</SelectItem>
              <SelectItem value="UNSPECIFIED">{t.settings.genderUnspecified}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.employeeCodeLabel}</Label>
          <div className="h-9 px-3 flex items-center rounded-md border text-sm bg-muted/50 text-muted-foreground font-mono tracking-wide">
            {user.employeeCode || <span className="italic text-xs font-sans tracking-normal">{t.settings.employeeCodeEmpty}</span>}
          </div>
        </div>

        <Button
          className="w-full gap-2"
          onClick={saveProfile}
          disabled={profileSaving || !fullName.trim()}
        >
          {profileSaving ? (
            <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {profileSaving ? t.settings.saving : t.settings.saveProfile}
        </Button>
      </SectionCard>

      <SectionCard icon={<Shield className="w-4 h-4" />} title={t.settings.securitySection}>
        {hasPasswordAuth ? (
          <>
            <PasswordInput
              label={t.settings.currentPasswordLabel}
              value={currentPassword}
              onChange={setCurrentPassword}
              placeholder={t.settings.currentPasswordPlaceholder}
            />
            <PasswordInput
              label={t.settings.newPasswordLabel}
              value={newPassword}
              onChange={setNewPassword}
              placeholder={t.settings.newPasswordPlaceholder}
            />
            <PasswordInput
              label={t.settings.confirmPasswordLabel}
              value={confirmPassword}
              onChange={setConfirmPassword}
              placeholder={t.settings.confirmPasswordPlaceholder}
            />
            <Button
              className="w-full gap-2"
              variant="secondary"
              onClick={changePassword}
              disabled={passwordSaving || !currentPassword || !newPassword || !confirmPassword}
            >
              {passwordSaving ? (
                <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
              {passwordSaving ? t.settings.changingPassword : t.settings.changePassword}
            </Button>
          </>
        ) : (
          <div className="text-center py-2 space-y-1">
            <p className="text-sm text-muted-foreground">
              {t.settings.oauthNotice}
            </p>
            <p className="text-xs text-muted-foreground/70">
              {t.settings.oauthNoticeSub}
            </p>
          </div>
        )}

        <Separator />

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">{t.settings.accessRights}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{t.settings.accessRightsSub}</p>
          </div>
          <Badge
            variant={roleColor as "default" | "secondary"}
          >
            {roleLabel}
            <span className="sr-only">
              {" "}({user.role.charAt(0).toUpperCase() + user.role.slice(1).toLowerCase()})
            </span>
          </Badge>
        </div>

        <Separator />

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">{t.settings.signOut}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{t.settings.signOutSub}</p>
          </div>
          <Button
            variant="destructive"
            size="sm"
            className="gap-1.5"
            onClick={() => signOut()}
          >
            <LogOut className="w-4 h-4" />
            {t.settings.signOutShort}
          </Button>
        </div>
      </SectionCard>

      <SectionCard icon={<Globe className="w-4 h-4" />} title={t.settings.settingsSection}>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t.settings.languageLabel}</Label>
          <Select
            value={language}
            onValueChange={saveLanguage}
            disabled={langSaving}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.map((l) => (
                <SelectItem key={l.value} value={l.value}>
                  {l.value === "lo" ? t.settings.langLao : t.settings.langEnglish}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground/60">
            {t.settings.languageAutoSave}
          </p>
        </div>
      </SectionCard>
    </div>

    {cropModalOpen && cropSrc && (() => {
      const { dw, dh } = getCropDisplaySize(cropNatural.w, cropNatural.h, cropScale);
      return (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onMouseMove={handleCropDragMove}
          onMouseUp={handleCropDragEnd}
          onMouseLeave={handleCropDragEnd}
        >
          <div className="bg-card rounded-2xl p-6 w-full max-w-xs shadow-xl flex flex-col items-center gap-4">
            <div className="text-center">
              <h3 className="text-base font-bold">{t.settings.cropTitle}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{t.settings.cropSubtitle}</p>
            </div>

            <div
              className="rounded-full overflow-hidden border-2 border-primary cursor-grab active:cursor-grabbing select-none shrink-0"
              style={{ width: CROP_D, height: CROP_D, position: "relative" }}
              onMouseDown={handleCropDragStart}
              onTouchStart={handleCropTouchStart}
              onTouchMove={handleCropTouchMove}
              onTouchEnd={handleCropDragEnd}
            >
              <img
                src={cropSrc}
                draggable={false}
                alt=""
                style={{
                  width: dw,
                  height: dh,
                  position: "absolute",
                  left: (CROP_D - dw) / 2 + cropOffset.x,
                  top: (CROP_D - dh) / 2 + cropOffset.y,
                  userSelect: "none",
                  pointerEvents: "none",
                }}
              />
            </div>

            <div className="w-full flex items-center gap-2 px-1">
              <span className="text-xs text-muted-foreground w-4 text-center">−</span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={cropScale}
                className="flex-1 accent-primary h-1.5"
                onChange={(e) => {
                  const s = parseFloat(e.target.value);
                  setCropScale(s);
                  const { dw: ndw, dh: ndh } = getCropDisplaySize(cropNatural.w, cropNatural.h, s);
                  setCropOffset((o) => clampCropOffset(o.x, o.y, ndw, ndh));
                }}
              />
              <span className="text-xs text-muted-foreground w-4 text-center">+</span>
            </div>

            <div className="flex gap-2 w-full">
              <Button variant="outline" className="flex-1" onClick={closeCropModal} disabled={avatarUploading}>
                {t.settings.cancel}
              </Button>
              <Button className="flex-1" onClick={handleCropConfirm} disabled={avatarUploading}>
                {avatarUploading
                  ? <div className="w-4 h-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" />
                  : t.settings.confirm}
              </Button>
            </div>
          </div>
        </div>
      );
    })()}
    </>
  );
}
