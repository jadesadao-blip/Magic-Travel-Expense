import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Settings2 } from "lucide-react";

export default function AdminCompanySettings() {
  const { data: currentUser } = useGetCurrentUser();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const isAdmin = currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN";

  const { data: settings, isLoading, isError, refetch } = useQuery<Record<string, string>>({
    queryKey: ["/api/admin/company-settings"],
    queryFn: async () => {
      const res = await fetch("/api/admin/company-settings");
      if (!res.ok) throw new Error("Failed to load settings");
      return res.json();
    },
    enabled: isAdmin,
  });

  const [prefix, setPrefix] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  const [companyPhone, setCompanyPhone] = useState("");
  const [companyFax, setCompanyFax] = useState("");

  React.useEffect(() => {
    if (!settings) return;
    if (settings.trip_code_prefix !== undefined) setPrefix(settings.trip_code_prefix);
    if (settings.company_name !== undefined) setCompanyName(settings.company_name);
    if (settings.company_address !== undefined) setCompanyAddress(settings.company_address);
    if (settings.company_phone !== undefined) setCompanyPhone(settings.company_phone);
    if (settings.company_fax !== undefined) setCompanyFax(settings.company_fax);
  }, [settings]);

  const mutation = useMutation({
    mutationFn: async (data: Record<string, string>) => {
      const res = await fetch("/api/admin/company-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? "Failed to save settings");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "ບັນທຶກສຳເລັດ" });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/company-settings"] });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "ບັນທຶກບໍ່ສຳເລັດ", description: err.message });
    },
  });

  if (!isAdmin) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        ທ່ານບໍ່ມີສິດເຂົ້າໃຊ້ໜ້ານີ້.
      </div>
    );
  }

  if (isLoading) {
    return <div className="p-6 text-muted-foreground">ກຳລັງໂຫຼດ…</div>;
  }

  if (isError) {
    return (
      <div data-testid="company-settings-error" className="flex flex-col items-center justify-center py-20 gap-3 text-center">
        <p className="text-sm font-semibold text-destructive">ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ</p>
        <button
          data-testid="company-settings-retry-button"
          onClick={() => refetch()}
          className="text-sm px-4 py-1.5 rounded border border-border hover:bg-muted"
        >
          ລອງໃໝ່
        </button>
      </div>
    );
  }

  function handleSave() {
    const trimmed = prefix.trim().toUpperCase().slice(0, 8);
    if (!trimmed) {
      toast({ variant: "destructive", title: "ກະລຸນາປ້ອນຄຳໜ້າ" });
      return;
    }
    mutation.mutate({
      trip_code_prefix: trimmed,
      company_name: companyName.trim(),
      company_address: companyAddress.trim(),
      company_phone: companyPhone.trim(),
      company_fax: companyFax.trim(),
    });
  }

  const previewCode = `${prefix.trim().toUpperCase().slice(0, 8) || "AIDC"}-VN-26-001`;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-24">
      <div className="flex items-center gap-3">
        <Settings2 className="w-6 h-6 text-primary" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ຕັ້ງຄ່າລະບົບ</h1>
          <p className="text-sm text-muted-foreground mt-0.5">ການຕັ້ງຄ່າທົ່ວໄປຂອງບໍລິສັດ</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-6 space-y-5 max-w-lg">
        <div>
          <h2 className="text-base font-semibold mb-1">ລະຫັດທ່ຽວ (Trip Code)</h2>
          <p className="text-sm text-muted-foreground">ລະຫັດທ່ຽວຈະສ້າງອັດຕະໂນມັດໃນຮູບແບບ: <span className="font-mono">[PREFIX]-[CC]-[YY]-[SEQ]</span></p>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="prefix-input">
            ຄຳໜ້າ ລະຫັດທ່ຽວ <span className="text-muted-foreground">(ສູງສຸດ 8 ຕົວ)</span>
          </label>
          <input
            id="prefix-input"
            type="text"
            value={prefix}
            onChange={(e) => setPrefix(e.target.value.toUpperCase().slice(0, 8))}
            placeholder="ເຊັ່ນ: AIDC"
            maxLength={8}
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono uppercase focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
          />
          <p className="text-xs text-muted-foreground">
            ຕົວຢ່າງລະຫັດ: <span className="font-mono font-semibold text-foreground">{previewCode}</span>
          </p>
        </div>

        <div className="border-t border-border pt-5 space-y-1">
          <h2 className="text-base font-semibold mb-1">ຂໍ້ມູນບໍລິສັດ (Company Info)</h2>
          <p className="text-sm text-muted-foreground">ຂໍ້ມູນນີ້ຈະສະແດງຢູ່ຫົວເອກະສານ ບົດລາຍງານ (PDF / Excel)</p>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="company-name-input">ຊື່ບໍລິສັດ</label>
          <input
            id="company-name-input"
            type="text"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="ບໍລິສັດ ເອເຊຍລົງທືນ, ພັດທະນາ ແລະ ກໍ່ສ້າງ ຈໍາກັດຜູ້ດຽວ"
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="company-address-input">ທີ່ຢູ່</label>
          <textarea
            id="company-address-input"
            value={companyAddress}
            onChange={(e) => setCompanyAddress(e.target.value)}
            placeholder="ຕຶກ NNN ຊັ້ນ 5 ບ້ານໂພນສີນວນ ເມືອງສີສັດຕະນາກ ນະຄອນຫຼວງ"
            rows={2}
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors resize-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="company-phone-input">ໂທລະສັບ</label>
            <input
              id="company-phone-input"
              type="text"
              value={companyPhone}
              onChange={(e) => setCompanyPhone(e.target.value)}
              placeholder="021 410 051"
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="company-fax-input">ແຟັກ (Fax)</label>
            <input
              id="company-fax-input"
              type="text"
              value={companyFax}
              onChange={(e) => setCompanyFax(e.target.value)}
              placeholder="021 410 050"
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm focus:outline-none focus:ring-1 focus:ring-primary/40 focus:border-primary/40 transition-colors"
            />
          </div>
        </div>

        <Button
          onClick={handleSave}
          disabled={mutation.isPending}
          className="w-full"
        >
          {mutation.isPending ? "ກຳລັງບັນທຶກ…" : "ບັນທຶກການຕັ້ງຄ່າ"}
        </Button>
      </div>
    </div>
  );
}
