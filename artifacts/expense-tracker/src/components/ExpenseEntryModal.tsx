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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import {
  Camera,
  Receipt,
  CheckCircle2,
  FileText,
  AlertTriangle,
  Save,
  DollarSign,
} from "lucide-react";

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
  const [budgetAmount, setBudgetAmount] = useState("");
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
    setBudgetAmount("");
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

  const remaining = useMemo(() => {
    const budget = parseFloat(budgetAmount) || 0;
    const actual = parseFloat(amountPaid) || 0;
    return budget - actual;
  }, [budgetAmount, amountPaid]);

  const hasBudget = budgetAmount !== "" && parseFloat(budgetAmount) > 0;

  // Advance Cash (Category V) — balance display and warning
  const advanceCash = useMemo(
    () =>
      (trip.categories ?? [])
        .filter((c) => c.categoryName.startsWith("V."))
        .reduce((s, c) => s + c.allocatedAmountLak, 0),
    [trip.categories],
  );
  const currentAdvanceBalance = advanceCash - (trip.totalSpent ?? 0);
  const exceedsAdvance =
    advanceCash > 0 && amountLak > 0 && amountLak > currentAdvanceBalance;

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
        budgetAmount: budgetAmount ? parseFloat(budgetAmount) : undefined,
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
      <DialogContent className="max-w-lg max-h-[92dvh] overflow-y-auto p-0 border border-border bg-card">
        <div className="relative overflow-hidden rounded-[inherit]">
          {/* Neon glow orb */}
          <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[#E8FF00] opacity-[0.12] blur-[80px]" />

          <div className="relative z-10 p-6 space-y-5">
            {/* Header */}
            <DialogHeader className="text-left">
              <div className="flex items-center gap-3 pb-4 border-b border-white/10">
                <div className="p-2.5 bg-[#E8FF00]/10 rounded-xl text-[#E8FF00] shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold leading-tight text-white">
                    ຟອມບັນທຶກງົບປະມານ &amp; ສະສາງ
                  </DialogTitle>
                  <p className="text-xs text-white/40 mt-0.5">ອັບເດດລາຍຈ່າຍຕາມແຜນການເດີນທາງ</p>
                </div>
              </div>
            </DialogHeader>

            {/* Mode toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("scan")}
                data-testid="tab-scan"
                className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                  mode === "scan"
                    ? "bg-[#E8FF00]/10 border-[#E8FF00]/40 text-[#E8FF00]"
                    : "bg-white/5 border-white/10 text-white/60 hover:bg-[#E8FF00]/5 hover:border-[#E8FF00]/20 hover:text-[#E8FF00]/60"
                }`}
              >
                <Camera className="w-4 h-4" /> ສະແກນບິນ
              </button>
              <button
                type="button"
                onClick={() => setMode("nobill")}
                data-testid="tab-nobill"
                className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                  mode === "nobill"
                    ? "bg-[#E8FF00]/10 border-[#E8FF00]/40 text-[#E8FF00]"
                    : "bg-white/5 border-white/10 text-white/60 hover:bg-[#E8FF00]/5 hover:border-[#E8FF00]/20 hover:text-[#E8FF00]/60"
                }`}
              >
                <Receipt className="w-4 h-4" /> ບໍ່ມີບິນ
              </button>
            </div>

            {/* Receipt upload zone */}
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
                      <div className="w-full h-36 rounded-xl border border-white/10 bg-white/5 flex flex-col items-center justify-center gap-2 px-3">
                        <FileText className="w-9 h-9 text-[#E8FF00]" />
                        <span className="text-xs text-white/50 truncate max-w-full">
                          {fileName || "ເອກະສານ PDF"}
                        </span>
                      </div>
                    ) : (
                      <img
                        src={previewUrl}
                        alt="receipt"
                        className="w-full h-36 object-cover rounded-xl border border-white/10"
                      />
                    )}
                    {uploading && (
                      <div className="absolute inset-0 bg-black/60 rounded-xl flex items-center justify-center text-white gap-2 text-sm">
                        <Spinner className="w-5 h-5" /> ກຳລັງສະແກນ...
                      </div>
                    )}
                    {!uploading && attachment && (
                      <div className="absolute top-2 right-2 bg-[#E8FF00] text-black rounded-full p-0.5">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="w-full mt-2 py-2 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all disabled:opacity-50"
                    >
                      ເລືອກໄຟລ໌ໃໝ່
                    </button>
                    {scanFailed && !uploading && (
                      <div className="mt-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400" data-testid="scan-failed-notice">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>ສະແກນໃບບິນບໍ່ສຳເລັດ — ກະລຸນາປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ.</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleRetryScan}
                          disabled={scanReceipt.isPending}
                          data-testid="button-retry-scan"
                          className="mt-2 w-full py-1.5 rounded-lg border border-red-500/30 text-red-400 text-sm hover:bg-red-500/10 transition-all disabled:opacity-50"
                        >
                          {scanReceipt.isPending ? (
                            <span className="flex items-center justify-center gap-1.5"><Spinner className="w-3.5 h-3.5" /> ກຳລັງສະແກນ...</span>
                          ) : (
                            "ສະແກນຄືນໃໝ່"
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full h-28 border-2 border-dashed border-[#E8FF00]/25 rounded-xl flex flex-col items-center justify-center gap-2 text-[#E8FF00]/50 hover:border-[#E8FF00]/50 hover:bg-[#E8FF00]/5 hover:text-[#E8FF00]/70 transition-all"
                  >
                    <Camera className="w-7 h-7" />
                    <span className="text-sm">ຖ່າຍຮູບ ຫຼື ເລືອກໄຟລ໌ (ຮູບ/PDF)</span>
                  </button>
                )}
              </div>
            )}

            {/* Category */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">ໝວດໝູ່ຫຼັກ (Main Category)</Label>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger className="expense-modal-input" data-testid="select-category">
                  <SelectValue placeholder="ເລືອກໝວດໝູ່ (ບໍ່ບັງຄັບ)" />
                </SelectTrigger>
                <SelectContent className="bg-[#111] border-white/10 text-white">
                  {trip.categories?.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)} className="focus:bg-[#E8FF00]/10 focus:text-[#E8FF00]">
                      {c.categoryName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Sub-item detail */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">ເນື້ອໃນ / ລາຍການຍ່ອຍ *</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="ຕົວຢ່າງ: ຄ່າເຮັດວີຊ່າ ໃຫ້ຫົວໜ້າ ແລະ ຄອບຄົວ"
                rows={2}
                className="expense-modal-input resize-none"
                data-testid="input-description"
              />
            </div>

            {/* Currency + Budget + Actual — frosted inner panel */}
            <div className="rounded-xl border border-white/5 bg-black/20 p-4 space-y-3">
              <p className="text-xs text-white/40 uppercase tracking-wide font-medium">ສະກຸນເງິນ &amp; ມູນຄ່າ</p>
              <div className="grid grid-cols-3 gap-3">
                {/* Currency */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">ສະກຸນເງິນ</Label>
                  <Select value={currency} onValueChange={applyCurrency}>
                    <SelectTrigger className="expense-modal-input text-[#E8FF00] font-bold text-center" data-testid="select-currency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#111] border-white/10 text-white">
                      {currencyOptions.map((c) => (
                        <SelectItem key={c} value={c} className="focus:bg-[#E8FF00]/10 focus:text-[#E8FF00]">
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {/* Budget */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">ງົບປະມານ</Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/30" />
                    <Input
                      type="number"
                      inputMode="decimal"
                      value={budgetAmount}
                      onChange={(e) => setBudgetAmount(e.target.value)}
                      placeholder="0.00"
                      className="expense-modal-input pl-7"
                      data-testid="input-budget-amount"
                    />
                  </div>
                </div>
                {/* Actual */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">ຈ່າຍຕົວຈິງ *</Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/30" />
                    <Input
                      type="number"
                      inputMode="decimal"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      placeholder="0.00"
                      className="expense-modal-input pl-7"
                      data-testid="input-amount"
                    />
                  </div>
                </div>
              </div>

              {/* Exchange rate row */}
              {currency !== "LAK" && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">ອັດຕາແລກປ່ຽນ (1 {currency} = ? ₭)</Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="expense-modal-input"
                    data-testid="input-rate"
                  />
                </div>
              )}

              {/* LAK equivalent */}
              <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-white/5">
                <span className="text-xs text-white/40">ລວມເປັນກີບ</span>
                <span className="text-sm font-bold text-white" data-testid="text-amount-lak">
                  {formatMoney(amountLak)}
                </span>
              </div>

              {/* Advance Cash balance — only shown when trip has Category V */}
              {advanceCash > 0 && (
                <div
                  className={`flex justify-between items-center px-3 py-2 rounded-lg border ${
                    exceedsAdvance
                      ? "bg-red-500/10 border-red-500/30"
                      : "bg-white/5 border-white/5"
                  }`}
                  data-testid="advance-balance-row"
                >
                  <span className="text-xs text-white/40">ຍອດເງິນແຮຄົງເຫຼືອ</span>
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      exceedsAdvance ? "text-red-400" : "text-[#E8FF00]"
                    }`}
                    data-testid="text-advance-balance"
                  >
                    {formatMoney(currentAdvanceBalance)}
                  </span>
                </div>
              )}

              {/* Warning when this expense would exceed the remaining advance */}
              {exceedsAdvance && (
                <div
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs"
                  data-testid="advance-exceeded-warning"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>ລາຍຈ່າຍນີ້ເກີນຍອດເງິນແຮທີ່ຄົງເຫຼືອ — ຈຳເປັນຕ້ອງເບີກເງິນເພີ່ມ</span>
                </div>
              )}
            </div>

            {/* Remaining + Remark row */}
            <div className="grid grid-cols-2 gap-3">
              {/* Remaining balance */}
              <div className="flex flex-col justify-center px-4 py-3 rounded-xl border border-white/10 bg-white/5">
                <span className="text-xs text-white/40 mb-1">ຍອດຍັງເຫຼືອ</span>
                {hasBudget ? (
                  <span
                    className={`text-lg font-bold ${remaining >= 0 ? "text-green-400" : "text-red-400"}`}
                    data-testid="text-remaining"
                  >
                    {remaining.toLocaleString()} {currency}
                  </span>
                ) : (
                  <span className="text-sm text-white/25 italic">—</span>
                )}
              </div>
              {/* Remark */}
              <div className="space-y-1.5">
                <Label className="text-xs text-white/50">
                  ໝາຍເຫດ {mode === "nobill" && <span className="text-red-400">*</span>}
                </Label>
                <Input
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder={mode === "nobill" ? "ເຫດຜົນ (ບັງຄັບ)" : "ໝາຍເຫດ..."}
                  className="expense-modal-input"
                  data-testid="input-remark"
                />
              </div>
            </div>

            {/* Date */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">ວັນທີ</Label>
              <Input
                type="date"
                value={expenseDate}
                min={minDate}
                max={maxDate}
                onChange={(e) => setExpenseDate(clampDate(e.target.value, minDate, maxDate))}
                className="expense-modal-input"
                data-testid="input-date"
              />
            </div>

            {/* Footer buttons */}
            <DialogFooter className="pt-2 border-t border-white/10">
              <div className="flex flex-col gap-2 w-full">
                <div className="flex gap-3 w-full">
                  {mode === "scan" && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isBusy}
                      className="flex items-center justify-center gap-2 flex-1 bg-[#E8FF00]/5 hover:bg-[#E8FF00]/10 text-[#E8FF00] border border-[#E8FF00]/30 py-2.5 rounded-xl text-sm font-medium transition-all disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4" /> ສະແກນໃບບິນ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={isBusy}
                    data-testid="button-save-expense"
                    className="flex items-center justify-center gap-2 flex-1 bg-[#E8FF00] hover:bg-[#d4e800] text-black shadow-[0_0_15px_rgba(232,255,0,0.25)] py-2.5 rounded-xl text-sm font-bold transition-all hover:scale-[1.02] disabled:opacity-50 disabled:hover:scale-100"
                  >
                    {createExpense.isPending ? (
                      <><Spinner className="w-4 h-4" /> ກຳລັງບັນທຶກ...</>
                    ) : (
                      <><Save className="w-4 h-4" /> ບັນທຶກລາຍການ</>
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  disabled={isBusy}
                  data-testid="button-cancel-expense"
                  className="flex items-center justify-center w-full py-2.5 rounded-xl border border-white/10 bg-white/5 text-white/60 text-sm font-medium hover:bg-white/10 transition-all disabled:opacity-50"
                >
                  ຍົກເລີກ
                </button>
              </div>
            </DialogFooter>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
