import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  useUpdateExpense,
  useDeleteExpense,
  useRequestUploadUrl,
  useScanReceipt,
  useGetCurrentUser,
  useListExchangeLogs,
  getGetTripQueryKey,
  getGetTripTimelineQueryKey,
  getGetDashboardQueryKey,
  getGetTripSummaryQueryKey,
  getGetSettlementPreviewQueryKey,
  getListExchangeLogsQueryKey,
  type TripDetail,
  type Expense,
  type AttachmentInput,
} from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useI18n } from "@/i18n";
import type { Strings } from "@/i18n";
import { parseLocalDate } from "@/lib/date";
import { displayNote } from "@/lib/utils";
import { buildCurrencyRates, availableCurrencies } from "@/lib/exchangeRates";
import { formatParticipantName } from "@/lib/participantName";
import { storageUrl } from "@/lib/storage";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
  Upload,
  X,
  Save,
  DollarSign,
  Pencil,
  Trash2,
  BedDouble,
  Users,
  Check,
  ChevronDown,
  Lock,
  Eye,
  Shield,
  ZoomIn,
  Clock,
} from "lucide-react";

const MAX_ATTACHMENTS = 5;
type AttItem = {
  attachment: AttachmentInput;
  previewUrl: string;
  isPdf: boolean;
  fileName: string;
};

function mapExistingAttachments(
  expense: { attachments?: { fileType: string; fileUrl: string }[] | null } | null | undefined,
  t: Strings,
): AttItem[] {
  return (expense?.attachments ?? []).map((a) => ({
    attachment: { fileType: a.fileType, fileUrl: a.fileUrl },
    previewUrl: storageUrl(a.fileUrl),
    isPdf: a.fileType.toLowerCase().includes("pdf"),
    fileName: a.fileUrl.split("/").pop() ?? t.modalEdit.attachmentFile,
  }));
}

interface SubCat { id: number; name: string; isActive: boolean; }

function isAdvanceCash(name: string | null | undefined): boolean {
  if (!name) return false;
  return name === "ເງິນແຮ" || name.startsWith("V.");
}

function isAccommodation(name: string | null | undefined): boolean {
  return name === "ຄ່າທີ່ພັກ";
}

type RoomOccupant = { userId: number | null; userName: string };

interface Props {
  trip: TripDetail;
  expense: Expense | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canDeleteAuto?: boolean;
  readOnly?: boolean;
}

function toDateInput(d: Date): string {
  return d.toISOString().split("T")[0];
}

/**
 * Format an ISO timestamp (the row's system createdAt) as a human date + time.
 * Shown in the detail view so a reviewer can see exactly when a row was saved.
 */
