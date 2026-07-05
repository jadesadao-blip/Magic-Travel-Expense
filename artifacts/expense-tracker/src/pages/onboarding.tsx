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
import { useI18n } from "@/i18n";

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
  const { t } = useI18n();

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

  // The President sits above all departments, so they are never asked to
  // pick one — providing a name is enough to complete onboarding.
  const isPresident = user?.role === "PRESIDENT";

  useEffect(() => {
    const nameSet = !!user?.fullName && user.fullName !== PLACEHOLDER_NAME;
    const deptSatisfied = user?.role === "PRESIDENT" || !!user?.department;
    if (!isLoading && nameSet && deptSatisfied) {
      setLocation("/dashboard");
    }
  }, [user, isLoading, setLocation]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) {
      toast({ variant: "destructive", title: t.common.errorTitle, description: t.pages.onboarding.nameRequired });
      return;
    }
    if (!isPresident && !department) {
      toast({ variant: "destructive", title: t.common.errorTitle, description: t.pages.onboarding.departmentRequired });
      return;
    }
    setSaving(true);
    try {
      const updated = await updateMutation.mutateAsync({
        data: isPresident
          ? { fullName: fullName.trim() }
          : { fullName: fullName.trim(), department },
      });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), updated);
      toast({ title: t.common.successTitle, description: t.pages.onboarding.saveSuccess });
      setLocation("/dashboard");
    } catch (err) {
      console.error("[Onboarding] save failed:", err);
      const isNetworkError = err instanceof TypeError && !("status" in (err as object));
      toast({
        variant: "destructive",
        title: t.common.errorTitle,
        description: isNetworkError
          ? t.pages.onboarding.networkError
          : t.pages.onboarding.saveFailed,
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
          <img src="/logo.png" alt="Magic Travel Expense Manager" className="h-20 w-20 rounded-2xl" />
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold tracking-tight">{t.pages.onboarding.title}</h1>
            <p className="text-sm text-muted-foreground">
              {t.pages.onboarding.subtitle}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="fullName" className="text-sm font-medium">
              {t.pages.onboarding.fullNameLabel} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t.pages.onboarding.fullNamePlaceholder}
              className="h-10"
              autoFocus
            />
          </div>

          {!isPresident && (
            <div className="space-y-2">
              <Label htmlFor="department" className="text-sm font-medium">
                {t.pages.onboarding.departmentLabel} <span className="text-destructive">*</span>
              </Label>
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger id="department" className="h-10">
                  <SelectValue placeholder={t.pages.onboarding.departmentPlaceholder} />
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
          )}

          <Button
            type="submit"
            className="w-full h-11 text-base font-bold gap-2"
            disabled={saving || !fullName.trim() || (!isPresident && !department)}
          >
            {saving ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <BadgeCheck className="w-4 h-4" />
            )}
            {saving ? `${t.common.saving}…` : t.pages.onboarding.saveAndContinue}
          </Button>
        </form>

        <p className="text-center text-xs text-muted-foreground/60">
          {t.pages.onboarding.footer}
        </p>
      </div>
    </div>
  );
}
