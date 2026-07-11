import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  useRequestUploadUrl,
  useScanReceipt,
  useCreateExternalExpense,
  useUpdateExternalExpense,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  type ExternalExpense,
  type ExternalExchangeRate,
  type ExternalAttachmentInput,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { externalExpenseTypeKey } from "@/lib/externalExpenseTypes";
import { storageUrl } from "@/lib/storage";
import {
  getCurrencySymbol,
  formatAmountInput,
  parseAmountInput,
  TIME_SLOTS,
  type TimeSlot,
} from "@workspace/currency";
import { FileText, X, Save } from "lucide-react";

/** Number of days in a trip, inclusive of start and end. */
function tripDayCount(start: string, end: string): number {
  const s = new Date(`${start.split("T")[0]}T00:00:00`).getTime();
  const e = new Date(`${end.split("T")[0]}T00:00:00`).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

function addDaysShort(start: string, offset: number): string {
  const d = new Date(`${start.split("T")[0]}T00:00:00`);
  d.setDate(d.getDate() + offset);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/** Trip start plus offset days, as a local YYYY-MM-DD string. */
function addDaysISO(start: string, offset: number): string {
  const d = new Date(`${start.split("T")[0]}T00:00:00`);
  d.setDate(d.getDate() + offset);
  if (isNaN(d.getTime())) return todayInput();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildRateMap(rates: ExternalExchangeRate[]): Map<string, number> {
  const m = new Map<string, number>([["LAK", 1]]);
  for (const r of rates) if (r.rate > 0) m.set(r.currency, r.rate);
  return m;
}

function todayInput(): string {
  return new Date().toISOString().split("T")[0];
}

interface AttItem {
  attachment: ExternalAttachmentInput;
  previewUrl: string;
  isPdf: boolean;
  fileName: string;
}

interface Props {
  tripId: number;
  tripStartDate: string;
  tripEndDate: string;
  baseCurrency: string;
  exchangeRates: ExternalExchangeRate[];
  /** Whether the plan has a credit card configured — shows the Cash/Credit
   *  payment-method chips. Legacy expenses without a method count as Cash. */
  hasCreditCard?: boolean;
  expense?: ExternalExpense | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MAX_ATTACHMENTS = 5;

export default function ExternalExpenseModal({
  tripId,
  tripStartDate,
  tripEndDate,
  baseCurrency,
  exchangeRates,
  hasCreditCard = false,
  expense,
  open,
  onOpenChange,
}: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const requestUpload = useRequestUploadUrl();
  const scanReceipt = useScanReceipt();
  const createExpense = useCreateExternalExpense();
  const updateExpense = useUpdateExternalExpense();

  const rateMap = useMemo(() => buildRateMap(exchangeRates), [exchangeRates]);

  // Currencies the user may record an expense in: the trip's base currency
  // first, then LAK, then every other currency with a usable configured rate.
  // In edit mode the expense's saved currency is kept selectable even if its
  // rate was removed (save stays blocked by the no-rate guard until fixed).
  const currencyOptions = useMemo(() => {
    const base =
      baseCurrency && baseCurrency.trim() !== "" ? baseCurrency : "LAK";
    const opts = [base, "LAK", ...rateMap.keys()];
    if (expense) opts.push(expense.currency);
    return opts.filter((c, i, arr) => arr.indexOf(c) === i);
  }, [baseCurrency, rateMap, expense]);
  // Credit-card spending always happens in the trip's base currency (the card
  // is a base-currency funding source), so the picker is locked while the
  // Credit payment method is selected.
  const effectiveBase =
    baseCurrency && baseCurrency.trim() !== "" ? baseCurrency : "LAK";
  const dayCount = useMemo(
    () => tripDayCount(tripStartDate, tripEndDate),
    [tripStartDate, tripEndDate],
  );

  // Tracks whether the exchange rate carries a saved historical value (edit
  // mode). When true, incoming fresh rates must NOT clobber it. Reset whenever
  // the rate is auto-applied from the rate map.
  const manualRateRef = useRef(false);

  const [category, setCategory] = useState("");
  // A trip day is always required — default to Day 1 (trip start).
  const [dayNumber, setDayNumber] = useState<number | null>(1);
  const [timeSlot, setTimeSlot] = useState<TimeSlot | null>(null);
  const [expenseDate, setExpenseDate] = useState(todayInput());
  const [amountPaid, setAmountPaid] = useState("");
  // Currency defaults to the trip's base currency; when the plan has more than
  // one usable currency (base + LAK + rated currencies) a compact picker lets
  // the user switch, and the exchange rate follows from the trip's rate table.
  const [currency, setCurrency] = useState("LAK");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [description, setDescription] = useState("");
  // How the expense was paid. Defaults to CASH; only selectable when the plan
  // has a credit card (the server rejects CREDIT_CARD otherwise).
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CREDIT_CARD">(
    "CASH",
  );
  const [attachments, setAttachments] = useState<AttItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [noRateWarning, setNoRateWarning] = useState(false);
  // Full-size preview of an in-form image attachment (tap a thumbnail).
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const attachInputRef = useRef<HTMLInputElement>(null);
  // True when the expense already had attachments at the moment the modal was
  // opened (edit mode). The auto-scan only fires for the very first file of a
  // fresh, empty form — never when re-editing an expense that has receipts.
  const hadAttachmentsOnOpen = useRef(false);

  const isEdit = !!expense;

  useEffect(() => {
    if (!open) return;
    if (expense) {
      // Normalize legacy label-stored categories to their stable type key so
      // chip selection and saving are language-independent.
      setCategory(externalExpenseTypeKey(expense.category) ?? expense.category);
      setDayNumber(expense.dayNumber ?? 1);
      setTimeSlot(
        expense.timeSlot && TIME_SLOTS.includes(expense.timeSlot as TimeSlot)
          ? (expense.timeSlot as TimeSlot)
          : null,
      );
      setExpenseDate(
        expense.expenseDate.includes("T")
          ? expense.expenseDate.split("T")[0]
          : expense.expenseDate,
      );
      setAmountPaid(String(expense.amountPaid));
      setCurrency(expense.currency);
      setExchangeRate(String(expense.exchangeRate));
      setDescription(expense.remark ?? "");
      // Legacy expenses have no stored payment method — they count as Cash.
      setPaymentMethod(
        expense.paymentMethod === "CREDIT_CARD" ? "CREDIT_CARD" : "CASH",
      );
      // The saved rate is the historical rate this expense was recorded at;
      // treat it as a manual value so incoming live rates don't overwrite it.
      manualRateRef.current = true;
      setAttachments(
        expense.attachments.map((a) => ({
          attachment: { fileType: a.fileType, fileUrl: a.fileUrl },
          // Saved receipts are served through the API storage route (the raw
          // object path is not reachable from the app's base path).
          previewUrl: storageUrl(a.fileUrl),
          isPdf: a.fileType.toLowerCase().includes("pdf"),
          fileName: t.external.attachedFile,
        })),
      );
      hadAttachmentsOnOpen.current = expense.attachments.length > 0;
      // If the currency this expense was recorded in no longer has a configured
      // rate on the trip (the owner removed it), block save until the currency
      // has a valid rate — never let a foreign expense keep an unvalidated rate.
      const savedRate = rateMap.get(expense.currency);
      setNoRateWarning(
        expense.currency !== "LAK" && !(savedRate != null && savedRate > 0),
      );
    } else {
      setCategory("");
      setDayNumber(1);
      setTimeSlot(null);
      setExpenseDate(todayInput());
      setAmountPaid("");
      setDescription("");
      setPaymentMethod("CASH");
      // Currency defaults to the trip's own currency so external users never
      // have to pick it; the trip's live rate for that currency is applied.
      const initCur =
        baseCurrency && baseCurrency.trim() !== "" ? baseCurrency : "LAK";
      setCurrency(initCur);
      const initRate = rateMap.get(initCur);
      if (initCur === "LAK") {
        setExchangeRate("1");
        setNoRateWarning(false);
      } else if (initRate != null && initRate > 0) {
        setExchangeRate(String(initRate));
        setNoRateWarning(false);
      } else {
        setExchangeRate("1");
        setNoRateWarning(true);
      }
      manualRateRef.current = false;
      setAttachments([]);
      hadAttachmentsOnOpen.current = false;
    }
    setLightboxUrl(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense]);

  // When fresh exchange rates flow in while the modal is open and a non-LAK
  // currency is selected, refresh the rate + kip total — unless the value is a
  // saved historical rate from edit mode.
  useEffect(() => {
    if (!open) return;
    if (currency === "LAK") return;
    if (manualRateRef.current) return;
    const r = rateMap.get(currency);
    if (r != null && r > 0) {
      setExchangeRate(String(r));
      setNoRateWarning(false);
    } else {
      // The trip currency lost its configured rate while the modal was open.
      // There is no manual-rate field to recover, so block save rather than
      // silently storing a corrupt 1:1 conversion.
      setNoRateWarning(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateMap]);

  /** Switch the expense currency, applying the trip's live rate for it. */
  function handleCurrencyChange(next: string) {
    setCurrency(next);
    // A picked currency always uses the trip's configured rate — never a
    // stale saved one — so clear the manual-rate hold from edit mode.
    manualRateRef.current = false;
    if (next === "LAK") {
      setExchangeRate("1");
      setNoRateWarning(false);
      return;
    }
    const r = rateMap.get(next);
    if (r != null && r > 0) {
      setExchangeRate(String(r));
      setNoRateWarning(false);
    } else {
      setExchangeRate("1");
      setNoRateWarning(true);
    }
  }

  function isAllowedFile(f: File): boolean {
    return f.type.startsWith("image/") || f.type.toLowerCase().includes("pdf");
  }

  function removeAttachment(index: number) {
    setAttachments((prev) => {
      const item = prev[index];
      if (item && item.previewUrl.startsWith("blob:"))
        URL.revokeObjectURL(item.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
    if (attachInputRef.current) attachInputRef.current.value = "";
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      toast({ variant: "destructive", title: t.external.maxAttachments(MAX_ATTACHMENTS) });
      return;
    }
    const allowed = picked.filter(isAllowedFile);
    if (allowed.length < picked.length) {
      toast({ variant: "destructive", title: t.external.onlyImagesPdf });
    }
    const toUpload = allowed.slice(0, room);
    if (toUpload.length === 0) return;

    // The auto-scan fires only for the very first receipt of a fresh, empty
    // form — mirroring the mobile sheet — so a scan never clobbers values the
    // user (or a previous scan) already filled in.
    const wasEmpty = attachments.length === 0 && !hadAttachmentsOnOpen.current;

    const uploaded: AttItem[] = [];
    setUploading(true);
    try {
      for (const file of toUpload) {
        const uploadInfo = await requestUpload.mutateAsync({
          data: { name: file.name, size: file.size, contentType: file.type },
        });
        const putRes = await fetch(uploadInfo.uploadURL, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!putRes.ok) throw new Error("upload failed");
        uploaded.push({
          attachment: { fileType: file.type, fileUrl: uploadInfo.objectPath },
          previewUrl: URL.createObjectURL(file),
          isPdf: file.type.toLowerCase().includes("pdf"),
          fileName: file.name,
        });
      }
      setAttachments((prev) => [...prev, ...uploaded]);
      toast({ title: t.external.uploadSuccess, description: t.external.attachedCount(uploaded.length) });
    } catch {
      uploaded.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      toast({ variant: "destructive", title: t.external.uploadFail });
    } finally {
      setUploading(false);
    }
    if (wasEmpty && uploaded.length > 0) {
      await runScan(uploaded[0].attachment.fileUrl);
    }
  }

  /** OCR the freshly uploaded receipt and prefill any still-empty fields. */
  async function runScan(objectPath: string) {
    setScanning(true);
    try {
      const scan = await scanReceipt.mutateAsync({ data: { objectPath } });
      // Never clobber an amount the user already typed before attaching.
      if (scan.amount != null) {
        const scanned = String(scan.amount);
        setAmountPaid((prev) => (prev.trim() === "" ? scanned : prev));
      }
      // Only adopt the scanned currency when the trip can actually convert it
      // (base currency, LAK, or a configured rate) — otherwise the picker
      // would show a currency that blocks saving with no way to fix the rate.
      if (scan.currency) {
        const cur = scan.currency.toUpperCase();
        const r = rateMap.get(cur);
        if (cur === "LAK" || (r != null && r > 0)) handleCurrencyChange(cur);
      }
      if (scan.date) setExpenseDate(scan.date);
      if (scan.suggestedType) {
        const suggested = scan.suggestedType;
        setCategory((prev) => prev || suggested);
      }
      const detail = scan.description ?? scan.merchant;
      if (detail) setDescription((prev) => prev || detail);
      toast({
        title: t.external.scanSuccess,
        description: t.external.scanSuccessDesc,
      });
    } catch {
      toast({
        variant: "destructive",
        title: t.external.scanFail,
        description: t.external.scanFailDesc,
      });
    } finally {
      setScanning(false);
    }
  }

  async function handleSubmit() {
    if (!category.trim()) {
      toast({ variant: "destructive", title: t.external.enterCategory });
      return;
    }
    const paid = parseFloat(amountPaid);
    if (!(paid >= 0) || amountPaid.trim() === "") {
      toast({ variant: "destructive", title: t.external.enterAmount });
      return;
    }
    const rate = parseFloat(exchangeRate);
    if (!(rate > 0)) {
      toast({ variant: "destructive", title: t.external.rateInvalid });
      return;
    }
    if (noRateWarning) {
      toast({
        variant: "destructive",
        title: t.external.noRateWarning(currency),
      });
      return;
    }

    // Recording an expense IS the activity, so the date is derived from the
    // chosen trip day (or defaults to today when no day is selected).
    const finalDate =
      dayNumber != null ? addDaysISO(tripStartDate, dayNumber - 1) : expenseDate;

    const payload = {
      activityId: null,
      // Store the stable type key (never the localized label) so the tag can
      // be rendered in whichever language the viewer has selected.
      category: externalExpenseTypeKey(category) ?? category.trim(),
      dayNumber,
      timeSlot,
      expenseDate: finalDate,
      amountPaid: paid,
      currency,
      exchangeRate: rate,
      remark: description.trim() || null,
      attachments: attachments.map((a) => a.attachment),
      // Only send CREDIT_CARD when the plan actually has a card; otherwise
      // always send CASH so an edit on a plan whose card was removed heals
      // the expense back to cash instead of tripping the server guard.
      paymentMethod: hasCreditCard ? paymentMethod : ("CASH" as const),
    };

    try {
      if (isEdit && expense) {
        await updateExpense.mutateAsync({ expenseId: expense.id, data: payload });
      } else {
        await createExpense.mutateAsync({ tripId, data: payload });
      }
      await qc.invalidateQueries({ queryKey: getGetExternalTripQueryKey(tripId) });
      await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      toast({ title: isEdit ? t.external.editSuccess : t.external.saveSuccess });
      onOpenChange(false);
    } catch {
      toast({ variant: "destructive", title: t.external.saveFail });
    }
  }

  const busy =
    createExpense.isPending || updateExpense.isPending || uploading || scanning;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? t.external.editExpenseTitle : t.external.newExpenseTitle}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* 1. Photo upload — up to 5 images/PDFs, plain upload only */}
          <input
            ref={attachInputRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <button
            type="button"
            data-testid="button-external-attach"
            onClick={() => attachInputRef.current?.click()}
            disabled={busy}
            className="w-full h-11 rounded-xl border border-border flex items-center justify-center gap-2 text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            {t.external.attachFile}
          </button>

          <p
            data-testid="text-external-attach-hint"
            className="text-center text-[11px] text-muted-foreground"
          >
            {t.external.attachmentsHint(attachments.length, MAX_ATTACHMENTS)}
          </p>

          {(uploading || scanning) && (
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
              {scanning ? t.external.scanning : t.external.uploading}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((a, i) => (
                <div
                  key={i}
                  className="relative w-16 h-16 rounded-lg border border-border overflow-hidden bg-muted"
                >
                  {/* Tap the thumbnail to preview: images open the in-form
                      lightbox, PDFs open in a new tab. */}
                  <button
                    type="button"
                    data-testid={`form-attachment-${i}`}
                    onClick={() =>
                      a.isPdf
                        ? window.open(a.previewUrl, "_blank", "noopener")
                        : setLightboxUrl(a.previewUrl)
                    }
                    className="w-full h-full flex items-center justify-center"
                  >
                    {a.isPdf ? (
                      <FileText className="h-6 w-6 text-muted-foreground" />
                    ) : (
                      <img
                        src={a.previewUrl}
                        alt={a.fileName}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeAttachment(i)}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* 2. Day picker — which day of the trip this expense belongs to */}
          {dayCount > 0 && (
            <div className="space-y-2">
              <Label>{t.external.dayLabel}</Label>
              <Select
                value={String(dayNumber ?? 1)}
                onValueChange={(v) => setDayNumber(Number(v))}
              >
                <SelectTrigger data-testid="select-external-day">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {t.external.dayOption(d, addDaysShort(tripStartDate, d - 1))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* 3. Time slot chips */}
          <div className="space-y-2">
            <Label>{t.external.slotLabel}</Label>
            <div className="flex gap-2">
              {TIME_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  data-testid={`chip-slot-${slot}`}
                  onClick={() =>
                    setTimeSlot((cur) => (cur === slot ? null : slot))
                  }
                  className={`flex-1 h-10 rounded-xl border text-sm font-medium transition-colors ${
                    timeSlot === slot
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {slot === "morning"
                    ? t.external.slotMorning
                    : slot === "noon"
                      ? t.external.slotNoon
                      : t.external.slotNight}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Type chips — set the expense category */}
          <div className="space-y-2">
            <Label>{t.external.expenseTypeLabel}</Label>
            <div className="flex flex-wrap gap-2">
              {t.external.expenseTypes.map((type) => (
                <button
                  key={type.key}
                  type="button"
                  data-testid={`chip-type-${type.key}`}
                  onClick={() => setCategory(type.key)}
                  className={`px-3 h-9 rounded-full border text-sm font-medium transition-colors ${
                    category === type.key
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Description — free text detail (e.g. "Burger King") */}
          <div className="space-y-2">
            <Label htmlFor="ext-description">{t.external.descLabel}</Label>
            <Input
              id="ext-description"
              data-testid="input-external-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.external.descPlaceholder}
            />
          </div>

          {/* 6. Amount — currency defaults to the trip's own currency; when the
              plan has more than one usable currency a picker is shown so the
              expense can be recorded in any of them. */}
          <div className="space-y-2">
            <Label htmlFor="ext-amount">{t.external.amountLabel}</Label>
            <div className="flex items-center gap-2">
              <Input
                id="ext-amount"
                data-testid="input-external-amount"
                value={formatAmountInput(amountPaid)}
                onChange={(e) =>
                  setAmountPaid(parseAmountInput(e.target.value))
                }
                inputMode="decimal"
                placeholder="0"
                className="flex-1"
              />
              {currencyOptions.length > 1 && paymentMethod !== "CREDIT_CARD" ? (
                <Select value={currency} onValueChange={handleCurrencyChange}>
                  <SelectTrigger
                    data-testid="select-external-currency"
                    className="w-32 shrink-0"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencyOptions.map((c) => (
                      <SelectItem key={c} value={c}>
                        {getCurrencySymbol(c)} {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span
                  data-testid="text-external-currency"
                  className="shrink-0 text-sm font-medium text-muted-foreground"
                >
                  {getCurrencySymbol(currency)} {currency}
                </span>
              )}
            </div>
          </div>

          {/* 6b. Payment method — Cash vs Credit card, shown ONLY when the
              plan has a credit card configured. Plans without a card keep the
              pinned 7-item form shape unchanged. */}
          {hasCreditCard && (
            <div className="space-y-2">
              <Label>{t.external.paymentMethodLabel}</Label>
              <div className="flex gap-2">
                <button
                  type="button"
                  data-testid="chip-pay-cash"
                  onClick={() => setPaymentMethod("CASH")}
                  className={`flex-1 h-10 rounded-xl border text-sm font-medium transition-colors ${
                    paymentMethod === "CASH"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {t.external.payCash}
                </button>
                <button
                  type="button"
                  data-testid="chip-pay-credit"
                  onClick={() => {
                    setPaymentMethod("CREDIT_CARD");
                    // Card spend is recorded in the base currency only.
                    if (currency !== effectiveBase)
                      handleCurrencyChange(effectiveBase);
                  }}
                  className={`flex-1 h-10 rounded-xl border text-sm font-medium transition-colors ${
                    paymentMethod === "CREDIT_CARD"
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {t.external.payCredit}
                </button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          {/* 7. Save */}
          <button
            onClick={handleSubmit}
            disabled={busy}
            data-testid="button-external-save-expense"
            className="w-full h-11 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-50"
          >
            {busy ? (
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {isEdit ? t.external.saveExpenseEdit : t.external.save}
          </button>
        </DialogFooter>
      </DialogContent>

      {/* Full-size preview of an in-form image attachment */}
      <Dialog
        open={lightboxUrl !== null}
        onOpenChange={(o) => {
          if (!o) setLightboxUrl(null);
        }}
      >
        <DialogContent
          className="max-w-3xl p-2"
          data-testid="dialog-form-receipt-lightbox"
        >
          {lightboxUrl && (
            <img
              src={lightboxUrl}
              alt=""
              className="max-h-[80vh] w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
