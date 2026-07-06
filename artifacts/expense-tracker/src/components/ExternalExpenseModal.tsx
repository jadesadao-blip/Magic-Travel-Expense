import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  useScanReceipt,
  useRequestUploadUrl,
  useCreateExternalExpense,
  useUpdateExternalExpense,
  getGetExternalTripQueryKey,
  getListExternalTripsQueryKey,
  type ExternalActivity,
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import {
  getCurrencySymbol,
  TIME_SLOTS,
  type TimeSlot,
} from "@workspace/currency";
import { Camera, FileText, X, Save } from "lucide-react";

const CURRENCY_OPTIONS = [
  "LAK", "THB", "USD", "VND", "CNY", "EUR", "SGD", "KRW", "JPY", "MYR", "GBP",
];

/** Sentinel value for the "General / no day" day option. */
const NO_DAY = "__no_day__";

/** localStorage key remembering that the day/slot nudge was dismissed. */
const DAY_SLOT_NUDGE_KEY = "ext-day-slot-nudge-dismissed";

function readNudgeDismissed(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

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
  exchangeRates: ExternalExchangeRate[];
  activities: ExternalActivity[];
  expense?: ExternalExpense | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const MAX_ATTACHMENTS = 5;
const NO_ACTIVITY = "__none__";

export default function ExternalExpenseModal({
  tripId,
  tripStartDate,
  tripEndDate,
  exchangeRates,
  activities,
  expense,
  open,
  onOpenChange,
}: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const scanReceipt = useScanReceipt();
  const requestUpload = useRequestUploadUrl();
  const createExpense = useCreateExternalExpense();
  const updateExpense = useUpdateExternalExpense();

  const rateMap = useMemo(() => buildRateMap(exchangeRates), [exchangeRates]);
  const dayCount = useMemo(
    () => tripDayCount(tripStartDate, tripEndDate),
    [tripStartDate, tripEndDate],
  );
  // Currency picker offers the standard list plus any currency the trip owner
  // configured a rate for (e.g. the destination country's own currency).
  const currencyOptions = useMemo(() => {
    const set = new Set<string>(CURRENCY_OPTIONS);
    for (const r of exchangeRates) set.add(r.currency);
    return [...set];
  }, [exchangeRates]);

  // Tracks whether the user has manually edited the exchange rate. When true,
  // incoming fresh rates must NOT clobber their value. Reset to false whenever
  // the rate is auto-applied from the rate map (currency pick / scan).
  const manualRateRef = useRef(false);

  const [category, setCategory] = useState("");
  const [dayNumber, setDayNumber] = useState<number | null>(null);
  const [timeSlot, setTimeSlot] = useState<TimeSlot | null>(null);
  const [activityId, setActivityId] = useState<string>(NO_ACTIVITY);
  const [expenseDate, setExpenseDate] = useState(todayInput());
  const [amountPaid, setAmountPaid] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [remark, setRemark] = useState("");
  const [attachments, setAttachments] = useState<AttItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [noRateWarning, setNoRateWarning] = useState(false);
  const [daySlotNudgeDismissed, setDaySlotNudgeDismissed] = useState(
    () => readNudgeDismissed(DAY_SLOT_NUDGE_KEY),
  );

  function dismissDaySlotNudge() {
    setDaySlotNudgeDismissed(true);
    try {
      localStorage.setItem(DAY_SLOT_NUDGE_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
  }

  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);

  const isEdit = !!expense;

  useEffect(() => {
    if (!open) return;
    if (expense) {
      setCategory(expense.category);
      setDayNumber(expense.dayNumber ?? null);
      setTimeSlot(
        expense.timeSlot && TIME_SLOTS.includes(expense.timeSlot as TimeSlot)
          ? (expense.timeSlot as TimeSlot)
          : null,
      );
      setActivityId(
        expense.activityId != null ? String(expense.activityId) : NO_ACTIVITY,
      );
      setExpenseDate(
        expense.expenseDate.includes("T")
          ? expense.expenseDate.split("T")[0]
          : expense.expenseDate,
      );
      setAmountPaid(String(expense.amountPaid));
      setCurrency(expense.currency);
      setExchangeRate(String(expense.exchangeRate));
      // The saved rate is the historical rate this expense was recorded at;
      // treat it as a manual value so incoming live rates don't overwrite it.
      manualRateRef.current = true;
      setRemark(expense.remark ?? "");
      setAttachments(
        expense.attachments.map((a) => ({
          attachment: { fileType: a.fileType, fileUrl: a.fileUrl },
          previewUrl: a.fileUrl,
          isPdf: a.fileType.toLowerCase().includes("pdf"),
          fileName: t.external.attachedFile,
        })),
      );
      // If the currency this expense was recorded in no longer has a configured
      // rate on the trip (the owner removed it), warn and block save until the
      // user re-enters a rate or corrects the currency — never let a foreign
      // expense keep an unvalidated rate that can't be checked against the trip.
      const savedRate = rateMap.get(expense.currency);
      setNoRateWarning(
        expense.currency !== "LAK" && !(savedRate != null && savedRate > 0),
      );
    } else {
      setCategory("");
      setDayNumber(null);
      setTimeSlot(null);
      setActivityId(NO_ACTIVITY);
      setExpenseDate(todayInput());
      setAmountPaid("");
      setCurrency("LAK");
      setExchangeRate("1");
      manualRateRef.current = false;
      setRemark("");
      setAttachments([]);
      setNoRateWarning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense]);

  function applyCurrency(next: string) {
    setCurrency(next);
    // Picking a currency (re)applies the live rate, so any prior manual
    // override is cleared and future incoming rates may auto-update again.
    manualRateRef.current = false;
    const r = rateMap.get(next);
    if (r != null && r > 0) {
      setExchangeRate(String(r));
      setNoRateWarning(false);
    } else if (next === "LAK") {
      setExchangeRate("1");
      setNoRateWarning(false);
    } else {
      // No saved rate for this currency. Fall back to a placeholder of 1 and
      // raise the warning so save is blocked until the user enters a real rate
      // — never let a foreign expense silently convert at 1:1.
      setExchangeRate("1");
      setNoRateWarning(true);
    }
  }

  // When fresh exchange rates flow in while the modal is open and a non-LAK
  // currency is already selected, refresh the rate + kip total to the new
  // value — unless the user has manually overridden the rate.
  useEffect(() => {
    if (!open) return;
    if (currency === "LAK") return;
    if (manualRateRef.current) return;
    const r = rateMap.get(currency);
    if (r != null && r > 0) {
      setExchangeRate(String(r));
      setNoRateWarning(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateMap]);

  const amountLak = useMemo(() => {
    const paid = parseFloat(amountPaid) || 0;
    const rate = parseFloat(exchangeRate) || 0;
    return Math.round(paid * rate);
  }, [amountPaid, exchangeRate]);

  // A live rate exists for this non-LAK currency that differs from the value
  // currently in the field (a manual override or a saved historical rate). Show
  // a quiet, non-blocking hint offering to switch — never auto-change the value.
  const liveRate = currency === "LAK" ? null : (rateMap.get(currency) ?? null);
  const enteredRate = parseFloat(exchangeRate);
  const showLiveRateHint =
    !noRateWarning &&
    liveRate != null &&
    liveRate > 0 &&
    (!Number.isFinite(enteredRate) ||
      Math.abs(enteredRate - liveRate) > 1e-6);

  function applyLiveRate() {
    if (liveRate == null || !(liveRate > 0)) return;
    setExchangeRate(String(liveRate));
    setNoRateWarning(false);
    // The value now matches the live rate; let future fresh rates keep tracking.
    manualRateRef.current = false;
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
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (attachInputRef.current) attachInputRef.current.value = "";
  }

  async function runScan(objectPath: string) {
    setScanning(true);
    try {
      const scan = await scanReceipt.mutateAsync({ data: { objectPath } });
      if (scan.amount != null) setAmountPaid(String(scan.amount));
      if (scan.currency) applyCurrency(scan.currency.toUpperCase());
      if (scan.date) setExpenseDate(scan.date);
      if (scan.merchant && !category) setCategory(scan.merchant);
      toast({ title: t.external.scanSuccess, description: t.external.scanSuccessDesc });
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

  async function handleFiles(fileList: FileList | null, doScan: boolean) {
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

    const wasEmpty = attachments.length === 0;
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
      if (doScan && wasEmpty && uploaded.length > 0) {
        await runScan(uploaded[0].attachment.fileUrl);
      } else {
        toast({ title: t.external.uploadSuccess, description: t.external.attachedCount(uploaded.length) });
      }
    } catch {
      uploaded.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      toast({ variant: "destructive", title: t.external.uploadFail });
    } finally {
      setUploading(false);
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

    const payload = {
      activityId:
        activityId === NO_ACTIVITY ? null : Number(activityId),
      category: category.trim(),
      dayNumber,
      timeSlot,
      expenseDate,
      amountPaid: paid,
      currency,
      exchangeRate: rate,
      remark: remark.trim() === "" ? null : remark.trim(),
      attachments: attachments.map((a) => a.attachment),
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
          {/* Receipt upload / scan */}
          <div className="flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files, true)}
            />
            <input
              ref={attachInputRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files, false)}
            />
            <button
              type="button"
              data-testid="button-external-scan"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className="flex-1 h-11 rounded-xl border border-border flex items-center justify-center gap-2 text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              {t.external.scanReceipt}
            </button>
            <button
              type="button"
              data-testid="button-external-attach"
              onClick={() => attachInputRef.current?.click()}
              disabled={busy}
              className="flex-1 h-11 rounded-xl border border-border flex items-center justify-center gap-2 text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              {t.external.attachFile}
            </button>
          </div>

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
                  className="relative w-16 h-16 rounded-lg border border-border overflow-hidden bg-muted flex items-center justify-center"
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

          {!daySlotNudgeDismissed && (
            <div
              data-testid="nudge-day-slot"
              className="flex items-start gap-2 rounded-lg bg-primary/5 border border-primary/20 px-3 py-2 text-xs text-muted-foreground"
            >
              <span className="flex-1">{t.external.nudgeDaySlot}</span>
              <button
                type="button"
                onClick={dismissDaySlotNudge}
                data-testid="button-dismiss-day-slot-nudge"
                className="shrink-0 font-medium text-primary hover:underline"
              >
                {t.external.nudgeDismiss}
              </button>
            </div>
          )}

          {/* Day picker — which day of the trip this expense belongs to */}
          {dayCount > 0 && (
            <div className="space-y-2">
              <Label>{t.external.dayLabel}</Label>
              <Select
                value={dayNumber == null ? NO_DAY : String(dayNumber)}
                onValueChange={(v) =>
                  setDayNumber(v === NO_DAY ? null : Number(v))
                }
              >
                <SelectTrigger data-testid="select-external-day">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_DAY}>{t.external.dayNoneOption}</SelectItem>
                  {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {t.external.dayOption(d, addDaysShort(tripStartDate, d - 1))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Time slot chips */}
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

          {/* Type chips — fill the category with a common label */}
          <div className="space-y-2">
            <Label>{t.external.expenseTypeLabel}</Label>
            <div className="flex flex-wrap gap-2">
              {t.external.expenseTypes.map((type) => (
                <button
                  key={type.key}
                  type="button"
                  data-testid={`chip-type-${type.key}`}
                  onClick={() => setCategory(type.label)}
                  className={`px-3 h-9 rounded-full border text-sm font-medium transition-colors ${
                    category === type.label
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ext-category">{t.external.categoryLabel}</Label>
            <Input
              id="ext-category"
              data-testid="input-external-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder={t.external.categoryPlaceholder}
            />
          </div>

          {activities.length > 0 && (
            <div className="space-y-2">
              <Label>{t.external.activityFieldLabel}</Label>
              <Select value={activityId} onValueChange={setActivityId}>
                <SelectTrigger data-testid="select-external-activity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_ACTIVITY}>{t.external.noActivityOption}</SelectItem>
                  {activities.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="ext-date">{t.external.dateLabel}</Label>
            <Input
              id="ext-date"
              type="date"
              data-testid="input-external-date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="ext-amount">{t.external.amountLabel}</Label>
              <Input
                id="ext-amount"
                data-testid="input-external-amount"
                value={amountPaid}
                onChange={(e) =>
                  setAmountPaid(e.target.value.replace(/[^0-9.]/g, ""))
                }
                inputMode="decimal"
                placeholder="0"
              />
            </div>
            <div className="space-y-2">
              <Label>{t.external.currencyLabel}</Label>
              <Select value={currency} onValueChange={applyCurrency}>
                <SelectTrigger data-testid="select-external-currency">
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
            </div>
          </div>

          {currency !== "LAK" && (
            <div className="space-y-2">
              <Label htmlFor="ext-rate">{t.external.rateLabel(currency)}</Label>
              <Input
                id="ext-rate"
                data-testid="input-external-rate"
                value={exchangeRate}
                onChange={(e) => {
                  setExchangeRate(e.target.value.replace(/[^0-9.]/g, ""));
                  setNoRateWarning(false);
                  manualRateRef.current = true;
                }}
                inputMode="decimal"
              />
              {noRateWarning && (
                <p
                  data-testid="text-external-rate-warning"
                  className="text-xs text-destructive"
                >
                  {t.external.noRateWarning(currency)}
                </p>
              )}
              {showLiveRateHint && liveRate != null && (
                <p
                  data-testid="text-external-live-rate"
                  className="text-xs text-muted-foreground"
                >
                  {t.external.liveRateHint(liveRate)}{" "}
                  <button
                    type="button"
                    data-testid="button-external-use-live-rate"
                    onClick={applyLiveRate}
                    className="font-medium text-primary underline underline-offset-2 hover:opacity-80"
                  >
                    {t.external.useLiveRate}
                  </button>
                </p>
              )}
            </div>
          )}

          <div className="rounded-xl bg-muted px-4 py-3 flex items-center justify-between">
            <span className="text-sm text-muted-foreground">{t.external.totalKip}</span>
            <span
              data-testid="text-external-amount-lak"
              className="text-lg font-bold"
            >
              ₭{amountLak.toLocaleString("en")}
            </span>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ext-remark">{t.external.remarkLabel}</Label>
            <Textarea
              id="ext-remark"
              data-testid="input-external-remark"
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              rows={2}
              placeholder={t.external.remarkPlaceholder}
            />
          </div>
        </div>

        <DialogFooter>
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
    </Dialog>
  );
}