function formatRecordedAt(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date} ${time}`;
}

function formatAmountDisplay(raw: string): string {
  if (!raw) return "";
  const dotIdx = raw.indexOf(".");
  if (dotIdx === -1) {
    const n = parseInt(raw, 10);
    return isNaN(n) ? raw : n.toLocaleString("en");
  }
  const intPart = raw.slice(0, dotIdx);
  const decPart = raw.slice(dotIdx);
  const n = parseInt(intPart, 10);
  return (isNaN(n) ? intPart : n.toLocaleString("en")) + decPart;
}

export default function EditExpenseModal({ trip, expense, open, onOpenChange, canDeleteAuto = false, readOnly = false }: Props) {
  const queryClient = useQueryClient();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);

  const { data: exchangeLogsData } = useListExchangeLogs(trip.id, {
    query: { enabled: !!trip.id && open, queryKey: getListExchangeLogsQueryKey(trip.id) },
  });
  const exchangeLogs = exchangeLogsData?.logs ?? [];

  const currencyOptions = useMemo(
    () => availableCurrencies(trip.baseCurrency, trip.exchangeRates ?? [], exchangeLogs),
    [trip.baseCurrency, trip.exchangeRates, exchangeLogs],
  );

  const currencyRates = useMemo(
    () => buildCurrencyRates(trip.exchangeRates ?? [], exchangeLogs),
    [trip.exchangeRates, exchangeLogs],
  );

  const displayCategories = useMemo(() => {
    if (!trip.categories) return [];
    const seen = new Set<string>();
    return trip.categories.filter((c) => {
      if (seen.has(c.categoryName)) return false;
      seen.add(c.categoryName);
      return true;
    });
  }, [trip.categories]);

  function initialDateValue(exp: Expense | null) {
    if (!exp) return toDateInput(new Date());
    return toDateInput(parseLocalDate(exp.expenseDate));
  }

  const [lastExpenseId, setLastExpenseId] = useState<number | null>(expense?.id ?? null);

  const [mode, setMode] = useState<"scan" | "nobill">(expense?.isNoBill ? "nobill" : "scan");
  const [categoryId, setCategoryId] = useState<string>(
    expense?.categoryId != null ? String(expense.categoryId) : "",
  );
  const [advanceCashSubCategoryId, setAdvanceCashSubCategoryId] = useState<number | null>(
    expense?.advanceCashSubCategoryId ?? null,
  );

  const { data: currentUser } = useGetCurrentUser();
  const { data: advanceCashSubCats = [] } = useQuery<SubCat[]>({
    queryKey: ["advance-cash-sub-categories"],
    enabled: !!currentUser,
    queryFn: async () => {
      const res = await fetch("/api/advance-cash-sub-categories");
      if (!res.ok) throw new Error(`advance-cash-sub-categories: ${res.status}`);
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  const [description, setDescription] = useState(expense?.description ?? "");
  const [budgetAmount, setBudgetAmount] = useState(
    expense?.budgetAmount != null ? String(expense.budgetAmount) : "",
  );
  const [amountPaid, setAmountPaid] = useState(
    expense?.amountPaid != null ? String(expense.amountPaid) : "",
  );
  const [currency, setCurrency] = useState(expense?.currency ?? "LAK");
  const [exchangeRate, setExchangeRate] = useState(
    expense?.exchangeRate != null ? String(expense.exchangeRate) : "1",
  );
  const [expenseDate, setExpenseDate] = useState(initialDateValue(expense));
  const [remark, setRemark] = useState(displayNote(expense?.remark) ?? "");

  const [attachments, setAttachments] = useState<AttItem[]>(
    () => mapExistingAttachments(expense, t),
  );
  const [attachmentsDirty, setAttachmentsDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);
  const [roomType, setRoomType] = useState<"single" | "shared">(
    (expense?.roomType as "single" | "shared") ?? "single",
  );
  const [roomOccupants, setRoomOccupants] = useState<RoomOccupant[]>(
    expense?.roomOccupants?.map((o) => ({ userId: o.userId ?? null, userName: o.userName })) ?? [],
  );
  const [occupantsOpen, setOccupantsOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  // Clicking an expense always opens the read-only detail view first; the pencil
  // button flips this to true to reveal the edit form (only when the caller can
  // actually edit, i.e. readOnly is false).
  const [editing, setEditing] = useState(false);

  // Reset to detail view every time the modal (re)opens so a prior edit session
  // never leaks into the next expense that is clicked.
  useEffect(() => {
    if (open) setEditing(false);
  }, [open]);

  if (expense && expense.id !== lastExpenseId) {
    setLastExpenseId(expense.id);
    setEditing(false);
    setDeleteConfirm(false);
    setMode(expense.isNoBill ? "nobill" : "scan");
    setCategoryId(expense.categoryId != null ? String(expense.categoryId) : "");
    setAdvanceCashSubCategoryId(expense.advanceCashSubCategoryId ?? null);
    setDescription(expense.description ?? "");
    setBudgetAmount(expense.budgetAmount != null ? String(expense.budgetAmount) : "");
    setAmountPaid(expense.amountPaid != null ? String(expense.amountPaid) : "");
    setCurrency(expense.currency ?? "LAK");
    setExchangeRate(expense.exchangeRate != null ? String(expense.exchangeRate) : "1");
    setExpenseDate(initialDateValue(expense));
    setRemark(displayNote(expense.remark) ?? "");
    setAttachments((prev) => {
      prev.forEach((a) => { if (a.previewUrl.startsWith("blob:")) URL.revokeObjectURL(a.previewUrl); });
      return mapExistingAttachments(expense, t);
    });
    setAttachmentsDirty(false);
    setScanFailed(false);
    setRoomType((expense.roomType as "single" | "shared") ?? "single");
    setRoomOccupants(
      expense.roomOccupants?.map((o) => ({ userId: o.userId ?? null, userName: o.userName })) ?? [],
    );
    setOccupantsOpen(false);
  }

  const requestUpload = useRequestUploadUrl();
  const scanReceipt = useScanReceipt();

  const updateExpense = useUpdateExpense({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripTimelineQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        toast({ title: t.common.savedTitle, description: t.modalEdit.savedDesc });
        if (data?.budgetWarning) {
          const w = data.budgetWarning;
          toast({
            variant: "destructive",
            title: t.modalEdit.budgetWarningTitle(w.categoryName ?? t.modalEdit.categoryFallback),
            description: (
              <div className="space-y-1">
                <p>{t.modalEdit.budgetUsage(formatMoney(w.actualLak), formatMoney(w.allocatedLak), w.overagePercent)}</p>
                {w.rows && w.rows.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs opacity-90">
                    {w.rows.map((r, i) => (
                      <li key={i}>
                        {t.modalEdit.budgetUsageRow(r.subItem ?? t.modalEdit.itemFallback, formatMoney(r.actualLak), formatMoney(r.allocatedLak), r.overagePercent)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ),
            duration: Infinity,
          });
        }
        onOpenChange(false);
      },
      onError: (err: unknown) => {
        const status = (err as { status?: number }).status;
        const code = (err as { data?: { code?: string } })?.data?.code;
        if (status === 409) {
          if (code === "CONCURRENT_LOCK") {
            toast({ variant: "destructive", title: t.modalEdit.concurrentLockTitle, description: t.modalEdit.concurrentLockDesc });
          } else {
            toast({ variant: "destructive", title: t.modalEdit.duplicateTitle, description: t.modalEdit.duplicateDesc });
          }
          return;
        }
        if (status === 422) {
          toast({ variant: "destructive", title: t.modalEdit.noRateTitle, description: t.modalEdit.noRateDesc(currency) });
          return;
        }
        if (err instanceof TypeError || status == null) {
          toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
          return;
        }
        const msg =
          (err as { data?: { error?: string } })?.data?.error || t.modalEdit.saveFailed;
        toast({ variant: "destructive", title: t.common.errorTitle, description: msg });
      },
    },
  });

  const deleteExpense = useDeleteExpense({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripTimelineQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        toast({ title: t.modalEdit.deletedTitle, description: t.modalEdit.deletedDesc });
        onOpenChange(false);
      },
      onError: (err: unknown) => {
        const status = (err as { status?: number }).status;
        if (err instanceof TypeError || status == null) {
          toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
          setDeleteConfirm(false);
          return;
        }
        const msg =
          (err as { data?: { error?: string } })?.data?.error || t.modalEdit.deleteFailed;
        toast({ variant: "destructive", title: t.common.errorTitle, description: msg });
        setDeleteConfirm(false);
      },
    },
  });

  function applyCurrency(cur: string) {
    setCurrency(cur);
    const rate = currencyRates.get(cur);
    setExchangeRate(rate && rate > 0 ? String(rate) : "1");
  }

  function isAllowedFile(f: File): boolean {
    return f.type.startsWith("image/") || f.type.toLowerCase().includes("pdf");
  }

  function removeAttachment(index: number) {
    setAttachments((prev) => {
      const item = prev[index];
      if (item && item.previewUrl.startsWith("blob:")) URL.revokeObjectURL(item.previewUrl);
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) setScanFailed(false);
      return next;
    });
    setAttachmentsDirty(true);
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
      if (scan.merchant && !description) setDescription(scan.merchant);
      setScanFailed(false);
      toast({ title: t.modalEdit.scanSuccessTitle, description: t.modalEdit.scanSuccessDesc });
    } catch {
      setScanFailed(true);
    } finally {
      setScanning(false);
    }
  }

  async function handleFiles(fileList: FileList | null, doScan: boolean) {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    const room = MAX_ATTACHMENTS - attachments.length;
    if (room <= 0) {
      toast({ variant: "destructive", title: t.modalEdit.maxAttachments(MAX_ATTACHMENTS) });
      return;
    }
    const allowed = picked.filter(isAllowedFile);
    if (allowed.length < picked.length) {
      toast({ variant: "destructive", title: t.modalEdit.onlyImagesPdf });
    }
    const toUpload = allowed.slice(0, room);
    if (allowed.length > room) {
      toast({ title: t.modalEdit.maxAttachmentsShort(MAX_ATTACHMENTS), description: t.modalEdit.onlyRoomLeft(room) });
    }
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
      setAttachmentsDirty(true);

      if (doScan && wasEmpty && uploaded.length > 0) {
        await runScan(uploaded[0].attachment.fileUrl);
      } else {
        toast({ title: t.modalEdit.uploadSuccessTitle, description: t.modalEdit.attachedCount(uploaded.length) });
      }
    } catch {
      uploaded.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      toast({
        variant: "destructive",
        title: t.modalEdit.uploadFailTitle,
        description: t.modalEdit.uploadFailDesc,
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleRetryScan() {
    const first = attachments[0];
    if (!first) return;
    await runScan(first.attachment.fileUrl);
  }

  const noRateForCurrency = currency !== "LAK" && !currencyRates.has(currency);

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

  const selectedCatName = trip.categories?.find((c) => String(c.id) === categoryId)?.categoryName;
  const isAccommodationSelected = isAccommodation(selectedCatName);

  const amountLakEdit = useMemo(() => {
    const paid = parseFloat(amountPaid) || 0;
    const rate = parseFloat(exchangeRate) || 1;
    return paid * rate;
  }, [amountPaid, exchangeRate]);

  const isOverseas = trip.baseCurrency !== "LAK";
  const usdToLakRate = useMemo(() => {
    if (!isOverseas) return null;
    const r = (trip.exchangeRates ?? []).find((e) => e.currency === "USD");
    return r && r.rate > 0 ? r.rate : null;
  }, [isOverseas, trip.exchangeRates]);

  const costPerPersonLak = useMemo(() => {
    if (!isAccommodationSelected || roomOccupants.length === 0 || amountLakEdit <= 0) return null;
    return Math.round(amountLakEdit / roomOccupants.length);
  }, [isAccommodationSelected, roomOccupants.length, amountLakEdit]);

  const costPerPersonUsd = useMemo(() => {
    if (!isOverseas || !isAccommodationSelected || roomOccupants.length === 0 || amountLakEdit <= 0) return null;
    if (!usdToLakRate) return null;
    return amountLakEdit / usdToLakRate / roomOccupants.length;
  }, [isOverseas, isAccommodationSelected, roomOccupants.length, amountLakEdit, usdToLakRate]);

  const occupantWarnings = useMemo(() => {
    if (!trip.participants?.length) return [];
    if (isOverseas) {
      if (costPerPersonUsd == null) return [];
      return roomOccupants.flatMap((occ) => {
        const participant = trip.participants!.find(
          (p) => (occ.userId != null && p.userId === occ.userId) || p.userName === occ.userName,
        );
        if (!participant) return [];
        if (participant.role === "PRESIDENT") return [];
        const allowance = participant.accommodationRateUsd ?? null;
        if (allowance == null || allowance <= 0) return [];
        if (costPerPersonUsd <= allowance) return [];
        return [{
          userName: occ.userName,
          overUsd: costPerPersonUsd - allowance,
          rateUsd: allowance,
          currency: "USD" as const,
        }];
      });
    }
    if (!costPerPersonLak) return [];
    return roomOccupants.flatMap((occ) => {
      const participant = trip.participants!.find(
        (p) => (occ.userId != null && p.userId === occ.userId) || p.userName === occ.userName,
      );
      if (!participant) return [];
      if (participant.role === "PRESIDENT") return [];
      if (participant.accommodationRate <= 0) return [];
      if (costPerPersonLak <= participant.accommodationRate) return [];
      return [{
        userName: occ.userName,
        over: costPerPersonLak - participant.accommodationRate,
        rate: participant.accommodationRate,
        currency: "LAK" as const,
      }];
    });
  }, [costPerPersonLak, costPerPersonUsd, isOverseas, roomOccupants, trip.participants]);

  function toggleOccupant(p: RoomOccupant) {
    setRoomOccupants((prev) => {
      const exists = prev.some((o) => (p.userId != null && o.userId === p.userId) || o.userName === p.userName);
      if (exists) return prev.filter((o) => !((p.userId != null && o.userId === p.userId) || o.userName === p.userName));
      return [...prev, p];
    });
  }

  const allParticipants = trip.participants ?? [];
  const allOccupantsSelected =
    allParticipants.length > 0 && roomOccupants.length === allParticipants.length;

  // Display label for a selected occupant: enrich with gender title + nickname
  // from the matching trip participant when available.
  function occupantLabel(occ: RoomOccupant): string {
    const participant = allParticipants.find(
      (p) => (occ.userId != null && p.userId === occ.userId) || p.userName === occ.userName,
    );
    return formatParticipantName({
      userName: occ.userName,
      gender: participant?.gender,
      nickName: participant?.nickName,
    }, lang);
  }

  function toggleSelectAllOccupants() {
    setRoomOccupants((prev) =>
      prev.length === allParticipants.length
        ? []
        : allParticipants.map((p) => ({ userId: p.userId ?? null, userName: p.userName })),
    );
  }

  const formatMoney = (val: number) =>
    new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";

  function handleSubmit() {
    if (!expense) return;
    if (isBusy) return;
    const effectiveDescription =
      description.trim() ||
      (isAccommodationSelected
        ? roomOccupants.length > 0
          ? `ຄ່າທີ່ພັກ — ${roomOccupants.map((o) => o.userName).join(", ")}`
          : "ຄ່າທີ່ພັກ"
        : "");
    if (!effectiveDescription) {
      toast({ variant: "destructive", title: t.modalEdit.enterDescription });
      return;
    }
    if (!amountPaid || parseFloat(amountPaid) <= 0) {
      toast({ variant: "destructive", title: t.modalEdit.enterAmount });
      return;
    }
    if (mode === "nobill" && !remark.trim()) {
      toast({
        variant: "destructive",
        title: t.modalEdit.enterRemark,
        description: t.modalEdit.noBillNeedsRemark,
      });
      return;
    }

    const isAC = isAdvanceCash(selectedCatName);

    if (isAC && !advanceCashSubCategoryId) {
      toast({ variant: "destructive", title: t.modalEdit.selectSubCategory, description: t.modalEdit.advanceCashNeedsSub });
      return;
    }
    if (isAccommodationSelected && roomOccupants.length === 0) {
      toast({ variant: "destructive", title: t.modalEdit.selectOccupants, description: t.modalEdit.selectOccupantsDesc });
      return;
    }
    if (noRateForCurrency) {
      toast({ variant: "destructive", title: t.modalEdit.noRateTitle, description: t.modalEdit.noRateDesc(currency) });
      return;
    }

    updateExpense.mutate({
      expenseId: expense.id,
      data: {
        categoryId: categoryId ? Number(categoryId) : null,
        advanceCashSubCategoryId: isAC ? (advanceCashSubCategoryId ?? null) : null,
        expenseDate: expenseDate,
        description: effectiveDescription,
        amountPaid: parseFloat(amountPaid),
        currency,
        exchangeRate: parseFloat(exchangeRate) || 1,
        budgetAmount: budgetAmount ? parseFloat(budgetAmount) : undefined,
        isNoBill: mode === "nobill",
        remark: remark.trim() || undefined,
        attachments: attachmentsDirty ? attachments.map((a) => a.attachment) : undefined,
        roomType: isAccommodationSelected ? roomType : null,
        roomOccupants: isAccommodationSelected && roomOccupants.length > 0 ? roomOccupants : null,
      },
    });
  }

  const isBusy = uploading || scanning || updateExpense.isPending || deleteExpense.isPending;

  const hasAnyAttachment = attachments.length > 0;

  function renderAttachmentGrid(showScannedBadge: boolean) {
    return (
      <div className="grid grid-cols-3 gap-2">
        {attachments.map((a, i) => (
          <div
            key={`${a.attachment.fileUrl}-${i}`}
            className="relative aspect-square rounded-xl border border-white/10 overflow-hidden bg-white/5"
          >
            {a.isPdf ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-1.5 text-center">
                <FileText className="w-7 h-7 text-[#E8FF00]" />
                <span className="text-[9px] text-white/50 truncate max-w-full leading-tight">{a.fileName}</span>
              </div>
            ) : (
              <img src={a.previewUrl} alt="receipt" className="w-full h-full object-cover" />
            )}
            {showScannedBadge && i === 0 && (
              <div className="absolute bottom-1 left-1 bg-[#E8FF00] text-black rounded-full p-0.5" title={t.modalEdit.scannedBadge}>
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
            )}
            <button
              type="button"
              onClick={() => removeAttachment(i)}
              disabled={uploading}
              aria-label={t.modalEdit.removeFile}
              data-testid={`button-remove-attachment-${i}`}
              className="absolute top-1 right-1 bg-black/70 text-white rounded-full p-0.5 hover:bg-red-500/80 transition-colors disabled:opacity-50"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    );
  }

  if (readOnly || !editing) {
    return (
      <Dialog open={open} onOpenChange={(o) => { if (!o) { setLightboxUrl(null); onOpenChange(false); } }}>
        <DialogContent
          className="max-w-lg max-h-[92dvh] overflow-y-auto p-0 border border-border bg-card"
          onPointerDownOutside={(e) => { if (lightboxUrl) { e.preventDefault(); } }}
          onInteractOutside={(e) => { if (lightboxUrl) { e.preventDefault(); } }}
        >
          <div className="relative overflow-hidden rounded-[inherit]">
            <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[#E8FF00] opacity-[0.12] blur-[80px]" />

            {/* Lightbox overlay — fixed so it covers the full viewport above the dialog */}
            {lightboxUrl && (
              <div
                className="fixed inset-0 z-[200] bg-black/95 flex items-center justify-center p-4"
                onClick={() => setLightboxUrl(null)}
              >
                <button
                  type="button"
                  onClick={() => setLightboxUrl(null)}
                  className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition-colors"
                  aria-label={t.common.close}
                >
                  <X className="w-5 h-5" />
                </button>
                <img
                  src={lightboxUrl}
                  alt={t.modalEdit.receiptAlt}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                />
              </div>
            )}

            <div className="relative z-10 p-6 space-y-5">
              <DialogHeader className="text-left">
                <div className="flex items-center gap-3 pb-4 pr-9 border-b border-white/10">
                  <div className="p-2.5 bg-[#E8FF00]/10 rounded-xl text-[#E8FF00] shrink-0">
                    <Eye className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <DialogTitle className="text-base font-bold leading-tight text-white">
                      {t.modalEdit.detailTitle}
                    </DialogTitle>
                    <DialogDescription className="sr-only">{t.modalEdit.detailSrDesc}</DialogDescription>
                    <p className="text-xs text-white/40 mt-0.5">{t.modalEdit.readOnlyHint}</p>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      data-testid="button-edit-expense"
                      className="flex items-center gap-1.5 shrink-0 px-3 py-2 rounded-xl border border-[#E8FF00]/40 bg-[#E8FF00]/10 text-[#E8FF00] text-sm font-semibold hover:bg-[#E8FF00]/20 transition-all"
                    >
                      <Pencil className="w-4 h-4" />
                      {t.modalEdit.editButton}
                    </button>
                  )}
                </div>
              </DialogHeader>

              {/* Bill status badges */}
              <div className="flex items-center flex-wrap gap-2">
                <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border ${
                  expense?.isNoBill
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                }`}>
                  <Receipt className="w-3.5 h-3.5" />
                  {expense?.isNoBill ? t.modalEdit.noBill : t.modalEdit.hasBill}
                </span>
                {expense?.isAutoGenerated && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border border-amber-500/40 bg-amber-500/10 text-amber-400">
                    <Lock className="w-3.5 h-3.5" /> {t.modalEdit.autoGenerated}
                  </span>
                )}
              </div>

              {/* Attachments (clickable) */}
              {attachments.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-white/50 uppercase tracking-wide font-medium">
                    {t.modalEdit.billsAttachments(attachments.length)}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {attachments.map((a, i) => (
                      <button
                        key={`${a.attachment.fileUrl}-${i}`}
                        type="button"
                        onClick={() => {
                          if (a.isPdf) {
                            window.open(a.previewUrl, "_blank", "noopener,noreferrer");
                          } else {
                            setLightboxUrl(a.previewUrl);
                          }
                        }}
                        className="group relative aspect-square rounded-xl border border-white/10 overflow-hidden bg-white/5 hover:border-[#E8FF00]/50 hover:ring-1 hover:ring-[#E8FF00]/20 transition-all cursor-pointer"
                        aria-label={a.isPdf ? t.modalEdit.openPdf : t.modalEdit.zoomImage}
                        data-testid={`attachment-view-${i}`}
                      >
                        {a.isPdf ? (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-1.5 text-center">
                            <FileText className="w-7 h-7 text-[#E8FF00]" />
                            <span className="text-[9px] text-white/50 truncate max-w-full leading-tight">{a.fileName}</span>
                          </div>
                        ) : (
                          <>
                            <img src={a.previewUrl} alt="receipt" className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                              <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-white/30 text-center">
                    {t.modalEdit.tapToZoomHint}
                  </p>
                </div>
              )}

              {/* No-bill remark */}
              {expense?.isNoBill && remark && (
                <div className="rounded-xl border border-warning/20 bg-warning/5 px-4 py-3">
                  <p className="text-xs text-white/50 mb-1">{t.modalEdit.noBillReason}</p>
                  <p className="text-sm text-white/80 leading-relaxed">{remark}</p>
                </div>
              )}

              {/* Category */}
              <div className="space-y-1.5">
                <p className="text-xs text-white/50 uppercase tracking-wide font-medium">{t.modalEdit.category}</p>
                <p className="text-sm text-white/90 px-3 py-2.5 rounded-xl border border-white/10 bg-white/5">
                  {selectedCatName ?? <span className="text-white/30 italic">{t.modalEdit.noCategory}</span>}
                </p>
              </div>

              {/* Advance cash sub-category */}
              {isAdvanceCash(selectedCatName) && expense?.advanceCashSubCategoryId && (
                <div className="space-y-1.5">
                  <p className="text-xs text-white/50 uppercase tracking-wide font-medium">{t.modalEdit.subCategory}</p>
                  <p className="text-sm text-white/90 px-3 py-2.5 rounded-xl border border-white/10 bg-white/5">
                    {advanceCashSubCats.find((s) => s.id === expense.advanceCashSubCategoryId)?.name ?? String(expense.advanceCashSubCategoryId)}
                  </p>
                </div>
              )}

              {/* Description */}
              <div className="space-y-1.5">
                <p className="text-xs text-white/50 uppercase tracking-wide font-medium">{t.modalEdit.descriptionLabel}</p>
                <p className="text-sm text-white/90 px-3 py-3 rounded-xl border border-white/10 bg-white/5 leading-relaxed min-h-[44px]">
                  {description || <span className="text-white/30 italic">—</span>}
                </p>
              </div>

              {/* Currency & amounts */}
              <div className="rounded-xl border border-white/5 bg-black/20 p-4 space-y-3">
                <p className="text-xs text-white/40 uppercase tracking-wide font-medium">{t.modalEdit.currencyAndValue}</p>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <p className="text-xs text-white/50 mb-1">{t.modalEdit.currency}</p>
                    <p className="text-sm font-bold text-[#E8FF00]">{currency}</p>
                  </div>
                  <div>
                    <p className="text-xs text-white/50 mb-1">{t.modalEdit.budget}</p>
                    <p className="text-sm text-white/80">
                      {hasBudget ? `${formatAmountDisplay(budgetAmount)} ${currency}` : <span className="text-white/30">—</span>}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-white/50 mb-1">{t.modalEdit.actualPaid}</p>
                    <p className="text-sm font-bold text-white">{formatAmountDisplay(amountPaid)} {currency}</p>
                  </div>
                </div>
                {currency !== "LAK" && (
                  <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-white/5">
                    <span className="text-xs text-white/40">{t.modalEdit.exchangeRateLabel(currency)}</span>
                    <span className="text-sm text-white/70">{Number(exchangeRate).toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-white/5">
                  <span className="text-xs text-white/40">{t.modalEdit.totalKip}</span>
                  <span className="text-sm font-bold text-white" data-testid="text-amount-lak">
                    {formatMoney(amountLak)}
                  </span>
                </div>
              </div>

              {/* Remark (has-bill) */}
              {!expense?.isNoBill && remark && (
                <div className="space-y-1.5">
                  <p className="text-xs text-white/50 uppercase tracking-wide font-medium">{t.modalEdit.remark}</p>
                  <p className="text-sm text-white/80 px-3 py-2.5 rounded-xl border border-white/10 bg-white/5 leading-relaxed">
                    {remark}
                  </p>
                </div>
              )}

              {/* Date */}
              <div className="space-y-1.5">
                <p className="text-xs text-white/50 uppercase tracking-wide font-medium">{t.modalEdit.date}</p>
                <p className="text-sm text-white/90 px-3 py-2.5 rounded-xl border border-white/10 bg-white/5">
                  {expenseDate}
                </p>
              </div>

              {/* Accommodation details */}
              {isAccommodationSelected && (
                <div className="rounded-xl border border-[#E8FF00]/15 bg-[#E8FF00]/5 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <BedDouble className="w-4 h-4 text-[#E8FF00]" />
                    <p className="text-xs text-[#E8FF00] uppercase tracking-wide font-medium">{t.modalEdit.roomDetails}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-white/50 mb-1">{t.modalEdit.roomTypeLabel}</p>
                      <p className="text-sm text-white/80">{roomType === "single" ? t.modalEdit.singleRoom : t.modalEdit.sharedRoom}</p>
                    </div>
                    {roomOccupants.length > 0 && (
                      <div>
                        <p className="text-xs text-white/50 mb-1">{t.modalEdit.occupantsCount(roomOccupants.length)}</p>
                        <p className="text-sm text-white/80">{roomOccupants.map((o) => occupantLabel(o)).join(", ")}</p>
                      </div>
                    )}
                  </div>
                  {costPerPersonLak != null && (
                    <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-xs text-white/50">{t.modalEdit.costPerPerson}</span>
                      <span className="text-sm font-bold text-[#E8FF00]" data-testid="cost-per-person">
                        {formatMoney(costPerPersonLak)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Recorded by */}
              {((expense as { recordedByUser?: { name: string | null } | null })?.recordedByUser || expense?.recordedBy) && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-white/10 bg-white/5">
                  <Shield className="w-3.5 h-3.5 text-white/40 shrink-0" />
                  <span className="text-xs text-white/50">{t.modalEdit.recordedBy}</span>
                  <span className="text-xs text-white/70">
                    {(expense as { recordedByUser?: { name: string | null } | null })?.recordedByUser?.name ?? expense?.recordedBy}
                  </span>
                </div>
              )}

              {/* System record timestamp (date + time the row was saved) */}
              {expense?.createdAt && (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-white/10 bg-white/5">
                  <Clock className="w-3.5 h-3.5 text-white/40 shrink-0" />
                  <span className="text-xs text-white/50">{t.modalEdit.recordedAt}</span>
                  <span className="text-xs text-white/70">{formatRecordedAt(expense.createdAt)}</span>
                </div>
              )}

              <DialogFooter className="pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="flex items-center justify-center w-full py-2.5 rounded-xl border border-white/10 bg-white/5 text-white/60 text-sm font-medium hover:bg-white/10 transition-all"
                >
                  {t.common.close}
                </button>
              </DialogFooter>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setDeleteConfirm(false); onOpenChange(false); } }}>
      <DialogContent
        data-testid="edit-expense-modal"
        className="max-w-lg max-h-[92dvh] overflow-y-auto p-0 border border-border bg-card"
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="relative overflow-hidden rounded-[inherit]">
          <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[#E8FF00] opacity-[0.12] blur-[80px]" />

          <div className="relative z-10 p-6 space-y-5">
            <DialogHeader className="text-left">
              <div className="flex items-center gap-3 pb-4 border-b border-white/10">
                <div className="p-2.5 bg-[#E8FF00]/10 rounded-xl text-[#E8FF00] shrink-0">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold leading-tight text-white">
                    {t.modalEdit.editTitle}
                  </DialogTitle>
                  <DialogDescription className="sr-only">{t.modalEdit.editSubtitle}</DialogDescription>
                  <p className="text-xs text-white/40 mt-0.5">{t.modalEdit.editSubtitle}</p>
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
                <Camera className="w-4 h-4" /> {t.modalEdit.withBill}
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
                <Receipt className="w-4 h-4" /> {t.modalEdit.withoutBill}
              </button>
            </div>

            {/* Hidden file inputs */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              data-testid="input-receipt-file"
              onChange={(e) => {
                handleFiles(e.target.files, true);
              }}
            />
            <input
              ref={attachInputRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              data-testid="input-attach-files"
              onChange={(e) => {
                handleFiles(e.target.files, false);
              }}
            />

            {/* Attachment area (with bill) */}
            {mode === "scan" && (
              <div className="space-y-2">
                {attachments.length > 0 && renderAttachmentGrid(true)}

                {attachments.length === 0 ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-24 border-2 border-dashed border-[#E8FF00]/25 rounded-xl flex flex-col items-center justify-center gap-1.5 text-[#E8FF00]/50 hover:border-[#E8FF00]/50 hover:bg-[#E8FF00]/5 hover:text-[#E8FF00]/70 transition-all"
                    >
                      <Camera className="w-6 h-6" />
                      <span className="text-sm">{t.modalEdit.scanPrompt}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => attachInputRef.current?.click()}
                      data-testid="button-upload-files"
                      className="w-full py-2.5 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all flex items-center justify-center gap-2"
                    >
                      <Upload className="w-4 h-4" /> {t.modalEdit.uploadNoScan}
                    </button>
                    <p className="text-center text-[11px] text-white/30">{t.modalEdit.imageOrPdfMax(MAX_ATTACHMENTS)}</p>
                  </div>
                ) : attachments.length < MAX_ATTACHMENTS ? (
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    disabled={uploading}
                    data-testid="button-upload-files"
                    className="w-full py-2 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" /> {t.modalEdit.addAttachment(attachments.length, MAX_ATTACHMENTS)}
                  </button>
                ) : (
                  <p className="text-center text-[11px] text-white/40">{t.modalEdit.maxReached(MAX_ATTACHMENTS)}</p>
                )}

                {scanFailed && !uploading && !scanning && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400" data-testid="scan-failed-notice">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{t.modalEdit.scanFailedNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRetryScan}
                      disabled={scanReceipt.isPending}
                      data-testid="button-retry-scan"
                      className="mt-2 w-full py-1.5 rounded-lg border border-red-500/30 text-red-400 text-sm hover:bg-red-500/10 transition-all disabled:opacity-50"
                    >
                      {scanReceipt.isPending ? (
                        <span className="flex items-center justify-center gap-1.5"><Spinner className="w-3.5 h-3.5" /> {t.modalEdit.scanning}</span>
                      ) : (
                        t.modalEdit.rescan
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Evidence area (no-bill) — optional supporting documents */}
            {mode === "nobill" && (
              <div className="space-y-2">
                {attachments.length > 0 && renderAttachmentGrid(false)}

                {attachments.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    data-testid="button-upload-evidence"
                    className="w-full h-28 border-2 border-dashed border-[#E8FF00]/25 rounded-xl flex flex-col items-center justify-center gap-2 text-[#E8FF00]/50 hover:border-[#E8FF00]/50 hover:bg-[#E8FF00]/5 hover:text-[#E8FF00]/70 transition-all"
                  >
                    <Upload className="w-7 h-7" />
                    <span className="text-sm">{t.modalEdit.uploadEvidence}</span>
                    <span className="text-[11px] text-white/30">{t.modalEdit.optionalMax(MAX_ATTACHMENTS)}</span>
                  </button>
                ) : attachments.length < MAX_ATTACHMENTS ? (
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    disabled={uploading}
                    data-testid="button-upload-evidence"
                    className="w-full py-2 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" /> {t.modalEdit.addFile(attachments.length, MAX_ATTACHMENTS)}
                  </button>
                ) : (
                  <p className="text-center text-[11px] text-white/40">{t.modalEdit.maxReached(MAX_ATTACHMENTS)}</p>
                )}
              </div>
            )}

            {/* Category */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">{t.modalEdit.mainCategory}</Label>
              <Select value={categoryId} onValueChange={(v) => { setCategoryId(v); setAdvanceCashSubCategoryId(null); setRoomOccupants([]); setOccupantsOpen(false); }}>
                <SelectTrigger className="expense-modal-input" data-testid="select-category">
                  <SelectValue placeholder={t.modalEdit.selectCategoryPlaceholder} />
                </SelectTrigger>
                <SelectContent className="bg-[#111] border-white/10 text-white">
                  {displayCategories.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)} className="focus:bg-[#E8FF00]/10 focus:text-[#E8FF00]">
                      {c.categoryName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Advance Cash Sub-Category */}
            {isAdvanceCash(selectedCatName) && (
              <div className="space-y-1.5">
                <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">
                  {t.modalEdit.subCategoryAdvance} <span className="text-red-400">*</span>
                </Label>
                <Select
                  value={advanceCashSubCategoryId ? String(advanceCashSubCategoryId) : ""}
                  onValueChange={(v) => setAdvanceCashSubCategoryId(v ? Number(v) : null)}
                >
                  <SelectTrigger className="expense-modal-input" data-testid="select-advance-sub-category">
                    <SelectValue placeholder={t.modalEdit.selectSubCategoryPlaceholder} />
                  </SelectTrigger>
                  <SelectContent className="bg-[#111] border-white/10 text-white">
                    {advanceCashSubCats.filter((s) => s.isActive).map((s) => (
                      <SelectItem key={s.id} value={String(s.id)} className="focus:bg-[#E8FF00]/10 focus:text-[#E8FF00]">
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Accommodation fields */}
            {isAccommodationSelected && (
              <div className="rounded-xl border border-[#E8FF00]/15 bg-[#E8FF00]/5 p-4 space-y-4">
                <div className="flex items-center gap-2">
                  <BedDouble className="w-4 h-4 text-[#E8FF00]" />
                  <p className="text-xs text-[#E8FF00] uppercase tracking-wide font-medium">{t.modalEdit.roomDetails}</p>
                </div>

                {/* Room type toggle */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalEdit.roomTypeLabel}</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["single", "shared"] as const).map((rt) => (
                      <button
                        key={rt}
                        type="button"
                        onClick={() => setRoomType(rt)}
                        data-testid={`room-type-${rt}`}
                        className={`flex items-center justify-center gap-2 py-2 rounded-xl border text-sm font-medium transition-all ${
                          roomType === rt
                            ? "bg-[#E8FF00]/15 border-[#E8FF00]/50 text-[#E8FF00]"
                            : "bg-white/5 border-white/10 text-white/50 hover:border-white/20"
                        }`}
                      >
                        <BedDouble className="w-3.5 h-3.5" />
                        {rt === "single" ? t.modalEdit.singleRoom : t.modalEdit.sharedRoom}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Occupant multi-select */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-white/50 flex items-center gap-1.5">
                      <Users className="w-3 h-3" /> {t.modalEdit.occupantsLabel} <span className="text-red-400">*</span>
                    </Label>
                    {allParticipants.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAllOccupants}
                        data-testid="occupants-select-all"
                        className="text-[11px] px-2.5 py-1 rounded-full border border-[#E8FF00]/40 text-[#E8FF00]/90 hover:bg-[#E8FF00]/10 transition-colors"
                      >
                        {allOccupantsSelected ? t.modalEdit.clearAll : t.modalEdit.selectAll}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOccupantsOpen((o) => !o)}
                      data-testid="occupants-trigger"
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-white/15 bg-white/5 text-sm text-left text-white/80 hover:border-white/25 transition-all"
                    >
                      <span className={roomOccupants.length === 0 ? "text-white/30" : ""}>
                        {roomOccupants.length === 0
                          ? t.modalEdit.selectOccupantsPlaceholder
                          : roomOccupants.map((o) => occupantLabel(o)).join(", ")}
                      </span>
                      <ChevronDown className={`w-4 h-4 text-white/40 transition-transform ${occupantsOpen ? "rotate-180" : ""}`} />
                    </button>
                    {occupantsOpen && (trip.participants ?? []).length > 0 && (
                      <div className="absolute top-full mt-1 left-0 right-0 z-50 rounded-xl border border-white/10 bg-[#111] shadow-xl overflow-hidden">
                        {(trip.participants ?? []).map((p) => {
                          const selected = roomOccupants.some(
                            (o) => (p.userId != null && o.userId === p.userId) || o.userName === p.userName,
                          );
                          const isManager = p.role === "PRESIDENT";
                          return (
                            <button
                              key={p.userId ?? p.userName}
                              type="button"
                              onClick={() => toggleOccupant({ userId: p.userId ?? null, userName: p.userName })}
                              className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-left hover:bg-white/5 transition-colors"
                            >
                              <div className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${selected ? "bg-[#E8FF00] border-[#E8FF00]" : "border-white/20"}`}>
                                {selected && <Check className="w-2.5 h-2.5 text-black" />}
                              </div>
                              <span className="flex-1 text-white/80">{formatParticipantName(p, lang)}</span>
                              {isManager && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30">President</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {occupantsOpen && (trip.participants ?? []).length === 0 && (
                      <div className="absolute top-full mt-1 left-0 right-0 z-50 rounded-xl border border-white/10 bg-[#111] px-3 py-3 text-xs text-white/30">
                        {t.modalEdit.noTravelers}
                      </div>
                    )}
                  </div>
                </div>

                {/* Cost per person */}
                {isOverseas ? (
                  costPerPersonUsd != null && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-xs text-white/50">{t.modalEdit.costPerPerson}</span>
                      <span className="text-sm font-bold text-[#E8FF00]" data-testid="cost-per-person">
                        ${costPerPersonUsd.toFixed(2)}
                      </span>
                    </div>
                  )
                ) : (
                  costPerPersonLak != null && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-xs text-white/50">{t.modalEdit.costPerPerson}</span>
                      <span className="text-sm font-bold text-[#E8FF00]" data-testid="cost-per-person">
                        {formatMoney(costPerPersonLak)}
                      </span>
                    </div>
                  )
                )}

                {/* Overseas allowance per occupant (always visible when overseas + occupants selected) */}
                {isOverseas && roomOccupants.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] text-white/40 uppercase tracking-wide px-0.5">{t.modalEdit.accommodationBudgetUsd}</p>
                    {roomOccupants.map((occ) => {
                      const participant = (trip.participants ?? []).find(
                        (p) => (occ.userId != null && p.userId === occ.userId) || p.userName === occ.userName,
                      );
                      const allowance = participant?.accommodationRateUsd ?? null;
                      return (
                        <div key={occ.userName} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs">
                          <span className="text-white/60">{occupantLabel(occ)}</span>
                          <span className="font-medium text-white/80" data-testid={`allowance-${occ.userName}`}>
                            {allowance != null && allowance > 0 ? t.modalEdit.perNightUsd(allowance.toFixed(2)) : "—"}
                          </span>
                        </div>
                      );
                    })}
                    {!usdToLakRate && (
                      <p className="text-[10px] text-white/30 px-0.5 pt-0.5">{t.modalEdit.noUsdRate}</p>
                    )}
                  </div>
                )}

                {/* Budget warnings */}
                {occupantWarnings.length > 0 && (
                  <div className="space-y-1.5">
                    {occupantWarnings.map((w) => (
                      <div key={w.userName} className="flex items-start gap-2 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-400">
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>
                          {w.currency === "USD"
                            ? <><span className="font-medium">{w.userName}</span>{t.modalEdit.overBudgetUsd(w.overUsd!.toFixed(2), w.rateUsd!.toFixed(2))}</>
                            : <><span className="font-medium">{w.userName}</span>{t.modalEdit.overBudgetLak(formatMoney(w.over!), formatMoney(w.rate!))}</>
                          }
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Description */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">{t.modalEdit.descriptionLabel} {isAccommodationSelected ? <span className="text-white/30 normal-case">({t.common.optional})</span> : <span className="text-red-400">*</span>}</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t.modalEdit.descriptionPlaceholder}
                rows={2}
                className="expense-modal-input resize-none"
                data-testid="input-description"
              />
            </div>

            {/* Currency + Budget + Actual */}
            <div className="rounded-xl border border-white/5 bg-black/20 p-4 space-y-3">
              <p className="text-xs text-white/40 uppercase tracking-wide font-medium">{t.modalEdit.currencyAndValue}</p>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalEdit.currency}</Label>
                  <Select value={currency} onValueChange={applyCurrency}>
                    <SelectTrigger className="expense-modal-input text-[#E8FF00] font-bold text-center" data-testid="select-currency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#111] border-white/10 text-white">
                      {currencyOptions.map((c) => (
                        <SelectItem key={c} value={c} className="focus:bg-[#E8FF00]/10 focus:text-[#E8FF00]">{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalEdit.budget}</Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/30" />
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={formatAmountDisplay(budgetAmount)}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/,/g, "");
                        if (raw === "" || /^\d*\.?\d*$/.test(raw)) setBudgetAmount(raw);
                      }}
                      placeholder="0"
                      className="expense-modal-input pl-7"
                      data-testid="input-budget-amount"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalEdit.actualPaid} *</Label>
                  <div className="relative">
                    <DollarSign className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/30" />
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={formatAmountDisplay(amountPaid)}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/,/g, "");
                        if (raw === "" || /^\d*\.?\d*$/.test(raw)) setAmountPaid(raw);
                      }}
                      placeholder="0"
                      className="expense-modal-input pl-7"
                      data-testid="input-amount"
                    />
                  </div>
                </div>
              </div>

              {currency !== "LAK" && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalEdit.exchangeRateLabel(currency)}</Label>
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

              {/* Warning: no derivable exchange rate for the selected currency */}
              {noRateForCurrency && (
                <div
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs"
                  data-testid="no-rate-warning"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{t.modalEdit.noRateDesc(currency)}</span>
                </div>
              )}

              <div className="flex justify-between items-center px-3 py-2 rounded-lg bg-white/5">
                <span className="text-xs text-white/40">{t.modalEdit.totalKip}</span>
                <span className="text-sm font-bold text-white" data-testid="text-amount-lak">
                  {formatMoney(amountLak)}
                </span>
              </div>
            </div>

            {/* Remaining + Remark */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col justify-center px-4 py-3 rounded-xl border border-white/10 bg-white/5">
                <span className="text-xs text-white/40 mb-1">{t.modalEdit.remaining}</span>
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
              <div className="space-y-1.5">
                <Label className="text-xs text-white/50">
                  {t.modalEdit.remark} {mode === "nobill" && <span className="text-red-400">*</span>}
                </Label>
                <Input
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder={mode === "nobill" ? t.modalEdit.remarkRequiredPlaceholder : t.modalEdit.remarkPlaceholder}
                  className="expense-modal-input"
                  data-testid="input-remark"
                />
              </div>
            </div>

            {/* Date */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">{t.modalEdit.date}</Label>
              <Input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="expense-modal-input"
                data-testid="input-date"
              />
            </div>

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
                      <Camera className="w-4 h-4" /> {hasAnyAttachment ? t.modalEdit.replaceFile : t.modalEdit.scanReceipt}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={isBusy}
                    data-testid="button-save-expense"
                    className="flex items-center justify-center gap-2 flex-1 bg-[#E8FF00] hover:bg-[#d4e800] text-black shadow-[0_0_15px_rgba(232,255,0,0.25)] py-2.5 rounded-xl text-sm font-bold transition-all hover:scale-[1.02] disabled:opacity-50 disabled:hover:scale-100"
                  >
                    {updateExpense.isPending ? (
                      <><Spinner className="w-4 h-4" /> {t.common.saving}...</>
                    ) : (
                      <><Save className="w-4 h-4" /> {t.modalEdit.saveEdit}</>
                    )}
                  </button>
                </div>
                {!deleteConfirm && (
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    disabled={isBusy}
                    data-testid="button-cancel-edit"
                    className="flex items-center justify-center w-full py-2.5 rounded-xl border border-white/10 bg-white/5 text-white/60 text-sm font-medium hover:bg-white/10 transition-all disabled:opacity-50"
                  >
                    {t.common.cancel}
                  </button>
                )}

                {expense?.isAutoGenerated && !canDeleteAuto ? (
                  <div
                    data-testid="auto-expense-delete-locked"
                    className="flex items-center justify-center gap-2 w-full py-2 rounded-xl border border-white/10 bg-white/5 text-white/40 text-xs"
                  >
                    <Lock className="w-3.5 h-3.5" /> {t.modalEdit.autoDeleteLocked}
                  </div>
                ) : !deleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(true)}
                    disabled={isBusy}
                    data-testid="button-delete-expense"
                    className="flex items-center justify-center gap-2 w-full py-2 rounded-xl border border-red-500/30 text-red-400 text-sm font-medium hover:bg-red-500/10 transition-all disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" /> {t.modalEdit.deleteExpenseLabel}
                  </button>
                ) : (
                  <div className="flex gap-2 w-full">
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(false)}
                      disabled={deleteExpense.isPending}
                      data-testid="button-delete-cancel"
                      className="flex-1 py-2 rounded-xl border border-white/10 bg-white/5 text-white/60 text-sm font-medium hover:bg-white/10 transition-all disabled:opacity-50"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!expense) return;
                        onOpenChange(false);
                        deleteExpense.mutate({ expenseId: expense.id });
                      }}
                      disabled={deleteExpense.isPending}
                      data-testid="button-delete-confirm"
                      className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white text-sm font-bold transition-all disabled:opacity-50"
                    >
                      {deleteExpense.isPending ? (
                        <><Spinner className="w-4 h-4" /> {t.modalEdit.deleting}</>
                      ) : (
                        <><Trash2 className="w-4 h-4" /> {t.modalEdit.confirmDelete}</>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </DialogFooter>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
