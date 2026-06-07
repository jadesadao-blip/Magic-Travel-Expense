import React from "react";
import { useGetCurrentUser, useUpdateCurrentUser, getGetCurrentUserQueryKey, type CurrentUser } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { useClerk } from "@clerk/clerk-react";
import { LogOut, User, DollarSign, ShieldCheck, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";

type UserData = NonNullable<ReturnType<typeof useGetCurrentUser>["data"]>;

const DEFAULT_CURRENCIES = ["USD", "CNY", "VND"];

const ROLE_INFO = [
  {
    role: "EMPLOYEE",
    label: "ພະນັກງານທົ່ວໄປ",
    sublabel: "Employee",
    permissions: [
      "ສ້າງ ແລະ ຈັດການການເດີນທາງຂອງຕົນເອງ",
      "ບັນທຶກຄ່າໃຊ້ຈ່າຍ ແລະ ແນບໃບບິນ",
      "ເຫັນສະເພາະຂໍ້ມູນຂອງຕົນເອງ",
    ],
  },
  {
    role: "MANAGER",
    label: "ຜູ້ຈັດການ",
    sublabel: "Manager",
    permissions: [
      "ທຸກສິດທິຂອງ Employee",
      "ເຫັນການເດີນທາງ ແລະ ລາຍຈ່າຍຂອງທຸກຄົນ",
      "ຕິດຕາມ ແລະ ກວດກາລາຍງານ",
    ],
  },
  {
    role: "FINANCE",
    label: "ຝ່າຍການເງິນ",
    sublabel: "Finance",
    permissions: [
      "ທຸກສິດທິຂອງ Employee",
      "ເຫັນການເດີນທາງ ແລະ ລາຍຈ່າຍຂອງທຸກຄົນ",
      "ອອກລາຍງານ ແລະ ສະຫຼຸບການເງິນ",
    ],
  },
];


function ProfileTab({ user }: { user: UserData }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { signOut } = useClerk();
  const [fullName, setFullName] = React.useState(user.fullName ?? "");
  const [department, setDepartment] = React.useState(user.department ?? "");

  const updateMutation = useUpdateCurrentUser({
    mutation: {
      onSuccess: (updatedUser) => {
        queryClient.setQueryData(getGetCurrentUserQueryKey(), updatedUser);
        toast({ title: "ບັນທຶກສຳເລັດ", description: "ຂໍ້ມູນໂປຣໄຟລ໌ຖືກອັບເດດແລ້ວ." });
      },
      onError: () => {
        toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດອັບເດດຂໍ້ມູນໄດ້." });
      },
    },
  });

  return (
    <div className="space-y-4">
      <Card className="border-none shadow-sm bg-card">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <User className="w-4 h-4 text-primary" />
            ຂໍ້ມູນໂປຣໄຟລ໌
          </CardTitle>
          <CardDescription>ແກ້ໄຂຊື່ ແລະ ພະແນກຂອງທ່ານ</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="fullName">ຊື່ ແລະ ນາມສະກຸນ</Label>
            <Input
              id="fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="ປ້ອນຊື່ຂອງທ່ານ..."
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="department">ພະແນກ</Label>
            <Input
              id="department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="ເຊັ່ນ: ໄອທີ, ການຕະຫຼາດ..."
            />
          </div>
          <Button
            onClick={() => updateMutation.mutate({ data: { fullName, department } })}
            disabled={updateMutation.isPending || !fullName.trim()}
            className="w-full"
          >
            {updateMutation.isPending ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກຂໍ້ມູນ"}
          </Button>
        </CardContent>
      </Card>

      <Card className="border-none shadow-sm bg-card">
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">ອອກຈາກລະບົບ</p>
              <p className="text-xs text-muted-foreground mt-0.5">ສິ້ນສຸດ session ປະຈຸບັນ</p>
            </div>
            <Button
              variant="destructive"
              size="sm"
              className="flex items-center gap-2"
              onClick={() => signOut()}
            >
              <LogOut className="w-4 h-4" />
              ອອກ
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ExchangeRatesTab({ user }: { user: UserData }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [rates, setRates] = React.useState(() =>
    DEFAULT_CURRENCIES.map((cur) => {
      const existing = user.defaultExchangeRates?.find((r) => r.currency === cur);
      return { currency: cur, rate: existing?.rate ?? 0 };
    })
  );

  const updateMutation = useUpdateCurrentUser({
    mutation: {
      onSuccess: (updatedUser) => {
        queryClient.setQueryData(getGetCurrentUserQueryKey(), updatedUser);
        toast({ title: "ບັນທຶກສຳເລັດ", description: "ອັດຕາເລີ່ມຕົ້ນຖືກບັນທຶກແລ້ວ." });
      },
      onError: () => {
        toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດບັນທຶກໄດ້." });
      },
    },
  });

  return (
    <div className="space-y-4">
      <Card className="border-none shadow-sm bg-card">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-primary" />
            ອັດຕາແລກປ່ຽນເລີ່ມຕົ້ນ
          </CardTitle>
          <CardDescription>
            ອັດຕາເຫຼົ່ານີ້ຈະຖືກນຳໃຊ້ເປັນຄ່າເລີ່ມຕົ້ນເວລາສ້າງການເດີນທາງໃໝ່ (1 ໜ່ວຍ = ເທົ່າໃດກີບ)
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {rates.map((r, idx) => (
            <div key={r.currency} className="flex items-center gap-3">
              <div className="w-14 h-10 flex items-center justify-center rounded border border-border bg-muted text-sm font-bold font-num shrink-0">
                {r.currency}
              </div>
              <Input
                type="number"
                inputMode="decimal"
                placeholder="0"
                value={r.rate || ""}
                onChange={(e) => {
                  const next = [...rates];
                  next[idx] = { ...next[idx], rate: Number(e.target.value) };
                  setRates(next);
                }}
              />
              <span className="text-muted-foreground text-sm shrink-0">₭</span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            ຖານ: LAK (ກີບ) — ໃສ່ 0 ຫາກບໍ່ໃຊ້ສະກຸນນັ້ນ
          </p>
          <Button
            onClick={() =>
              updateMutation.mutate({
                data: { defaultExchangeRates: rates.filter((r) => r.rate > 0) },
              })
            }
            disabled={updateMutation.isPending}
            className="w-full"
          >
            {updateMutation.isPending ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກອັດຕາ"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function RolePermissionsTab({ user }: { user: UserData }) {
  return (
    <div className="space-y-4">
      {ROLE_INFO.map(({ role, label, sublabel, permissions }) => {
        const isCurrentRole = user.role === role;
        return (
          <Card
            key={role}
            className={`shadow-sm transition-colors ${
              isCurrentRole
                ? "border-primary bg-primary/5"
                : "border-border bg-card"
            }`}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className={`w-4 h-4 ${isCurrentRole ? "text-primary" : "text-muted-foreground"}`}
                  />
                  <div>
                    <span
                      className={`font-semibold text-sm ${isCurrentRole ? "text-primary" : ""}`}
                    >
                      {label}
                    </span>
                    <span className="text-xs text-muted-foreground ml-1.5">
                      ({sublabel})
                    </span>
                  </div>
                </div>
                {isCurrentRole && (
                  <Badge variant="default" className="text-[10px]" data-testid="text-user-role">
                    ສິດຂອງທ່ານ
                  </Badge>
                )}
              </div>
              <ul className="space-y-1.5">
                {permissions.map((perm) => (
                  <li
                    key={perm}
                    className="flex items-start gap-2 text-xs text-muted-foreground"
                  >
                    <Check
                      className={`w-3 h-3 mt-0.5 shrink-0 ${isCurrentRole ? "text-primary" : ""}`}
                    />
                    {perm}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
      <p className="text-xs text-muted-foreground text-center pt-2">
        ສິດການເຂົ້າເຖິງກຳນົດໂດຍຜູ້ດູແລລະບົບ ແລະ ບໍ່ສາມາດແກ້ໄຂເອງໄດ້.
      </p>
    </div>
  );
}

export default function Settings() {
  const { data: user, isLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-60 rounded-2xl" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">ຕັ້ງຄ່າ</h1>
        <p className="text-sm text-muted-foreground mt-1">ຈັດການໂປຣໄຟລ໌ ແລະ ການຕັ້ງຄ່າຂອງທ່ານ</p>
      </div>

      <Tabs defaultValue="profile" className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="profile">ຂໍ້ມູນສ່ວນຕົວ</TabsTrigger>
          <TabsTrigger value="rates">ຕັ້ງຄ່າການເງິນ</TabsTrigger>
          <TabsTrigger value="roles">ສິດທິຜູ້ໃຊ້</TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="mt-6">
          <ProfileTab user={user} />
        </TabsContent>

        <TabsContent value="rates" className="mt-6">
          <ExchangeRatesTab user={user} />
        </TabsContent>

        <TabsContent value="roles" className="mt-6">
          <RolePermissionsTab user={user} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
