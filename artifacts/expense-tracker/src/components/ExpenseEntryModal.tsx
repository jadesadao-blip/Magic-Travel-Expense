import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  useCreateExpense,
  useScanReceipt,
  useRequestUploadUrl,
  useGetCurrentUser,
  useListExchangeLogs,
  getGetTripQueryKey,
  getGetTripTimelineQueryKey,
  getGetDashboardQueryKey,
  getGetTripSummaryQueryKey,
  getGetSettlementPreviewQueryKey,
  getListExchangeLogsQueryKey,
  customFetch,
  type TripDetail,
  type AttachmentInput,
} from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useI18n } from "@/i18n";
import { buildCurrencyRates, availableCurrencies } from "@/lib/exchangeRates";
import { formatParticipantName } from "@/lib/participantName";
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
  Save,
  BedDouble,
  Users,
  Check,
  ChevronDown,
  X,
  Upload,
} from "lucide-react";

function getCurrencySymbol(c: string): string {
  const m: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return m[c] ?? c;
}

type Mode = "scan" | "nobill";

const MAX_ATTACHMENTS = 5;
type AttItem = {
  attachment: AttachmentInput;
  previewUrl: string;
  isPdf: boolean;
  fileName: string;
};

interface SubCat { id: number; name: string; isActive: boolean; }

function isAdvanceCash(name: string | null | undefined): boolean {
  if (!name) return false;
  return name === "ເງິນແຮ" || name.startsWith("V.");
}

function isAccommodation(name: string | null | undefined): boolean {
  return name === "ຄ່າທີ່ພັກ";
}

// Per-person categories (flight / visa / transport) where an expense is recorded
// against one or more travellers. These get a participant name picker so the user
// can record whose ticket it is — or everyone at once — instead of free-typing.
const PERSON_PICK_KEYWORDS = [
  "ຄ່າປີ້ຍົນ", "ຄ່າປີ້", "flight", "ticket",
  "ຄ່າວີຊາ", "visa",
  "ຄ່າເດີນທາງ", "transport", "travel",
];

function isPersonPick(name: string | null | undefined): boolean {
  if (!name) return false;
  if (isAccommodation(name) || isAdvanceCash(name)) return false;
  const lower = name.toLowerCase();
  return PERSON_PICK_KEYWORDS.some((k) => lower.includes(k.toLowerCase()));
}

type RoomOccupant = { userId: number | null; userName: string };

