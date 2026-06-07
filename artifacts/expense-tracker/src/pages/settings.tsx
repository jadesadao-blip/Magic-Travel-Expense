import React from "react";
import { useGetCurrentUser, useUpdateCurrentUser, getGetCurrentUserQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { useClerk } from "@clerk/clerk-react";
import { LogOut, User, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";

const ROLE_LABELS: Record<string, string> = {
  EMPLOYEE: "ພະນັກງານທົ່ວໄປ (Employee)",
  MANAGER: "ຜູ້ຈັດການ (Manager)",
  FINANCE: "ຝ່າຍການເງິນ (Finance)",
};

const ROLE_DESCRIPTIONS: Record<string, string> = {
  EMPLOYEE: "ເຫັນສະເພາະລາຍການເດີນທາງຂອງຕົນເອງ.",
  MANAGER: "ເຫັນລາຍການເດີນທາງຂອງທຸກຄົນ.",
  FINANCE: "ເຫັນລາຍການເດີນທາງຂອງທຸກຄົນ.",
};

type UserData = NonNullable<ReturnType<typeof useGetCurrentUser>["data"]>;

function ProfileForm({ user }: { user: UserData }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { signOut } = useClerk();

  // State is initialised directly from the loaded user prop — no useEffect sync needed.
  const [fullName, setFullName] = React.useState(user.fullName ?? "");
  const [department, setDepartment] = React.useState(user.department ?? "");

  const updateMutation = useUpdateCurrentUser({
    mutation: {
      onSuccess: (updatedUser) => {
        queryClient.setQueryData(getGetCurrentUserQueryKey(), updatedUser);
        toast({
          title: "ບັນທຶກສຳເລັດ",
          description: "ຂໍ້ມູນໂປຣໄຟລ໌ຂອງທ່ານຖືກອັບເດດແລ້ວ.",
        });
      },
      onError: () => {
        toast({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "ບໍ່ສາມາດອັບເດດຂໍ້ມູນໄດ້, ກະລຸນາລອງໃໝ່.",
        });
      }
    }
  });

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">ຕັ້ງຄ່າ</h1>
        <p className="text-sm text-muted-foreground mt-1">ຈັດການຂໍ້ມູນສ່ວນຕົວ ແລະ ສິດການເຂົ້າເຖິງ</p>
      </div>

      <Card className="shadow-sm border-none bg-card">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <User className="w-5 h-5 text-primary" />
            ຂໍ້ມູນໂປຣໄຟລ໌ (Profile)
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
            <Label htmlFor="department">ພະແນກ (Department)</Label>
            <Input 
              id="department" 
              value={department} 
              onChange={(e) => setDepartment(e.target.value)} 
              placeholder="ເຊັ່ນ: ໄອທີ, ການຕະຫຼາດ..."
            />
          </div>
          <Button 
            onClick={() => updateMutation.mutate({ data: { fullName, department } })}
            disabled={updateMutation.isPending || (!fullName.trim())}
            className="w-full mt-2"
          >
            ບັນທຶກຂໍ້ມູນ
          </Button>
        </CardContent>
      </Card>

      <Card className="shadow-sm border-none bg-card">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            ສິດການເຂົ້າເຖິງ (Role)
          </CardTitle>
          <CardDescription>
            ສິດການເຂົ້າເຖິງກຳນົດໂດຍຜູ້ດູແລລະບົບ ແລະ ບໍ່ສາມາດແກ້ໄຂເອງໄດ້.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border p-4" data-testid="text-user-role">
            <p className="font-semibold">{ROLE_LABELS[user.role] ?? user.role}</p>
            <p className="text-sm text-muted-foreground mt-1">
              {ROLE_DESCRIPTIONS[user.role] ?? ""}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="pt-4">
        <Button 
          variant="destructive" 
          className="w-full flex items-center gap-2"
          onClick={() => signOut()}
        >
          <LogOut className="w-4 h-4" />
          ອອກຈາກລະບົບ
        </Button>
      </div>
    </div>
  );
}

export default function Settings() {
  const { data: user, isLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() }
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
    );
  }

  if (!user) return null;

  return <ProfileForm user={user} />;
}
