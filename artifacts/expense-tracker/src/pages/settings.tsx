import React from "react";
import { useGetCurrentUser, useUpdateCurrentUser, getGetCurrentUserQueryKey, UserUpdateRole } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { useClerk } from "@clerk/clerk-react";
import { LogOut, User, Building, ShieldCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";

export default function Settings() {
  const { data: user, isLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() }
  });
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { signOut } = useClerk();
  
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

  const handleRoleChange = (value: UserUpdateRole) => {
    updateMutation.mutate({ data: { role: value } });
  };

  const [fullName, setFullName] = React.useState("");
  const [department, setDepartment] = React.useState("");

  React.useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setDepartment(user.department || "");
    }
  }, [user]);

  const handleSaveProfile = () => {
    updateMutation.mutate({ data: { fullName, department } });
  };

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
            onClick={handleSaveProfile} 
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
            ເລືອກສິດເພື່ອກຳນົດການເບິ່ງເຫັນຂໍ້ມູນ. ພະນັກງານເຫັນສະເພາະລາຍການຂອງຕົນເອງ.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Select value={user.role} onValueChange={(val) => handleRoleChange(val as UserUpdateRole)}>
            <SelectTrigger>
              <SelectValue placeholder="ເລືອກສິດການເຂົ້າເຖິງ" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="EMPLOYEE">ພະນັກງານທົ່ວໄປ (Employee)</SelectItem>
              <SelectItem value="MANAGER">ຜູ້ຈັດການ (Manager)</SelectItem>
              <SelectItem value="FINANCE">ຝ່າຍການເງິນ (Finance)</SelectItem>
            </SelectContent>
          </Select>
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
