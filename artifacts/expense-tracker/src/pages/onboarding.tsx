import React, { useState, useEffect } from "react";
import { useLocation } from "wouter";
import {
  useGetCurrentUser,
  useUpdateCurrentUser,
  getGetCurrentUserQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BadgeCheck } from "lucide-react";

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

export default function Onboarding() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: user, isLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  const updateMutation = useUpdateCurrentUser();

  const PLACEHOLDER_NAME = "ຜູ້ໃຊ້ໃໝ່";
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName === PLACEHOLDER_NAME ? "" : (user.fullName ?? ""));
      setDepartment(user.department ?? "");
    }
  }, [user]);

  useEffect(() => {
    if (!isLoading && user?.department && user.fullName && user.fullName !== PLACEHOLDER_NAME) {
      setLocation("/dashboard");
    }
  }, [user, isLoading, setLocation]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: "ກະລຸນາໃສ່ຊື່ ແລະ ນາມສະກຸນ" });
      return;
    }
    if (!department) {
      toast({ variant: "destructive", title: "ຜິດພາດ", description: "ກະລຸນາເລືອກພະແນກ" });
      return;
    }
    setSaving(true);
    try {
      const updated = await updateMutation.mutateAsync({
        data: { fullName: fullName.trim(), department },
      });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      toast({ title: "ສຳເລັດ", description: "ຂໍ້ມູນໂປຣໄຟລ໌ຖືກບັນທຶກແລ້ວ" });
      setLocation("/dashboard");
    } catch (err) {
      console.error("[Onboarding] save failed:", err);
      const isNetworkError = err instanceof TypeError && !("status" in (err as object));
      toast({
        variant: "destructive",
        title: "ຜິດພາດ",
        description: isNetworkError
          ? "ການເຊື່ອມຕໍ່ລົ້ມເຫລວ — ກວດສອບ internet ແລ້ວ ລອງໃໝ່"
          : "ບໍ່ສາມາດບັນທຶກໄດ້ ກະລຸນາລອງໃໝ່",
      });
    } finally {
      setSaving(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="flex flex-col items-center gap-4">
          <div className="w-16 h-16 bg-primary rounded-sm shadow-[0_0_24px_-2px_hsl(var(--primary)/0.6)] flex items-center justify-center">
            <span className="text-primary-foreground font-black text-2xl">MT</span>
          </div>
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">ຕື່ມຂໍ້ມູນໂປຣໄຟລ໌</h1>
            <p className="text-sm text-muted-foreground">
              ກ່ອນດຳເນີນຕໍ່ ກະລຸນາໃສ່ຂໍ້ມູນດ້ານລຸ່ມ
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="fullName" className="text-sm font-medium">
              ຊື່ ແລະ ນາມສະກຸນ <span className="text-destructive">*</span>
            </Label>
            <Input
              id="fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="ຊື່ເຕັມ"
              className="h-10"
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="department" className="text-sm font-medium">
              ພະແນກ <span className="text-destructive">*</span>
            </Label>
            <Select value={department} onValueChange={setDepartment}>
              <SelectTrigger id="department" className="h-10">
                <SelectValue placeholder="ເລືອກພະແນກຂອງທ່ານ" />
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

          <Button
            type="submit"
            className="w-full h-11 text-base font-bold gap-2"
            disabled={saving || !fullName.trim() || !department}
          >
            {saving ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <BadgeCheck className="w-4 h-4" />
            )}
            {saving ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກ ແລະ ດຳເນີນຕໍ່"}
          </Button>
        </form>

        <p className="text-center text-xs text-muted-foreground/60">
          ຂໍ້ມູນນີ້ໃຊ້ພາຍໃນອົງກອນ ແລະ ສາມາດແກ້ໄຂໄດ້ໃນໂປຣໄຟລ໌
        </p>
      </div>
    </div>
  );
}
