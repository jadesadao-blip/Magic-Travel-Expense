import React, { useState } from "react";
import { useLocation } from "wouter";
import { 
  useCreateTrip, 
  useListTemplates, 
  useRequestUploadUrl,
  useParsePlan,
  getListTemplatesQueryKey,
  getListTripsQueryKey,
  getGetDashboardQueryKey,
  getGetCurrentUserQueryKey,
  CategoryInput,
  ExchangeRate,
  TripInputStatus,
  type CurrentUser
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, ArrowLeft, Upload, Loader2, FileSpreadsheet, AlertTriangle } from "lucide-react";

const CURRENCY_OPTIONS = ["USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD"];

const FALLBACK_RATES: ExchangeRate[] = [
  { currency: "USD", rate: 22000 },
  { currency: "THB", rate: 650 },
];

export default function TripNew() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Read user defaults from React Query cache (pre-fetched by UserProvisioner at app startup).
  // getQueryData is synchronous — no effect needed.
  const cachedUser = queryClient.getQueryData<CurrentUser>(getGetCurrentUserQueryKey());
  
  const { data: templates } = useListTemplates({
    query: { queryKey: getListTemplatesQueryKey() }
  });

  const createMutation = useCreateTrip({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        toast({ title: "ສ້າງສໍາເລັດ", description: "ລາຍການເດີນທາງໃໝ່ຖືກສ້າງແລ້ວ." });
        setLocation(`/trips/${data.id}`);
      },
      onError: () => {
        toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດສ້າງໄດ້." });
      }
    }
  });

  const [tripName, setTripName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [baseCurrency, setBaseCurrency] = useState("LAK");
  
  const [categories, setCategories] = useState<CategoryInput[]>([
    { categoryName: "ຄ່າທີ່ພັກ", allocatedAmount: 0 },
    { categoryName: "ຄ່າເດີນທາງ", allocatedAmount: 0 },
    { categoryName: "ຄ່າອາຫານ", allocatedAmount: 0 }
  ]);

  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>(() => {
    const saved = cachedUser?.defaultExchangeRates;
    if (saved && saved.length > 0) return saved;
    return FALLBACK_RATES;
  });

  const requestUpload = useRequestUploadUrl();
  const parsePlan = useParsePlan();
  const [uploading, setUploading] = useState(false);
  const [parseFailed, setParseFailed] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  async function handlePlanFile(file: File) {
    setParseFailed(false);
    setUploading(true);
    try {
      const uploadInfo = await requestUpload.mutateAsync({
        data: { name: file.name, size: file.size, contentType: file.type },
      });
      const putRes = await fetch(uploadInfo.uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!putRes.ok) throw new Error("upload failed");

      try {
        const result = await parsePlan.mutateAsync({
          data: { objectPath: uploadInfo.objectPath, fileType: file.type },
        });

        if (result.categories?.length) {
          setCategories(
            result.categories.map((c) => ({
              categoryName: c.categoryName,
              allocatedAmount: c.allocatedAmount,
            }))
          );
        }
        if (result.suggestedName && !tripName) setTripName(result.suggestedName);
        if (result.baseCurrency) setBaseCurrency(result.baseCurrency);

        toast({
          title: "ອ່ານແຜນສຳເລັດ",
          description: `ພົບ ${result.categories?.length ?? 0} ໝວດໝູ່.`,
        });
      } catch {
        setParseFailed(true);
      }
    } catch {
      toast({
        variant: "destructive",
        title: "ອັບໂຫຼດບໍ່ສຳເລັດ",
        description: "ບໍ່ສາມາດອັບໂຫຼດໄຟລ໌ໄດ້. ກະລຸນາລອງໃໝ່.",
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripName) {
      toast({ variant: "destructive", title: "ກະລຸນາປ້ອນຊື່ການເດີນທາງ" });
      return;
    }
    if (exchangeRates.some(r => !r.currency || !(r.rate > 0))) {
      toast({
        variant: "destructive",
        title: "ອັດຕາແລກປ່ຽນບໍ່ຖືກຕ້ອງ",
        description: "ກະລຸນາໃສ່ອັດຕາທີ່ຫຼາຍກວ່າ 0 ຫຼື ລຶບແຖວທີ່ບໍ່ໃຊ້.",
      });
      return;
    }

    createMutation.mutate({
      data: {
        tripName,
        destination,
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        baseCurrency,
        status: 'ACTIVE' as TripInputStatus,
        categories: categories.filter(c => c.categoryName.trim() !== ""),
        exchangeRates
      }
    });
  };

  const applyTemplate = (templateId: string) => {
    const t = templates?.find(x => x.id === templateId);
    if (t) {
      setCategories(t.categories.map(c => ({ categoryName: c.categoryName, allocatedAmount: c.allocatedAmount })));
      setBaseCurrency(t.baseCurrency);
      toast({ title: "ນໍາໃຊ້ແມ່ແບບແລ້ວ" });
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex items-center gap-3">
        <button onClick={() => setLocation("/trips")} className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-2xl font-bold">ສ້າງການເດີນທາງ</h1>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="border-none shadow-sm">
          <CardContent className="p-4 space-y-4">
            <div className="space-y-2">
              <Label>ຊື່ການເດີນທາງ *</Label>
              <Input value={tripName} onChange={e => setTripName(e.target.value)} placeholder="ເຊັ່ນ: ໄປວຽກຫຼວງພະບາງ" required />
            </div>
            <div className="space-y-2">
              <Label>ສະຖານທີ່ປາຍທາງ</Label>
              <Input value={destination} onChange={e => setDestination(e.target.value)} placeholder="ເຊັ່ນ: ຫຼວງພະບາງ" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>ວັນທີເລີ່ມ</Label>
                <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>ວັນທີສິ້ນສຸດ</Label>
                <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} required />
              </div>
            </div>
          </CardContent>
        </Card>

        <Tabs defaultValue="manual" className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="manual">ປ້ອນຂໍ້ມູນເອງ</TabsTrigger>
            <TabsTrigger value="template">ເລືອກແມ່ແບບ</TabsTrigger>
            <TabsTrigger value="upload">ອັບໂຫຼດແຜນ</TabsTrigger>
          </TabsList>

          <TabsContent value="upload" className="mt-4">
            <Card className="border-none shadow-sm">
              <CardContent className="p-4 space-y-3">
                <p className="text-sm text-muted-foreground">
                  ອັບໂຫຼດໄຟລ໌ Excel ຫຼື PDF ເພື່ອດຶງໝວດໝູ່ງົບປະມານອັດຕະໂນມັດ.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handlePlanFile(f);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="w-full h-24 flex flex-col gap-2 border-dashed"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="button-upload-plan"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span>ກໍາລັງອ່ານໄຟລ໌...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-6 h-6" />
                      <span>ເລືອກໄຟລ໌ Excel ຫຼື PDF</span>
                    </>
                  )}
                </Button>
                {parseFailed && !uploading && (
                  <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="parse-failed-notice">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>ບໍ່ສາມາດອ່ານໄຟລ໌ໄດ້ — ກະລຸນາປ້ອນໝວດໝູ່ດ້ວຍຕົນເອງ.</span>
                  </div>
                )}
                {categories.some((c) => c.categoryName.trim() !== "") && (
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <FileSpreadsheet className="w-4 h-4 text-primary" />
                      ໝວດໝູ່ທີ່ດຶງໄດ້
                    </div>
                    {categories.map((c, idx) => (
                      <div
                        key={idx}
                        className="flex justify-between items-center text-sm p-2 border rounded-lg"
                      >
                        <span>{c.categoryName}</span>
                        <span className="text-muted-foreground">
                          {c.allocatedAmount.toLocaleString()}
                        </span>
                      </div>
                    ))}
                    <p className="text-xs text-muted-foreground">
                      ສາມາດປັບແກ້ໄດ້ໃນແທັບ "ປ້ອນຂໍ້ມູນເອງ".
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="template" className="mt-4">
            <Card className="border-none shadow-sm">
              <CardContent className="p-4 space-y-3">
                <p className="text-sm text-muted-foreground mb-2">ເລືອກແມ່ແບບເພື່ອກໍານົດງົບປະມານອັດຕະໂນມັດ</p>
                {templates?.map(t => (
                  <div key={t.id} className="flex justify-between items-center p-3 border rounded-lg hover:bg-muted/50">
                    <div>
                      <h4 className="font-semibold text-sm">{t.name}</h4>
                      <p className="text-xs text-muted-foreground">{t.categories.length} ໝວດໝູ່</p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => applyTemplate(t.id)}>
                      ເລືອກ
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
          
          <TabsContent value="manual" className="mt-4 space-y-4">
            <Card className="border-none shadow-sm">
              <CardContent className="p-4 space-y-4">
                <div className="flex justify-between items-center">
                  <Label>ໝວດໝູ່ງົບປະມານ</Label>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setCategories([...categories, { categoryName: "", allocatedAmount: 0 }])}>
                    <Plus className="w-4 h-4 mr-1" /> ເພີ່ມ
                  </Button>
                </div>
                {categories.map((cat, idx) => (
                  <div key={idx} className="flex gap-2 items-center">
                    <Input 
                      placeholder="ຊື່ໝວດໝູ່" 
                      value={cat.categoryName} 
                      onChange={e => {
                        const newC = [...categories];
                        newC[idx].categoryName = e.target.value;
                        setCategories(newC);
                      }} 
                    />
                    <Input 
                      type="number" 
                      placeholder="ງົບປະມານ" 
                      value={cat.allocatedAmount || ''} 
                      onChange={e => {
                        const newC = [...categories];
                        newC[idx].allocatedAmount = Number(e.target.value);
                        setCategories(newC);
                      }} 
                    />
                    <Button type="button" variant="ghost" size="icon" onClick={() => {
                      setCategories(categories.filter((_, i) => i !== idx));
                    }}>
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <Card className="border-none shadow-sm">
          <CardContent className="p-4 space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <Label>ອັດຕາແລກປ່ຽນ (ສະເພາະການເດີນທາງນີ້)</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  ອັດຕາເຫຼົ່ານີ້ໃຊ້ສະເພາະທຣິບນີ້ເທົ່ານັ້ນ — 1 ໜ່ວຍ = ເທົ່າໃດກີບ (₭)
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="button-add-rate"
                onClick={() =>
                  setExchangeRates([...exchangeRates, { currency: "USD", rate: 0 }])
                }
              >
                <Plus className="w-4 h-4 mr-1" /> ເພີ່ມ
              </Button>
            </div>
            {exchangeRates.length === 0 && (
              <p className="text-xs text-muted-foreground">
                ບໍ່ມີອັດຕາແລກປ່ຽນ. ກົດ "ເພີ່ມ" ເພື່ອຮອງຮັບສະກຸນເງິນຕ່າງປະເທດ.
              </p>
            )}
            {exchangeRates.map((rate, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <Select
                  value={rate.currency}
                  onValueChange={(v) => {
                    const next = [...exchangeRates];
                    next[idx] = { ...next[idx], currency: v };
                    setExchangeRates(next);
                  }}
                >
                  <SelectTrigger className="w-28" data-testid={`select-rate-currency-${idx}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCY_OPTIONS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="ອັດຕາ (ກີບ)"
                  value={rate.rate || ""}
                  data-testid={`input-rate-value-${idx}`}
                  onChange={(e) => {
                    const next = [...exchangeRates];
                    next[idx] = { ...next[idx], rate: Number(e.target.value) };
                    setExchangeRates(next);
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() =>
                    setExchangeRates(exchangeRates.filter((_, i) => i !== idx))
                  }
                >
                  <Trash2 className="w-4 h-4 text-destructive" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Button type="submit" className="w-full h-12 text-base shadow-lg" disabled={createMutation.isPending}>
          {createMutation.isPending ? "ກໍາລັງສ້າງ..." : "ບັນທຶກການເດີນທາງ"}
        </Button>
      </form>
    </div>
  );
}