interface Props {
  trip: TripDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function toDateInput(d: Date): string {
  return d.toISOString().split("T")[0];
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

export default function ExpenseEntryModal({ trip, open, onOpenChange }: Props) {
  const { t, lang } = useI18n();
  const queryClient = useQueryClient();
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

  // Default the currency picker to the currency the reserve (ເງິນແຮ) was
  // disbursed in when it is unambiguous, otherwise the trip base currency.
  const defaultCurrency = useMemo(() => {
    const reserveCurrencies = new Set(
      (trip.categories ?? [])
        .filter((c) => isAdvanceCash(c.categoryName))
        .map((c) => c.currency ?? "LAK"),
    );
    if (reserveCurrencies.size === 1) {
      const c = [...reserveCurrencies][0];
      if (c && currencyOptions.includes(c)) return c;
    }
    if (trip.baseCurrency && currencyOptions.includes(trip.baseCurrency)) {
      return trip.baseCurrency;
    }
    return "LAK";
  }, [trip.categories, trip.baseCurrency, currencyOptions]);

  const displayCategories = useMemo(() => {
    if (!trip.categories) return [];
    const seen = new Set<string>();
    return trip.categories.filter((c) => {
      if (trip.perDiemEnabled && c.categoryName.toLowerCase().includes("ອັດຕາກິນ")) return false;
      if (seen.has(c.categoryName)) return false;
      seen.add(c.categoryName);
      return true;
    });
  }, [trip.categories, trip.perDiemEnabled]);

  const defaultCategoryId = useMemo(() => {
    const vCat = displayCategories.find((c) => isAdvanceCash(c.categoryName));
    if (vCat) return String(vCat.id);
    if (displayCategories.length) return String(displayCategories[0].id);
    return "";
  }, [displayCategories]);

  const [mode, setMode] = useState<Mode>("scan");
  const [categoryId, setCategoryId] = useState<string>(defaultCategoryId);
  const [advanceCashSubCategoryId, setAdvanceCashSubCategoryId] = useState<number | null>(null);
  const [advanceCashSubCategoryCustom, setAdvanceCashSubCategoryCustom] = useState("");
  const [subCatOpen, setSubCatOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [currency, setCurrency] = useState("LAK");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [expenseDate, setExpenseDate] = useState(
    toDateInput(new Date()),
  );
  const [remark, setRemark] = useState("");
  const [attachments, setAttachments] = useState<AttItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);
  const [roomType, setRoomType] = useState<"single" | "shared">("single");
  const [roomOccupants, setRoomOccupants] = useState<RoomOccupant[]>([]);
  const [occupantsOpen, setOccupantsOpen] = useState(false);
  const [customSplit, setCustomSplit] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Record<string, string>>({});

  const { data: currentUser } = useGetCurrentUser();
  const { data: advanceCashSubCats = [] } = useQuery<SubCat[]>({
    queryKey: ["advance-cash-sub-categories"],
    enabled: !!currentUser,
    queryFn: async () => {
      return customFetch<SubCat[]>("/api/advance-cash-sub-categories");
    },
    staleTime: 5 * 60 * 1000,
  });

  const requestUpload = useRequestUploadUrl();
  const scanReceipt = useScanReceipt();

  const createExpense = useCreateExpense({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripTimelineQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(trip.id) });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        toast({ title: t.common.savedTitle, description: t.modalExpense.toastSavedDesc });
        if (data?.budgetWarning) {
          const w = data.budgetWarning;
          const allocated = formatMoney(w.allocatedLak);
          const actual = formatMoney(w.actualLak);
          toast({
            variant: "destructive",
            title: t.modalExpense.overBudgetTitle(w.categoryName ?? t.modalExpense.categoryFallback),
            description: (
              <div className="space-y-1">
                <p>{t.modalExpense.overBudgetSummary(actual, allocated, w.overagePercent)}</p>
                {w.rows && w.rows.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs opacity-90">
                    {w.rows.map((r, i) => (
                      <li key={i}>
                        {t.modalExpense.overBudgetRow(r.subItem ?? t.modalExpense.rowFallback, formatMoney(r.actualLak), formatMoney(r.allocatedLak), r.overagePercent)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ),
            duration: Infinity,
          });
        }
        resetAndClose();
      },
      onError: (err: unknown) => {
        const status = (err as { status?: number }).status;
        const code = (err as { data?: { code?: string } })?.data?.code;
        if (status === 409) {
          if (code === "CONCURRENT_LOCK") {
            toast({ variant: "destructive", title: t.modalExpense.concurrentLockTitle, description: t.modalExpense.concurrentLockDesc });
          } else {
            toast({ variant: "destructive", title: t.modalExpense.duplicateTitle, description: t.modalExpense.duplicateDesc });
          }
          return;
        }
        if (status === 422) {
          toast({ variant: "destructive", title: t.modalExpense.noRateTitle, description: t.modalExpense.noRateDesc(currency) });
          return;
        }
        if (err instanceof TypeError || status == null) {
          toast({ variant: "destructive", title: t.common.offlineTitle, description: t.common.offlineHint });
          return;
        }
        const msg =
          (err as { data?: { error?: string } })?.data?.error ||
          t.modalExpense.saveFailedDesc;
        toast({ variant: "destructive", title: t.common.errorTitle, description: msg });
      },
    },
  });

  useEffect(() => {
    if (open) {
      setCategoryId(defaultCategoryId);
      setCurrency(defaultCurrency);
      const rate = currencyRates.get(defaultCurrency);
      setExchangeRate(rate && rate > 0 ? String(rate) : "1");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultCategoryId, defaultCurrency]);

  function resetForm() {
    setMode("scan");
    setCategoryId(defaultCategoryId);
    setAdvanceCashSubCategoryId(null);
    setAdvanceCashSubCategoryCustom("");
    setSubCatOpen(false);
    setDescription("");
    setAmountPaid("");
    setCurrency(defaultCurrency);
    const rate = currencyRates.get(defaultCurrency);
    setExchangeRate(rate && rate > 0 ? String(rate) : "1");
    setExpenseDate(toDateInput(new Date()));
    setRemark("");
    setAttachments((prev) => {
      prev.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      return [];
    });
    setScanFailed(false);
    setRoomType("single");
    setRoomOccupants([]);
    setOccupantsOpen(false);
    setCustomSplit(false);
    setSplitAmounts({});
  }

  function resetAndClose() {
    resetForm();
    onOpenChange(false);
  }

  function applyCurrency(cur: string) {
    setCurrency(cur);
    const rate = currencyRates.get(cur);
    setExchangeRate(rate && rate > 0 ? String(rate) : "1");
  }

  function clearAttachments() {
    setAttachments((prev) => {
      prev.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      return [];
    });
    setScanFailed(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (attachInputRef.current) attachInputRef.current.value = "";
  }

  function removeAttachment(index: number) {
    setAttachments((prev) => {
      const item = prev[index];
      if (item) URL.revokeObjectURL(item.previewUrl);
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) setScanFailed(false);
      return next;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (attachInputRef.current) attachInputRef.current.value = "";
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    clearAttachments();
  }

  function isAllowedFile(f: File): boolean {
    return f.type.startsWith("image/") || f.type.toLowerCase().includes("pdf");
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
      toast({
        title: t.modalExpense.scanSuccessTitle,
        description: t.modalExpense.scanSuccessDesc,
      });
    } catch {
      setScanFailed(true);
      toast({
        variant: "destructive",
        title: t.modalExpense.scanFailedTitle,
        description: t.modalExpense.scanFailedDesc,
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
      toast({ variant: "destructive", title: t.modalExpense.maxAttachmentsTitle(MAX_ATTACHMENTS) });
      return;
    }
    const allowed = picked.filter(isAllowedFile);
    if (allowed.length < picked.length) {
      toast({ variant: "destructive", title: t.modalExpense.onlyImagesPdf });
    }
    const toUpload = allowed.slice(0, room);
    if (allowed.length > room) {
      toast({ title: t.modalExpense.maxAttachReachedTitle(MAX_ATTACHMENTS), description: t.modalExpense.maxAttachReachedDesc(room) });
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

      if (doScan && wasEmpty && uploaded.length > 0) {
        await runScan(uploaded[0].attachment.fileUrl);
      } else {
        toast({ title: t.modalExpense.uploadSuccessTitle, description: t.modalExpense.uploadSuccessDesc(uploaded.length) });
      }
    } catch {
      uploaded.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      toast({
        variant: "destructive",
        title: t.modalExpense.uploadFailedTitle,
        description: t.modalExpense.uploadFailedDesc,
      });
    } finally {
      setUploading(false);
    }
  }

  const noRateForCurrency = currency !== "LAK" && !currencyRates.has(currency);

  const amountLak = useMemo(() => {
    const paid = parseFloat(amountPaid) || 0;
    const rate = parseFloat(exchangeRate) || 0;
    return Math.round(paid * rate);
  }, [amountPaid, exchangeRate]);

  // Advance Cash categories — balance display and warning
  const advanceCash = useMemo(
    () =>
      (trip.categories ?? [])
        .filter((c) => isAdvanceCash(c.categoryName))
        .reduce((s, c) => s + c.allocatedAmountLak, 0),
    [trip.categories],
  );

  // Spend charged to the reserve. Only expenses attributed to an advance-cash
  // category draw down the reserve, so the balance must subtract reserve-only
  // spend — NOT trip.totalSpent (which includes flight / accommodation / visa
  // and every other category that now charges its own budget).
  const advanceCashSpent = useMemo(
    () =>
      (trip.categories ?? [])
        .filter((c) => isAdvanceCash(c.categoryName))
        .reduce((s, c) => s + (c.spentAmount ?? 0), 0),
    [trip.categories],
  );

  const selectedCategory = trip.categories?.find((c) => String(c.id) === categoryId);
  const isAdvanceCashSelected = isAdvanceCash(selectedCategory?.categoryName);
  const isAccommodationSelected = isAccommodation(selectedCategory?.categoryName);
  const isPersonPickSelected = isPersonPick(selectedCategory?.categoryName);
  const currentAdvanceBalance = advanceCash - advanceCashSpent;
  // The reserve balance and over-reserve warning only apply when the expense is
  // attributed to the advance-cash reserve ("ເງິນແຮ" / "V."). Flight /
  // accommodation / visa and every other category charge their own budget, so
  // they never surface the reserve UI.
  const exceedsAdvance =
    isAdvanceCashSelected &&
    advanceCash > 0 &&
    amountLak > 0 &&
    amountLak > currentAdvanceBalance;

  const formatMoney = (val: number) =>
    new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) + " ₭";

  const isOverseas = trip.baseCurrency !== "LAK";
  const usdToLakRate = useMemo(() => {
    if (!isOverseas) return null;
    const r = (trip.exchangeRates ?? []).find((e) => e.currency === "USD");
    return r && r.rate > 0 ? r.rate : null;
  }, [isOverseas, trip.exchangeRates]);

  const costPerPersonLak = useMemo(() => {
    if (!isAccommodationSelected || roomOccupants.length === 0 || amountLak <= 0) return null;
    return Math.round(amountLak / roomOccupants.length);
  }, [isAccommodationSelected, roomOccupants.length, amountLak]);

  const costPerPersonUsd = useMemo(() => {
    if (!isOverseas || !isAccommodationSelected || roomOccupants.length === 0 || amountLak <= 0) return null;
    if (!usdToLakRate) return null;
    return amountLak / usdToLakRate / roomOccupants.length;
  }, [isOverseas, isAccommodationSelected, roomOccupants.length, amountLak, usdToLakRate]);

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

  function toggleOccupant(p: { userId: number | null; userName: string }) {
    setRoomOccupants((prev) => {
      const exists = prev.some((o) => (p.userId != null && o.userId === p.userId) || o.userName === p.userName);
      if (exists) return prev.filter((o) => !((p.userId != null && o.userId === p.userId) || o.userName === p.userName));
      return [...prev, { userId: p.userId ?? null, userName: p.userName }];
    });
  }

  const allParticipants = trip.participants ?? [];
  const allPeopleSelected =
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

  function occupantKey(o: RoomOccupant): string {
    return o.userId != null ? `u${o.userId}` : `n${o.userName}`;
  }

  function setSplitAmount(o: RoomOccupant, value: string) {
    setSplitAmounts((prev) => ({ ...prev, [occupantKey(o)]: value }));
  }

  function toggleSelectAllPeople() {
    setRoomOccupants((prev) =>
      prev.length === allParticipants.length
        ? []
        : allParticipants.map((p) => ({ userId: p.userId ?? null, userName: p.userName })),
    );
  }

  function handleSubmit() {
    if (isBusy) return;
    if (!amountPaid || parseFloat(amountPaid) <= 0) {
      toast({ variant: "destructive", title: t.modalExpense.enterAmountTitle });
      return;
    }
    const pickedNames = roomOccupants.map((o) => o.userName).join(", ");
    const effectiveDescription =
      description.trim() ||
      (isAccommodationSelected
        ? roomOccupants.length > 0
          ? `ຄ່າທີ່ພັກ — ${pickedNames}`
          : "ຄ່າທີ່ພັກ"
        : isPersonPickSelected
          ? roomOccupants.length > 0
            ? `${selectedCategory?.categoryName ?? ""} — ${pickedNames}`.trim()
            : ""
          : selectedCategory?.categoryName ?? "");
    if (!effectiveDescription) {
      toast({
        variant: "destructive",
        title: t.modalExpense.enterDescTitle,
        description: isPersonPickSelected
          ? t.modalExpense.enterDescPersonPick
          : t.modalExpense.enterDescDefault,
      });
      return;
    }
    if (isAdvanceCashSelected && !advanceCashSubCategoryId && !advanceCashSubCategoryCustom.trim()) {
      toast({ variant: "destructive", title: t.modalExpense.enterSubCatTitle, description: t.modalExpense.enterSubCatDesc });
      return;
    }
    if (isAccommodationSelected && roomOccupants.length === 0) {
      toast({ variant: "destructive", title: t.modalExpense.selectOccupantTitle, description: t.modalExpense.selectOccupantDesc });
      return;
    }
    if (noRateForCurrency) {
      toast({ variant: "destructive", title: t.modalExpense.noRateTitle, description: t.modalExpense.noRateDesc(currency) });
      return;
    }

    // Build CUSTOM split details when the user typed manual per-person amounts
    // (ported from the mobile expense sheet).
    const useCustomSplit =
      customSplit &&
      (isAccommodationSelected || isPersonPickSelected) &&
      roomOccupants.length > 0;
    let splitDetails:
      | { userId: number | null; userName: string; allocatedRate: number; allocatedAmountLak: number }[]
      | undefined;
    if (useCustomSplit) {
      const total = parseFloat(amountPaid);
      const shares = roomOccupants.map((o) => ({
        occupant: o,
        share: Number(splitAmounts[occupantKey(o)] ?? ""),
      }));
      if (shares.some(({ share }) => isNaN(share) || share < 0)) {
        toast({ variant: "destructive", title: t.modalExpense.enterAmountTitle });
        return;
      }
      const sum = shares.reduce((acc, { share }) => acc + share, 0);
      if (Math.abs(sum - total) > 0.01) {
        toast({
          variant: "destructive",
          title: t.modalExpense.splitSumMismatch(
            sum.toLocaleString("en-US"),
            total.toLocaleString("en-US"),
          ),
        });
        return;
      }
      const rate = parseFloat(exchangeRate) || 1;
      splitDetails = shares.map(({ occupant, share }) => ({
        userId: occupant.userId,
        userName: occupant.userName,
        allocatedRate: total > 0 ? share / total : 0,
        allocatedAmountLak: Math.round(share * rate * 100) / 100,
      }));
    }

    createExpense.mutate({
      tripId: trip.id,
      data: {
        categoryId: categoryId ? Number(categoryId) : null,
        advanceCashSubCategoryId: isAdvanceCashSelected ? (advanceCashSubCategoryId ?? null) : null,
        expenseDate: new Date(expenseDate).toISOString(),
        description: effectiveDescription,
        amountPaid: parseFloat(amountPaid),
        currency,
        exchangeRate: parseFloat(exchangeRate) || 1,
        isNoBill: mode === "nobill",
        remark: remark.trim() || undefined,
        attachments: attachments.length > 0 ? attachments.map((a) => a.attachment) : undefined,
        roomType: isAccommodationSelected ? roomType : undefined,
        roomOccupants:
          (isAccommodationSelected || isPersonPickSelected) && roomOccupants.length > 0
            ? roomOccupants
            : undefined,
        // Flight/visa/transport costs picked for several travellers are split
        // evenly across them so each traveller's actual is attributed to their
        // own budget row (accommodation keeps the default proportional split).
        // When the user typed manual per-person amounts, a CUSTOM split with
        // explicit details is sent instead (parity with the mobile app).
        splitMethod: useCustomSplit
          ? "CUSTOM"
          : isPersonPickSelected && roomOccupants.length > 0
            ? "EQUAL"
            : undefined,
        splitDetails,
      },
    });
  }

  function renderSplitSection() {
    if (roomOccupants.length === 0) return null;
    const remaining =
      (parseFloat(amountPaid) || 0) -
      roomOccupants.reduce((acc, o) => acc + (Number(splitAmounts[occupantKey(o)]) || 0), 0);
    return (
      <div className="space-y-2" data-testid="split-section">
        <Label className="text-xs text-white/50">{t.modalExpense.splitMethodLabel}</Label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="split-method-equal"
            aria-pressed={!customSplit}
            onClick={() => setCustomSplit(false)}
            className={`py-2 rounded-xl border text-sm font-medium transition-all ${
              !customSplit
                ? "bg-[#E8FF00]/15 border-[#E8FF00]/50 text-[#E8FF00]"
                : "bg-white/5 border-white/10 text-white/50 hover:border-white/20"
            }`}
          >
            {t.modalExpense.splitEqual}
          </button>
          <button
            type="button"
            data-testid="split-method-custom"
            aria-pressed={customSplit}
            onClick={() => setCustomSplit(true)}
            className={`py-2 rounded-xl border text-sm font-medium transition-all ${
              customSplit
                ? "bg-[#E8FF00]/15 border-[#E8FF00]/50 text-[#E8FF00]"
                : "bg-white/5 border-white/10 text-white/50 hover:border-white/20"
            }`}
          >
            {t.modalExpense.splitCustom}
          </button>
        </div>
        {customSplit && (
          <div className="space-y-1.5">
            {roomOccupants.map((o) => (
              <div key={occupantKey(o)} className="flex items-center gap-2">
                <span className="flex-1 min-w-0 truncate text-xs text-white/70">
                  {occupantLabel(o)}
                </span>
                <Input
                  data-testid={`split-amount-${o.userName}`}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={splitAmounts[occupantKey(o)] ?? ""}
                  onChange={(e) => setSplitAmount(o, e.target.value)}
                  placeholder={t.modalExpense.splitAmountPlaceholder}
                  className="w-32 bg-white/5 border-white/15 text-right text-sm"
                />
              </div>
            ))}
            <p className="text-[11px] text-white/40 text-right" data-testid="split-remaining">
              {t.modalExpense.splitRemaining(remaining.toLocaleString("en-US"))}
            </p>
          </div>
        )}
      </div>
    );
  }

  async function handleRetryScan() {
    const first = attachments[0];
    if (!first) return;
    await runScan(first.attachment.fileUrl);
  }

  const isBusy = uploading || scanning || createExpense.isPending;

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
              <div className="absolute bottom-1 left-1 bg-[#E8FF00] text-black rounded-full p-0.5" title={t.modalExpense.scannedReceiptTitle}>
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
            )}
            <button
              type="button"
              onClick={() => removeAttachment(i)}
              disabled={uploading}
              aria-label={t.modalExpense.removeFile}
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

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : resetAndClose())}>
      <DialogContent
        data-testid="add-expense-sheet"
        className="max-w-lg max-h-[92dvh] overflow-y-auto p-0 border border-border bg-card"
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="relative overflow-hidden rounded-[inherit]">
          {/* Full-modal loading overlay */}
          {(uploading || scanning) && (
            <div className="absolute inset-0 z-50 rounded-[inherit] bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center gap-4">
              <Spinner className="w-9 h-9 text-[#E8FF00]" />
              <p className="text-sm font-semibold text-white tracking-wide">
                {scanning ? t.modalExpense.scanning : t.modalExpense.uploadingOverlay}
              </p>
              <p className="text-xs text-white/40">{t.modalExpense.pleaseWait}</p>
            </div>
          )}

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
                    {t.modalExpense.title}
                  </DialogTitle>
                  <DialogDescription className="sr-only">{t.modalExpense.subtitle}</DialogDescription>
                  <p className="text-xs text-white/40 mt-0.5">{t.modalExpense.subtitle}</p>
                </div>
              </div>
            </DialogHeader>

            {/* Mode toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => switchMode("scan")}
                data-testid="tab-scan"
                className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                  mode === "scan"
                    ? "bg-[#E8FF00]/10 border-[#E8FF00]/40 text-[#E8FF00]"
                    : "bg-white/5 border-white/10 text-white/60 hover:bg-[#E8FF00]/5 hover:border-[#E8FF00]/20 hover:text-[#E8FF00]/60"
                }`}
              >
                <Camera className="w-4 h-4" /> {t.modalExpense.tabScan}
              </button>
              <button
                type="button"
                onClick={() => switchMode("nobill")}
                data-testid="tab-nobill"
                className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                  mode === "nobill"
                    ? "bg-[#E8FF00]/10 border-[#E8FF00]/40 text-[#E8FF00]"
                    : "bg-white/5 border-white/10 text-white/60 hover:bg-[#E8FF00]/5 hover:border-[#E8FF00]/20 hover:text-[#E8FF00]/60"
                }`}
              >
                <Receipt className="w-4 h-4" /> {t.modalExpense.tabNoBill}
              </button>
            </div>

            {/* Hidden file inputs — scan input runs OCR on the first receipt;
                attach input adds supporting documents (image/PDF) without scanning. */}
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

            {/* Receipt upload zone (with bill) */}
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
                      <span className="text-sm">{t.modalExpense.captureOrScan}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => attachInputRef.current?.click()}
                      data-testid="button-upload-files"
                      className="w-full py-2.5 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all flex items-center justify-center gap-2"
                    >
                      <Upload className="w-4 h-4" /> {t.modalExpense.uploadAttachNoScan}
                    </button>
                    <p className="text-center text-[11px] text-white/30">{t.modalExpense.fileHint(MAX_ATTACHMENTS)}</p>
                  </div>
                ) : attachments.length < MAX_ATTACHMENTS ? (
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    disabled={uploading}
                    data-testid="button-upload-files"
                    className="w-full py-2 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" /> {t.modalExpense.addAttachment(attachments.length, MAX_ATTACHMENTS)}
                  </button>
                ) : (
                  <p className="text-center text-[11px] text-white/40">{t.modalExpense.attachmentsFull(MAX_ATTACHMENTS)}</p>
                )}

                {scanFailed && !uploading && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400" data-testid="scan-failed-notice">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{t.modalExpense.scanFailedNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRetryScan}
                      disabled={scanReceipt.isPending}
                      data-testid="button-retry-scan"
                      className="mt-2 w-full py-1.5 rounded-lg border border-red-500/30 text-red-400 text-sm hover:bg-red-500/10 transition-all disabled:opacity-50"
                    >
                      {scanReceipt.isPending ? (
                        <span className="flex items-center justify-center gap-1.5"><Spinner className="w-3.5 h-3.5" /> {t.modalExpense.scanning}</span>
                      ) : (
                        t.modalExpense.rescan
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Evidence upload zone (no-bill) — optional supporting documents */}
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
                    <span className="text-sm">{t.modalExpense.uploadEvidence}</span>
                    <span className="text-[11px] text-white/30">{t.modalExpense.evidenceHint(MAX_ATTACHMENTS)}</span>
                  </button>
                ) : attachments.length < MAX_ATTACHMENTS ? (
                  <button
                    type="button"
                    onClick={() => attachInputRef.current?.click()}
                    disabled={uploading}
                    data-testid="button-upload-evidence"
                    className="w-full py-2 rounded-xl border border-[#E8FF00]/30 bg-[#E8FF00]/5 text-[#E8FF00]/70 text-sm hover:bg-[#E8FF00]/10 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" /> {t.modalExpense.addFile(attachments.length, MAX_ATTACHMENTS)}
                  </button>
                ) : (
                  <p className="text-center text-[11px] text-white/40">{t.modalExpense.attachmentsFull(MAX_ATTACHMENTS)}</p>
                )}
              </div>
            )}

            {/* Category */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">{t.modalExpense.mainCategoryLabel}</Label>
              <Select value={categoryId} onValueChange={(v) => { setCategoryId(v); setAdvanceCashSubCategoryId(null); setAdvanceCashSubCategoryCustom(""); setSubCatOpen(false); setRoomOccupants([]); setOccupantsOpen(false); setCustomSplit(false); setSplitAmounts({}); }}>
                <SelectTrigger className="expense-modal-input" data-testid="select-category">
                  <SelectValue placeholder={t.modalExpense.categoryPlaceholder} />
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

            {/* Advance Cash Sub-Category — combobox with free-text */}
            {isAdvanceCashSelected && (
              <div className="space-y-1.5">
                <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">
                  {t.modalExpense.subCategoryLabel} <span className="text-red-400">*</span>
                </Label>
                <div className="relative" data-testid="select-advance-sub-category">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={advanceCashSubCategoryCustom}
                      onChange={(e) => {
                        setAdvanceCashSubCategoryCustom(e.target.value);
                        setAdvanceCashSubCategoryId(null);
                        setSubCatOpen(true);
                      }}
                      onFocus={() => setSubCatOpen(true)}
                      placeholder={t.modalExpense.subCategoryPlaceholder}
                      className="expense-modal-input w-full pr-8 text-sm"
                      autoComplete="off"
                    />
                    {advanceCashSubCategoryCustom ? (
                      <button
                        type="button"
                        onClick={() => { setAdvanceCashSubCategoryCustom(""); setAdvanceCashSubCategoryId(null); setSubCatOpen(false); }}
                        className="absolute right-2.5 text-white/30 hover:text-white/60"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <ChevronDown className="absolute right-2.5 w-3.5 h-3.5 text-white/30 pointer-events-none" />
                    )}
                  </div>
                  {subCatOpen && (() => {
                    const filtered = advanceCashSubCats
                      .filter((s) => s.isActive && s.name.toLowerCase().includes(advanceCashSubCategoryCustom.toLowerCase()));
                    if (filtered.length === 0 && !advanceCashSubCategoryCustom) return null;
                    return (
                      <div className="absolute top-full mt-1 left-0 right-0 z-50 rounded-xl border border-white/10 bg-[#111] shadow-xl overflow-hidden max-h-48 overflow-y-auto">
                        {filtered.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setAdvanceCashSubCategoryId(s.id);
                              setAdvanceCashSubCategoryCustom(s.name);
                              setSubCatOpen(false);
                            }}
                            className="w-full text-left px-3 py-2.5 text-sm text-white/80 hover:bg-[#E8FF00]/10 hover:text-[#E8FF00] transition-colors flex items-center gap-2"
                          >
                            {advanceCashSubCategoryId === s.id && <Check className="w-3 h-3 text-[#E8FF00] shrink-0" />}
                            {advanceCashSubCategoryId !== s.id && <span className="w-3 h-3 shrink-0" />}
                            {s.name}
                          </button>
                        ))}
                        {advanceCashSubCategoryCustom.trim() && !filtered.some((s) => s.name.toLowerCase() === advanceCashSubCategoryCustom.toLowerCase()) && (
                          <div className="px-3 py-2 text-[11px] text-white/30 border-t border-white/5">
                            {t.modalExpense.useAsNew(advanceCashSubCategoryCustom)}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
                {/* close dropdown when clicking outside */}
                {subCatOpen && (
                  <div className="fixed inset-0 z-40" onClick={() => setSubCatOpen(false)} />
                )}
              </div>
            )}

            {/* Accommodation fields */}
            {isAccommodationSelected && (
              <div className="rounded-xl border border-[#E8FF00]/15 bg-[#E8FF00]/5 p-4 space-y-4">
                <div className="flex items-center gap-2">
                  <BedDouble className="w-4 h-4 text-[#E8FF00]" />
                  <p className="text-xs text-[#E8FF00] uppercase tracking-wide font-medium">{t.modalExpense.roomDetails}</p>
                </div>

                {/* Room type toggle */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalExpense.roomTypeLabel}</Label>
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
                        {rt === "single" ? t.modalExpense.roomSingle : t.modalExpense.roomShared}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Occupant multi-select */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-white/50 flex items-center gap-1.5">
                      <Users className="w-3 h-3" /> {t.modalExpense.occupantsLabel} <span className="text-red-400">*</span>
                    </Label>
                    {allParticipants.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAllPeople}
                        data-testid="occupants-select-all"
                        className="text-[11px] px-2.5 py-1 rounded-full border border-[#E8FF00]/40 text-[#E8FF00]/90 hover:bg-[#E8FF00]/10 transition-colors"
                      >
                        {allPeopleSelected ? t.modalExpense.clearAll : t.modalExpense.selectAll}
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
                          ? t.modalExpense.selectOccupants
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
                        {t.modalExpense.noTravelers}
                      </div>
                    )}
                  </div>
                </div>

                {/* Cost per person */}
                {isOverseas ? (
                  costPerPersonUsd != null && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-xs text-white/50">{t.modalExpense.costPerPerson}</span>
                      <span className="text-sm font-bold text-[#E8FF00]" data-testid="cost-per-person">
                        ${costPerPersonUsd.toFixed(2)}
                      </span>
                    </div>
                  )
                ) : (
                  costPerPersonLak != null && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/5 border border-white/10">
                      <span className="text-xs text-white/50">{t.modalExpense.costPerPerson}</span>
                      <span className="text-sm font-bold text-[#E8FF00]" data-testid="cost-per-person">
                        {formatMoney(costPerPersonLak)}
                      </span>
                    </div>
                  )
                )}

                {renderSplitSection()}

                {/* Overseas allowance per occupant (always visible when overseas + occupants selected) */}
                {isOverseas && roomOccupants.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] text-white/40 uppercase tracking-wide px-0.5">{t.modalExpense.accommodationBudgetUsd}</p>
                    {roomOccupants.map((occ) => {
                      const participant = (trip.participants ?? []).find(
                        (p) => (occ.userId != null && p.userId === occ.userId) || p.userName === occ.userName,
                      );
                      const allowance = participant?.accommodationRateUsd ?? null;
                      return (
                        <div key={occ.userName} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs">
                          <span className="text-white/60">{occupantLabel(occ)}</span>
                          <span className="font-medium text-white/80" data-testid={`allowance-${occ.userName}`}>
                            {allowance != null && allowance > 0 ? t.modalExpense.perNight(`$${allowance.toFixed(2)}`) : "—"}
                          </span>
                        </div>
                      );
                    })}
                    {!usdToLakRate && (
                      <p className="text-[10px] text-white/30 px-0.5 pt-0.5">{t.modalExpense.noUsdRate}</p>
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
                            ? <><span className="font-medium">{w.userName}</span>: {t.modalExpense.overBudget(`$${w.overUsd!.toFixed(2)}`, `$${w.rateUsd!.toFixed(2)}`)}</>
                            : <><span className="font-medium">{w.userName}</span>: {t.modalExpense.overBudget(formatMoney(w.over!), formatMoney(w.rate!))}</>
                          }
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Per-person picker (flight / visa / transport) */}
            {isPersonPickSelected && (
              <div className="rounded-xl border border-[#E8FF00]/15 bg-[#E8FF00]/5 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#E8FF00]" />
                    <p className="text-xs text-[#E8FF00] uppercase tracking-wide font-medium">{t.modalExpense.whoseExpense}</p>
                  </div>
                  {allParticipants.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleSelectAllPeople}
                      data-testid="people-select-all"
                      className="text-[11px] px-2.5 py-1 rounded-full border border-[#E8FF00]/40 text-[#E8FF00]/90 hover:bg-[#E8FF00]/10 transition-colors"
                    >
                      {allPeopleSelected ? t.modalExpense.clearAll : t.modalExpense.selectAll}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setOccupantsOpen((o) => !o)}
                    data-testid="people-trigger"
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl border border-white/15 bg-white/5 text-sm text-left text-white/80 hover:border-white/25 transition-all"
                  >
                    <span className={roomOccupants.length === 0 ? "text-white/30" : ""}>
                      {roomOccupants.length === 0
                        ? t.modalExpense.selectPeople
                        : roomOccupants.map((o) => occupantLabel(o)).join(", ")}
                    </span>
                    <ChevronDown className={`w-4 h-4 text-white/40 transition-transform ${occupantsOpen ? "rotate-180" : ""}`} />
                  </button>
                  {occupantsOpen && allParticipants.length > 0 && (
                    <div className="absolute top-full mt-1 left-0 right-0 z-50 rounded-xl border border-white/10 bg-[#111] shadow-xl overflow-hidden max-h-56 overflow-y-auto">
                      {allParticipants.map((p) => {
                        const selected = roomOccupants.some(
                          (o) => (p.userId != null && o.userId === p.userId) || o.userName === p.userName,
                        );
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
                            <span className="flex-1 text-white/80">{formatParticipantName(p)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {occupantsOpen && allParticipants.length === 0 && (
                    <div className="absolute top-full mt-1 left-0 right-0 z-50 rounded-xl border border-white/10 bg-[#111] px-3 py-3 text-xs text-white/30">
                      {t.modalExpense.noTravelers}
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-white/40">{t.modalExpense.personPickHint}</p>
                {renderSplitSection()}
              </div>
            )}

            {/* Sub-item detail */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">{t.modalExpense.detailLabel} {(isAccommodationSelected || isPersonPickSelected) ? <span className="text-white/30 normal-case">({t.common.optional})</span> : <span className="text-red-400">*</span>}</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t.modalExpense.detailPlaceholder}
                rows={2}
                className="expense-modal-input resize-none"
                data-testid="input-description"
              />
            </div>

            {/* Currency + Budget + Actual — frosted inner panel */}
            <div className="rounded-xl border border-white/5 bg-black/20 p-4 space-y-3">
              <p className="text-xs text-white/40 uppercase tracking-wide font-medium">{t.modalExpense.currencyAndValue}</p>
              <div className="grid grid-cols-2 gap-3">
                {/* Currency */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalExpense.currencyLabel}</Label>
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
                {/* Actual paid */}
                <div className="space-y-1.5">
                  <Label className="text-xs text-white/50">{t.modalExpense.actualPaidLabel}</Label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] font-bold text-white/40 select-none leading-none">
                      {getCurrencySymbol(currency)}
                    </span>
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

              {/* Warning: no derivable exchange rate for the selected currency */}
              {noRateForCurrency && (
                <div
                  className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs"
                  data-testid="no-rate-warning"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{t.modalExpense.noRateDesc(currency)}</span>
                </div>
              )}

              {/* Advance Cash balance — only shown when the selected category is
                  the advance-cash reserve and the trip has reserve allocation. */}
              {isAdvanceCashSelected && advanceCash > 0 && (
                <div
                  className={`flex justify-between items-center px-3 py-2 rounded-lg border ${
                    exceedsAdvance
                      ? "bg-red-500/10 border-red-500/30"
                      : "bg-white/5 border-white/5"
                  }`}
                  data-testid="advance-balance-row"
                >
                  <span className="text-xs text-white/40">{t.modalExpense.advanceBalanceLabel}</span>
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
                  <span>{t.modalExpense.advanceExceeded}</span>
                </div>
              )}
            </div>

            {/* Date */}
            <div className="space-y-1.5">
              <Label className="text-white/70 text-xs font-medium uppercase tracking-wide">{t.modalExpense.dateLabel}</Label>
              <Input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="expense-modal-input"
                data-testid="input-date"
              />
            </div>

            {/* Remark — optional, and only for scanned (billed) expenses. For
                no-bill expenses the content/description field is the only note. */}
            {mode !== "nobill" && (
              <div className="space-y-1.5">
                <Label className="text-xs text-white/50">
                  {t.modalExpense.remarkLabel}
                </Label>
                <Textarea
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder={t.modalExpense.remarkPlaceholderOptional}
                  rows={2}
                  className="expense-modal-input resize-none"
                  data-testid="input-remark"
                />
              </div>
            )}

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
                      <Camera className="w-4 h-4" /> {t.modalExpense.scanReceipt}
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
                      <><Spinner className="w-4 h-4" /> {t.modalExpense.saving}</>
                    ) : (
                      <><Save className="w-4 h-4" /> {t.modalExpense.saveExpense}</>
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
                  {t.common.cancel}
                </button>
              </div>
            </DialogFooter>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
