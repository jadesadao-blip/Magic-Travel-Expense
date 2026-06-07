import React, { useMemo, useRef, useState } from "react";
import {
  useCreateExpense,
  useScanReceipt,
  useRequestUploadUrl,
  getGetTripQueryKey,
  getGetTripTimelineQueryKey,
  getGetDashboardQueryKey,
  getGetTripSummaryQueryKey,
  type TripDetail,
  type AttachmentInput,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { Camera, Receipt, CheckCircle2, FileText, AlertTriangle } from "lucide-react";

type Mode = "scan" | "nobill";

interface Props {
  trip: TripDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function toDateInput(d: Date): string {
  return d.toISOString().split("T")[0];
}

function clampDate(value: string, min: string, max: string): string {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export default function ExpenseEntryModal({ trip, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const minDate = toDateInput(new Date(trip.startDate));
  const maxDate = toDateInput(new Date(trip.endDate));

  const currencyOptions = useMemo(() => {
    const set = new Set<string>(["LAK", trip.baseCurrency]);
    trip.exchangeRates?.forEach((r) => set.add(r.currency));
    return Array.from(set);
  }, [trip]);

  const [mode, setMode] = useState<Mode>("scan");
  const [categoryId, setCategoryId] = useState<string>("");
  const [description, setDescription] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [expenseDate, setExpenseDate] = useState(
    clampDate(toDateInput(new Date()), minDate, maxDate),
  );
  const [remark, setRemark] = useState("");
  const [attachment, setAttachment] = useState<AttachmentInput | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewIsPdf, setPreviewIsPdf] = useState(false);
  const [fileName, setFileName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);

  const requestUpload = useRequestUploadUrl();
  const scanReceipt = useScanReceipt();

  const createExpense = useCreateExpense({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripTimelineQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        toast({ title: "ບັນທຶກສຳເລັດ", description: "ເພີ່ມຄ່າໃຊ້ຈ່າຍແລ້ວ." });
        resetAndClose();
      },
      onError: (err: unknown) => {
        const msg =
          (err as { data?: { error?: string } })?.data?.error ||
          "ບໍ່ສາມາດບັນທຶກໄດ້.";
        toast({ variant: "destructive", title: "ຜິດພາດ", description: msg });
      },
    },
  });

  function resetForm() {
    setMode("scan");
    setCategoryId("");
    setDescription("");
    setAmountPaid("");
    setCurrency("LAK");
    setExchangeRate("1");
    setExpenseDate(clampDate(toDateInput(new Date()), minDate, maxDate));
    setRemark("");
    setAttachment(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewIsPdf(false);
    setFileName("");
    setScanFailed(false);
  }

  function resetAndClose() {
    resetForm();
    onOpenChange(false);
  }

  function applyCurrency(cur: string) {
    setCurrency(cur);
    if (cur === "LAK") {
      setExchangeRate("1");
      return;
    }
    const found = trip.exchangeRates?.find((r) => r.currency === cur);
    setExchangeRate(found ? String(found.rate) : "1");
  }

  async function handleFile(file: File) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setPreviewIsPdf(file.type.toLowerCase().includes("pdf"));
    setFileName(file.name);
    setScanFailed(false);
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

      setAttachment({ fileType: file.type, fileUrl: uploadInfo.objectPath });

      try {
        const scan = await scanReceipt.mutateAsync({
          data: { objectPath: uploadInfo.objectPath },
        });
        if (scan.amount != null) setAmountPaid(String(scan.amount));
        if (scan.currency) applyCurrency(scan.currency.toUpperCase());
        if (scan.date) setExpenseDate(clampDate(scan.date, minDate, maxDate));
        if (scan.merchant && !description) setDescription(scan.merchant);
        toast({
          title: "ສະແກນສຳເລັດ",
          description: "ກວດກາ ແລະ ແກ້ໄຂຂໍ້ມູນຕາມຕ້ອງການ.",
        });
      } catch {
        setScanFailed(true);
      }
    } catch {
      toast({
        variant: "destructive",
        title: "ອັບໂຫຼດບໍ່ສຳເລັດ",
        description: "ບໍ່ສາມາດອັບໂຫຼດໄຟລ໌ໄດ້. ກະລຸນາລອງໃໝ່.",
      });
    } finally {
      setUploading(false);
    }
  }

  const amountLak = useMemo(() => {
    const paid = parseFloat(amountPaid) || 0;
    const rate = parseFloat(exchangeRate) || 0;
    return Math.round(paid * rate);
  }, [amountPaid, exchangeRate]);

  const formatMoney = (val: number) =>
    new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";

  function handleSubmit() {
    if (!description.trim()) {
      toast({ variant: "destructive", title: "ກະລຸນາປ້ອນລາຍລະອຽດ" });
      return;
    }
    if (!amountPaid || parseFloat(amountPaid) <= 0) {
      toast({ variant: "destructive", title: "ກະລຸນາປ້ອນຈຳນວນເງິນ" });
      return;
    }
    if (mode === "nobill" && !remark.trim()) {
      toast({ variant: "destructive", title: "ກະລຸນາປ້ອນໝາຍເຫດ", description: "ລາຍການບໍ່ມີບິນຕ້ອງມີໝາຍເຫດ." });
      return;
    }

    createExpense.mutate({
      tripId: trip.id,
      data: {
        categoryId: categoryId ? Number(categoryId) : null,
        expenseDate: new Date(expenseDate).toISOString(),
        description: description.trim(),
        amountPaid: parseFloat(amountPaid),
        currency,
        exchangeRate: parseFloat(exchangeRate) || 1,
        isNoBill: mode === "nobill",
        remark: remark.trim() || undefined,
        attachments: mode === "scan" && attachment ? [attachment] : undefined,
      },
    });
  }

  async function handleRetryScan() {
    if (!attachment?.fileUrl) return;
    try {
      const scan = await scanReceipt.mutateAsync({
        data: { objectPath: attachment.fileUrl },
      });
      if (scan.amount != null) setAmountPaid(String(scan.amount));
      if (scan.currency) applyCurrency(scan.currency.toUpperCase());
      if (scan.date) setExpenseDate(clampDate(scan.date, minDate, maxDate));
      if (scan.merchant && !description) setDescription(scan.merchant);
      setScanFailed(false);
      toast({
        title: "ສະແກນສຳເລັດ",
        description: "ກວດກາ ແລະ ແກ້ໄຂຂໍ້ມູນຕາມຕ້ອງການ.",
      });
    } catch {
      setScanFailed(true);
    }
  }

  const isBusy = uploading || createExpense.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : resetAndClose())}>
      <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>ເພີ່ມຄ່າໃຊ້ຈ່າຍ</DialogTitle>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)} className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="scan" data-testid="tab-scan">
              <Camera className="w-4 h-4 mr-1.5" /> ສະແກນບິນ
            </TabsTrigger>
            <TabsTrigger value="nobill" data-testid="tab-nobill">
              <Receipt className="w-4 h-4 mr-1.5" /> ບໍ່ມີບິນ
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="space-y-4 mt-2">
          {mode === "scan" && (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                data-testid="input-receipt-file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                }}
              />
              {previewUrl ? (
                <div className="relative">
                  {previewIsPdf ? (
                    <div className="w-full h-40 rounded-xl border bg-muted flex flex-col items-center justify-center gap-2 px-3">
                      <FileText className="w-10 h-10 text-primary" />
                      <span className="text-xs text-muted-foreground truncate max-w-full">
                        {fileName || "ເອກະສານ PDF"}
                      </span>
                    </div>
                  ) : (
                    <img
                      src={previewUrl}
                      alt="receipt"
                      className="w-full h-40 object-cover rounded-xl border"
                    />
                  )}
                  {uploading && (
                    <div className="absolute inset-0 bg-black/40 rounded-xl flex items-center justify-center text-white gap-2 text-sm">
                      <Spinner className="w-5 h-5" /> ກຳລັງສະແກນ...
                    </div>
                  )}
                  {!uploading && attachment && (
                    <div className="absolute top-2 right-2 bg-primary text-primary-foreground rounded-full p-1">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full mt-2"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    ເລືອກໄຟລ໌ໃໝ່
                  </Button>
                  {scanFailed && !uploading && (
                    <div className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="scan-failed-notice">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                        <span>ສະແກນໃບບິນບໍ່ສຳເລັດ — ກະລຸນາປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ.</span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2 w-full border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={handleRetryScan}
                        disabled={scanReceipt.isPending}
                        data-testid="button-retry-scan"
                      >
                        {scanReceipt.isPending ? (
                          <><Spinner className="w-3.5 h-3.5 mr-1.5" /> ກຳລັງສະແກນ...</>
                        ) : (
                          "ສະແກນຄືນໃໝ່"
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-32 border-2 border-dashed rounded-xl flex flex-col items-center justify-center gap-2 text-muted-foreground hover:bg-muted/50"
                >
                  <Camera className="w-7 h-7" />
                  <span className="text-sm">ຖ່າຍຮູບ ຫຼື ເລືອກໄຟລ໌ (ຮູບ/PDF)</span>
                </button>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label>ໝວດໝູ່</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger data-testid="select-category">
                <SelectValue placeholder="ເລືອກໝວດໝູ່ (ບໍ່ບັງຄັບ)" />
              </SelectTrigger>
              <SelectContent>
                {trip.categories?.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>
                    {c.categoryName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>ລາຍລະອຽດ *</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="ເຊັ່ນ: ຄ່າອາຫານທ່ຽງ"
              data-testid="input-description"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>ຈຳນວນເງິນ *</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={amountPaid}
                onChange={(e) => setAmountPaid(e.target.value)}
                placeholder="0"
                data-testid="input-amount"
              />
            </div>
            <div className="space-y-2">
              <Label>ສະກຸນເງິນ</Label>
              <Select value={currency} onValueChange={applyCurrency}>
                <SelectTrigger data-testid="select-currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencyOptions.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {currency !== "LAK" && (
            <div className="space-y-2">
              <Label>ອັດຕາແລກປ່ຽນ (1 {currency} = ? ₭)</Label>
              <Input
                type="number"
                inputMode="decimal"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                data-testid="input-rate"
              />
            </div>
          )}

          <div className="bg-muted rounded-xl p-3 flex justify-between items-center">
            <span className="text-sm text-muted-foreground">ລວມເປັນກີບ</span>
            <span className="text-lg font-bold" data-testid="text-amount-lak">
              {formatMoney(amountLak)}
            </span>
          </div>

          <div className="space-y-2">
            <Label>ວັນທີ</Label>
            <Input
              type="date"
              value={expenseDate}
              min={minDate}
              max={maxDate}
              onChange={(e) => setExpenseDate(clampDate(e.target.value, minDate, maxDate))}
              data-testid="input-date"
            />
          </div>

          <div className="space-y-2">
            <Label>ໝາຍເຫດ {mode === "nobill" && <span className="text-destructive">*</span>}</Label>
            <Textarea
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder={mode === "nobill" ? "ເຫດຜົນທີ່ບໍ່ມີບິນ (ບັງຄັບ)" : "ໝາຍເຫດເພີ່ມເຕີມ (ບໍ່ບັງຄັບ)"}
              rows={2}
              data-testid="input-remark"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            className="w-full h-11"
            onClick={handleSubmit}
            disabled={isBusy}
            data-testid="button-save-expense"
          >
            {createExpense.isPending ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກ"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
