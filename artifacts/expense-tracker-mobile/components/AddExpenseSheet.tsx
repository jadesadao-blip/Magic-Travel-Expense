import {
  useCreateExpense,
  useUpdateExpense,
  useScanReceipt,
  useRequestUploadUrl,
  useGetStorageObject,
  useDeleteExpenseAttachment,
  getGetStorageObjectQueryKey,
  getGetTripTimelineQueryKey,
  getGetTripQueryKey,
  getGetTripSummaryQueryKey,
  getInfiniteListTripsQueryKey,
  customFetch,
} from "@workspace/api-client-react";
import type { TripDetail, Expense } from "@workspace/api-client-react";
import { formatParticipantName } from "@/utils/participantName";
import { Feather } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { useQueryClient } from "@tanstack/react-query";
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { withInFlightGuard } from "@/utils/withInFlightGuard";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { showAlert, showConfirm } from "@/utils/alert";
import { todayString, formatDateInput } from "@/utils/date";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

type Mode = "SELECT" | "SCAN" | "MANUAL";

interface Props {
  visible: boolean;
  trip: TripDetail;
  onClose: () => void;
  expense?: Expense;
}

export const CURRENCIES = ["LAK", "USD", "THB", "EUR", "CNY", "KRW", "JPY", "VND", "SGD"];

/**
 * Returns true when the currency is safe to submit (its live rate is valid).
 *
 * The mobile app shows all CURRENCIES in the picker and enforces rate validity
 * at submit time rather than filtering the picker list (unlike the web app's
 * availableCurrencies() approach).  This function is the single source of
 * truth for that guard so tests can import and assert against it directly.
 *
 * Mirrors the condition in AddExpenseSheet's handleSubmit:
 *   if (currency !== baseCurrency && (liveRate === null || liveRate <= 0)) { block }
 */
export function isCurrencyAllowed(
  currency: string,
  baseCurrency: string,
  liveRate: number | null,
): boolean {
  if (currency !== baseCurrency && (liveRate === null || liveRate <= 0)) {
    return false;
  }
  return true;
}

type RoomOccupant = { userId: number | null; userName: string };

function isAccommodation(categoryName: string | null | undefined): boolean {
  return categoryName === "ຄ່າທີ່ພັກ";
}

function isAdvanceCash(categoryName: string | null | undefined): boolean {
  if (!categoryName) return false;
  return categoryName === "ເງິນແຮ" || categoryName.startsWith("V.");
}

/**
 * Default currency for a new expense — mirrors the web app's rule exactly:
 * 1. If the reserve (ເງິນແຮ / V.) categories were disbursed in exactly one
 *    distinct currency and it is a known picker currency, default to it.
 * 2. Otherwise fall back to the trip base currency (if it is a known picker
 *    currency).
 * 3. Otherwise LAK.
 */
export function computeDefaultCurrency(trip: {
  baseCurrency?: string | null;
  categories?: { categoryName: string; currency?: string | null }[] | null;
}): string {
  const reserveCurrencies = new Set(
    (trip.categories ?? [])
      .filter((c) => isAdvanceCash(c.categoryName))
      .map((c) => c.currency ?? "LAK"),
  );
  if (reserveCurrencies.size === 1) {
    const c = [...reserveCurrencies][0];
    if (c && CURRENCIES.includes(c)) return c;
  }
  if (trip.baseCurrency && CURRENCIES.includes(trip.baseCurrency)) {
    return trip.baseCurrency;
  }
  return "LAK";
}

// Per-person categories (flight / visa / transport) where an expense is recorded
// against one or more travellers and split equally, mirroring the web app so
// each traveller's actual is attributed to their own budget row.
const PERSON_PICK_KEYWORDS = [
  "ຄ່າປີ້ຍົນ", "ຄ່າປີ້", "flight", "ticket",
  "ຄ່າວີຊາ", "visa",
  "ຄ່າເດີນທາງ", "transport", "travel",
];

function isPersonPick(categoryName: string | null | undefined): boolean {
  if (!categoryName) return false;
  if (isAccommodation(categoryName) || isAdvanceCash(categoryName)) return false;
  const lower = categoryName.toLowerCase();
  return PERSON_PICK_KEYWORDS.some((k) => lower.includes(k.toLowerCase()));
}

export function AddExpenseSheet({ visible, trip, onClose, expense }: Props) {
  const colors = useColors();
  const addExpense = useI18n().t.addExpense;
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const isEditMode = expense != null;

  const defaultCategoryId = useMemo<number | null>(() => {
    const vCat = trip.categories?.find((c) => c.categoryName.startsWith("V."));
    if (vCat) return vCat.id;
    if (trip.categories?.length) return trip.categories[0].id;
    return null;
  }, [trip.categories]);

  // Default the currency picker to the currency the reserve (ເງິນແຮ) was
  // disbursed in when it is unambiguous, otherwise the trip base currency.
  const defaultCurrency = useMemo(
    () => computeDefaultCurrency(trip),
    [trip],
  );

  const { mutateAsync: requestUpload } = useRequestUploadUrl();
  const { mutateAsync: scanReceipt } = useScanReceipt();
  const { mutateAsync: createExpense, isPending: isCreating } = useCreateExpense();
  const { mutateAsync: updateExpense, isPending: isUpdating } = useUpdateExpense();
  const { mutateAsync: deleteAttachment } = useDeleteExpenseAttachment();
  const isSubmitting = isCreating || isUpdating;

  // submitBodyRef holds the latest render's submit logic so the guarded
  // handler (below) always sees fresh component state without needing to be
  // recreated on every render.
  const submitBodyRef = useRef<() => Promise<void>>(async () => {});
  const handleSubmit = useMemo(() => withInFlightGuard(() => submitBodyRef.current()), []);

  const MAX_ATTACHMENTS = 5;
  const existingAttachment = expense?.attachments?.[0] ?? null;

  const [mode, setMode] = useState<Mode>(isEditMode ? "MANUAL" : "SELECT");
  const [scanning, setScanning] = useState(false);
  const [uploadingExtra, setUploadingExtra] = useState(false);
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [objectPath, setObjectPath] = useState<string | null>(null);
  const [attachmentRemoved, setAttachmentRemoved] = useState(false);
  const [existingReceiptUri, setExistingReceiptUri] = useState<string | null>(null);
  // Attachments kept from the existing expense (edit mode) — removable one by one.
  const [keptAttachments, setKeptAttachments] = useState(
    () => expense?.attachments ?? []
  );
  // Newly uploaded attachments in this session (both scan-first image and extras).
  const [newAttachments, setNewAttachments] = useState<
    { fileUrl: string; fileType: string; localUri: string | null }[]
  >([]);
  const totalAttachments = keptAttachments.length + newAttachments.length;

  const existingObjectPath = existingAttachment?.fileUrl ?? "";
  const { data: attachmentBlob } = useGetStorageObject(existingObjectPath, {
    query: {
      queryKey: getGetStorageObjectQueryKey(existingObjectPath),
      enabled: !!existingAttachment && !attachmentRemoved && !objectPath,
    },
  });

  useEffect(() => {
    if (!attachmentBlob) {
      setExistingReceiptUri(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setExistingReceiptUri(reader.result as string);
    reader.readAsDataURL(attachmentBlob);
  }, [attachmentBlob]);

  const displayReceiptUri = receiptUri ?? existingReceiptUri;
  const hasReceipt = !!displayReceiptUri && !attachmentRemoved;

  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(expense ? String(expense.amountPaid) : "");
  const [currency, setCurrency] = useState(expense?.currency ?? defaultCurrency);
  const [expenseDate, setExpenseDate] = useState(
    expense?.expenseDate ?? todayString()
  );
  const [categoryId, setCategoryId] = useState<number | null>(
    isEditMode ? (expense?.categoryId ?? null) : defaultCategoryId
  );
  const [isNoBill, setIsNoBill] = useState(expense?.isNoBill ?? false);
  const [remark, setRemark] = useState(expense?.remark ?? "");
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [roomOccupants, setRoomOccupants] = useState<RoomOccupant[]>(
    expense?.roomOccupants?.map((o) => ({ userId: o.userId ?? null, userName: o.userName })) ?? []
  );
  // Manual amount split: when enabled the user types each person's share and
  // the expense is submitted with splitMethod "CUSTOM" + explicit splitDetails.
  const [customSplit, setCustomSplit] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Record<string, string>>({});

  const [receiptLightboxVisible, setReceiptLightboxVisible] = useState(false);

  const [liveRate, setLiveRate] = useState<number | null>(null);
  const [rateFetching, setRateFetching] = useState(false);
  const [rateLastUpdated, setRateLastUpdated] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState(0);
  const fetchSeqRef = useRef(0);

  const loadLiveRate = useCallback(async (from: string, to: string) => {
    if (from === to) return;
    const seq = ++fetchSeqRef.current;
    setRateFetching(true);
    try {
      const result = await customFetch<{ rate: number | null; fetchedAt: number | null }>(
        `/api/live-rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      if (seq !== fetchSeqRef.current) return;
      setLiveRate(result.rate);
      if (result.rate !== null) {
        setRateLastUpdated(new Date());
        setSecondsAgo(0);
      }
    } catch {
      if (seq !== fetchSeqRef.current) return;
      setLiveRate(null);
    } finally {
      if (seq === fetchSeqRef.current) setRateFetching(false);
    }
  }, []);

  useEffect(() => {
    if (isEditMode || currency === trip.baseCurrency) {
      setLiveRate(null);
      setRateLastUpdated(null);
      setSecondsAgo(0);
      return;
    }
    setLiveRate(null);
    setRateLastUpdated(null);
    setSecondsAgo(0);
    loadLiveRate(currency, trip.baseCurrency);
    const intervalId = setInterval(() => {
      loadLiveRate(currency, trip.baseCurrency);
    }, 60_000);
    return () => clearInterval(intervalId);
  }, [currency, trip.baseCurrency, loadLiveRate, isEditMode]);

  useEffect(() => {
    if (rateLastUpdated === null) return;
    const id = setInterval(() => {
      setSecondsAgo(Math.round((Date.now() - rateLastUpdated.getTime()) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [rateLastUpdated]);

  const s = makeStyles(colors);
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const selectedCatName = useMemo(
    () => trip.categories?.find((c) => c.id === categoryId)?.categoryName ?? null,
    [categoryId, trip.categories]
  );
  const isAccommodationSelected = isAccommodation(selectedCatName);
  const isPersonPickSelected = isPersonPick(selectedCatName);
  const showOccupantPicker = isAccommodationSelected || isPersonPickSelected;
  const allParticipants = trip.participants ?? [];
  const allOccupantsSelected =
    allParticipants.length > 0 && roomOccupants.length === allParticipants.length;

  function toggleOccupant(p: RoomOccupant) {
    setRoomOccupants((prev) => {
      const exists = prev.some(
        (o) => (p.userId != null && o.userId === p.userId) || o.userName === p.userName
      );
      if (exists)
        return prev.filter(
          (o) => !((p.userId != null && o.userId === p.userId) || o.userName === p.userName)
        );
      return [...prev, p];
    });
  }

  function occupantKey(o: RoomOccupant): string {
    return o.userId != null ? `u${o.userId}` : o.userName;
  }

  function setSplitAmount(o: RoomOccupant, value: string) {
    setSplitAmounts((prev) => ({ ...prev, [occupantKey(o)]: value }));
  }

  function toggleSelectAllOccupants() {
    setRoomOccupants((prev) =>
      prev.length === allParticipants.length
        ? []
        : allParticipants.map((p) => ({ userId: p.userId ?? null, userName: p.userName }))
    );
  }

  const reset = () => {
    setMode("SELECT");
    setScanning(false);
    setReceiptUri(null);
    setObjectPath(null);
    setAttachmentRemoved(false);
    setExistingReceiptUri(null);
    setKeptAttachments(expense?.attachments ?? []);
    setNewAttachments([]);
    setUploadingExtra(false);
    setDescription("");
    setAmount("");
    setCurrency(defaultCurrency);
    setExpenseDate(todayString());
    setCategoryId(defaultCategoryId);
    setIsNoBill(false);
    setRemark("");
    setFocusedField(null);
    setRoomOccupants([]);
    setCustomSplit(false);
    setSplitAmounts({});
    setLiveRate(null);
    setRateLastUpdated(null);
    setSecondsAgo(0);
    setReceiptLightboxVisible(false);
  };

  const replaceFromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showAlert(addExpense.permissionDeniedTitle, addExpense.permissionDeniedMessage);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setReceiptUri(asset.uri);
      setAttachmentRemoved(false);
      setNewAttachments((prev) => prev.filter((a) => a.fileUrl !== objectPath));
      await uploadAndScan(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  const replaceFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setReceiptUri(asset.uri);
      setAttachmentRemoved(false);
      setNewAttachments((prev) => prev.filter((a) => a.fileUrl !== objectPath));
      await uploadAndScan(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  const handleClose = () => {
    setReceiptLightboxVisible(false);
    if (!isEditMode) reset();
    onClose();
  };

  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const uploadAndScan = async (uri: string, mimeType: string) => {
    setScanning(true);
    try {
      const fileName = uri.split("/").pop() ?? "receipt.jpg";
      const fileResp = await fetch(uri);
      const blob = await fileResp.blob();

      const { uploadURL, objectPath: path } = await requestUpload({
        data: {
          name: fileName,
          size: blob.size,
          contentType: mimeType,
        },
      });

      await fetch(uploadURL, {
        method: "PUT",
        body: blob,
        headers: { "Content-Type": mimeType },
      });

      setObjectPath(path);
      setNewAttachments((prev) => [
        ...prev,
        { fileUrl: path, fileType: mimeType, localUri: uri },
      ]);

      const scan = await scanReceipt({ data: { objectPath: path } });
      if (scan.amount != null) setAmount(String(scan.amount));
      if (scan.currency) setCurrency(scan.currency);
      if (scan.date) setExpenseDate(scan.date);
      if (scan.merchant) setDescription(scan.merchant);
    } catch {
      showAlert(addExpense.scanFailTitle, addExpense.scanFailMessage);
    } finally {
      setScanning(false);
    }
  };

  // Upload-only (no OCR scan) — used for extra attachments beyond the first.
  const uploadExtraAttachment = async (uri: string, mimeType: string, name?: string) => {
    setUploadingExtra(true);
    try {
      const fileName = name ?? uri.split("/").pop() ?? "receipt.jpg";
      const fileResp = await fetch(uri);
      const blob = await fileResp.blob();
      const { uploadURL, objectPath: path } = await requestUpload({
        data: { name: fileName, size: blob.size, contentType: mimeType },
      });
      await fetch(uploadURL, {
        method: "PUT",
        body: blob,
        headers: { "Content-Type": mimeType },
      });
      setNewAttachments((prev) => [
        ...prev,
        { fileUrl: path, fileType: mimeType, localUri: mimeType.startsWith("image/") ? uri : null },
      ]);
    } catch {
      showAlert(addExpense.errorTitle, addExpense.attachUploadFailMessage);
    } finally {
      setUploadingExtra(false);
    }
  };

  const guardAttachmentLimit = (): boolean => {
    if (totalAttachments >= MAX_ATTACHMENTS) {
      showAlert(addExpense.errorTitle, addExpense.attachLimitMessage(MAX_ATTACHMENTS));
      return false;
    }
    return true;
  };

  const addFromCamera = async () => {
    if (!guardAttachmentLimit()) return;
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showAlert(addExpense.permissionDeniedTitle, addExpense.permissionDeniedMessage);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      await uploadExtraAttachment(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  const addFromGallery = async () => {
    if (!guardAttachmentLimit()) return;
    const remaining = MAX_ATTACHMENTS - totalAttachments;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
      allowsMultipleSelection: true,
      selectionLimit: remaining,
    });
    if (!result.canceled && result.assets.length > 0) {
      for (const asset of result.assets.slice(0, remaining)) {
        await uploadExtraAttachment(asset.uri, asset.mimeType ?? "image/jpeg");
      }
    }
  };

  const addPdf = async () => {
    if (!guardAttachmentLimit()) return;
    const result = await DocumentPicker.getDocumentAsync({
      type: "application/pdf",
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      await uploadExtraAttachment(asset.uri, asset.mimeType ?? "application/pdf", asset.name);
    }
  };

  const removeNewAttachment = (index: number) => {
    setNewAttachments((prev) => {
      const removed = prev[index];
      const next = prev.filter((_, i) => i !== index);
      if (removed && removed.fileUrl === objectPath) {
        setObjectPath(next.find((a) => a.fileType.startsWith("image/"))?.fileUrl ?? null);
        setReceiptUri(next.find((a) => a.localUri)?.localUri ?? null);
      }
      return next;
    });
  };

  const openCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      showAlert(addExpense.permissionDeniedTitle, addExpense.permissionDeniedMessage);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setReceiptUri(asset.uri);
      setMode("SCAN");
      await uploadAndScan(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  const openGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setReceiptUri(asset.uri);
      setMode("SCAN");
      await uploadAndScan(asset.uri, asset.mimeType ?? "image/jpeg");
    }
  };

  // Update the ref every render so handleSubmit always sees fresh state.
  submitBodyRef.current = async () => {
    if (!description.trim()) {
      showAlert(addExpense.errorTitle, addExpense.descriptionRequired);
      return;
    }
    if (!amount || isNaN(Number(amount))) {
      showAlert(addExpense.errorTitle, addExpense.amountInvalid);
      return;
    }
    if (isAccommodationSelected && roomOccupants.length === 0) {
      showAlert(addExpense.errorTitle, addExpense.occupantsRequired);
      return;
    }
    if (!isCurrencyAllowed(currency, trip.baseCurrency, liveRate)) {
      showAlert(addExpense.noRateTitle, addExpense.noRateDesc(currency));
      return;
    }

    // Build CUSTOM split details when the user typed manual per-person amounts.
    const useCustomSplit =
      customSplit && showOccupantPicker && roomOccupants.length > 0;
    let splitDetails:
      | { userId: number | null; userName: string; allocatedRate: number; allocatedAmountLak: number }[]
      | undefined;
    if (useCustomSplit) {
      const total = Number(amount);
      const shares = roomOccupants.map((o) => ({
        occupant: o,
        share: Number(splitAmounts[occupantKey(o)] ?? ""),
      }));
      if (shares.some(({ share }) => isNaN(share) || share < 0)) {
        showAlert(addExpense.errorTitle, addExpense.amountInvalid);
        return;
      }
      const sum = shares.reduce((acc, { share }) => acc + share, 0);
      if (Math.abs(sum - total) > 0.01) {
        showAlert(
          addExpense.errorTitle,
          addExpense.splitSumMismatch(
            sum.toLocaleString("en-US"),
            total.toLocaleString("en-US")
          )
        );
        return;
      }
      const rate =
        isEditMode && expense
          ? expense.exchangeRate
          : currency === trip.baseCurrency
            ? 1
            : (liveRate ?? 1);
      splitDetails = shares.map(({ occupant, share }) => ({
        userId: occupant.userId,
        userName: occupant.userName,
        allocatedRate: total > 0 ? share / total : 0,
        allocatedAmountLak: Math.round(share * rate * 100) / 100,
      }));
    }

    try {
      let budgetWarning: { categoryName: string; allocatedLak: number; actualLak: number; overagePercent: number } | undefined;

      if (isEditMode && expense) {
        const hadAttachments = (expense.attachments?.length ?? 0) > 0;
        const changed =
          newAttachments.length > 0 ||
          keptAttachments.length !== (expense.attachments?.length ?? 0) ||
          attachmentRemoved;
        const updatedAttachments = changed
          ? [
              ...keptAttachments
                .filter((a) => !attachmentRemoved || a.id !== existingAttachment?.id)
                .map((a) => ({ fileType: a.fileType ?? "image/jpeg", fileUrl: a.fileUrl })),
              ...newAttachments.map((a) => ({ fileType: a.fileType, fileUrl: a.fileUrl })),
            ]
          : hadAttachments
            ? keptAttachments.map((a) => ({ fileType: a.fileType, fileUrl: a.fileUrl }))
            : undefined;

        const updateResult = await updateExpense({
          expenseId: expense.id,
          data: {
            description: description.trim(),
            amountPaid: Number(amount),
            currency,
            exchangeRate: expense.exchangeRate,
            expenseDate,
            categoryId: categoryId ?? null,
            isNoBill,
            remark: remark.trim() || undefined,
            roomOccupants: showOccupantPicker && roomOccupants.length > 0 ? roomOccupants : null,
            splitMethod: useCustomSplit
              ? "CUSTOM"
              : isPersonPickSelected && roomOccupants.length > 0
                ? "EQUAL"
                : undefined,
            splitDetails,
            attachments: updatedAttachments,
          },
        });
        if (updateResult?.budgetWarning) {
          budgetWarning = updateResult.budgetWarning;
        }
      } else {
        const result = await createExpense({
          tripId: trip.id,
          data: {
            description: description.trim(),
            amountPaid: Number(amount),
            currency,
            exchangeRate: currency === trip.baseCurrency ? 1 : (liveRate ?? 1),
            expenseDate,
            categoryId: categoryId ?? null,
            isNoBill,
            remark: remark.trim() || undefined,
            roomOccupants: showOccupantPicker && roomOccupants.length > 0 ? roomOccupants : null,
            splitMethod: useCustomSplit
              ? "CUSTOM"
              : isPersonPickSelected && roomOccupants.length > 0
                ? "EQUAL"
                : undefined,
            splitDetails,
            attachments: newAttachments.map((a) => ({
              fileType: a.fileType,
              fileUrl: a.fileUrl,
            })),
          },
        });
        if (result?.budgetWarning) {
          budgetWarning = result.budgetWarning;
        }
      }

      queryClient.invalidateQueries({
        queryKey: getGetTripTimelineQueryKey(trip.id),
      });
      queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(trip.id) });
      queryClient.invalidateQueries({
        queryKey: getGetTripSummaryQueryKey(trip.id),
      });
      queryClient.invalidateQueries({
        queryKey: getInfiniteListTripsQueryKey(),
      });

      if (!isEditMode) reset();
      onClose();

      if (budgetWarning) {
        const w = budgetWarning;
        const fmt = (v: number) => new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(v) + " ₭";
        showAlert(
          addExpense.overBudgetTitle(w.categoryName ?? addExpense.overBudgetCategoryFallback),
          addExpense.overBudgetMessage(fmt(w.actualLak), fmt(w.allocatedLak), w.overagePercent)
        );
      }
    } catch (err) {
      const status = (err as { status?: number }).status;
      const code = (err as { data?: { code?: string } })?.data?.code;
      if (status === 409) {
        if (code === "CONCURRENT_LOCK") {
          showAlert(
            addExpense.concurrentLockTitle,
            addExpense.concurrentLockMessage
          );
        } else {
          showAlert(
            addExpense.duplicateTitle,
            addExpense.duplicateMessage
          );
        }
      } else if (status === 422) {
        showAlert(addExpense.noRateTitle, addExpense.noRateDesc(currency));
      } else if (err instanceof TypeError || status == null) {
        showAlert(
          addExpense.offlineTitle,
          addExpense.offlineMessage
        );
      } else {
        showAlert(
          addExpense.errorTitle,
          isEditMode
            ? addExpense.updateFailMessage
            : addExpense.createFailMessage
        );
      }
    }
  };

  return (
    <>
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <Pressable style={s.overlay} onPress={handleClose}>
        <Pressable
          style={[s.sheet, { paddingBottom: bottomPad + 16 }]}
          testID="add-expense-sheet"
        >
          <View style={s.handle} />

          <View style={s.sheetHeader}>
            <Text style={s.sheetTitle}>
              {isEditMode ? addExpense.editTitle : addExpense.addTitle}
            </Text>
            <Pressable testID="close-expense-sheet" onPress={handleClose} style={s.closeBtn}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>

          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1, minWidth: 0 }}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
            >
              {mode === "SELECT" && (
                <View style={s.modeSelect}>
                  <Pressable
                    style={({ pressed }) => [
                      s.modeBtn,
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={openCamera}
                  >
                    <Feather
                      name="camera"
                      size={28}
                      color={colors.primaryForeground}
                    />
                    <Text style={s.modeBtnTitle}>{addExpense.scanReceiptTitle}</Text>
                    {/* This button alone is filled with `primary`, so its
                        subtitle needs the on-yellow ink rather than the shared
                        grey the other two use. Dimmed for hierarchy under the
                        title, matching how modeBtnTitle is overridden below. */}
                    <Text style={[s.modeBtnSub, { color: colors.primaryForeground, opacity: 0.7 }]}>
                      {addExpense.scanReceiptSub}
                    </Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      s.modeBtn,
                      s.modeBtnSecondary,
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={openGallery}
                  >
                    <Feather name="image" size={28} color={colors.foreground} />
                    <Text style={[s.modeBtnTitle, { color: colors.foreground }]}>
                      {addExpense.uploadImageTitle}
                    </Text>
                    <Text style={s.modeBtnSub}>{addExpense.uploadImageSub}</Text>
                  </Pressable>

                  <Pressable
                    testID="mode-no-bill"
                    style={({ pressed }) => [
                      s.modeBtn,
                      s.modeNoBill,
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={() => {
                      setIsNoBill(true);
                      setMode("MANUAL");
                      setRemark("");
                    }}
                  >
                    <Feather
                      name="file-text"
                      size={28}
                      color={colors.foreground}
                    />
                    <Text style={[s.modeBtnTitle, { color: colors.foreground }]}>
                      {addExpense.noBillTitle}
                    </Text>
                    <Text style={s.modeBtnSub}>{addExpense.noBillSub}</Text>
                  </Pressable>
                </View>
              )}

              {mode === "SCAN" && (
                <>
                  {receiptUri && (
                    <Pressable
                      onPress={() => setReceiptLightboxVisible(true)}
                      style={s.receiptPreview}
                    >
                      <Image
                        source={{ uri: receiptUri }}
                        style={s.receiptImage}
                        resizeMode="contain"
                      />
                      {scanning && (
                        <View style={s.scanOverlay}>
                          <ActivityIndicator
                            color={colors.primary}
                            size="large"
                          />
                          <Text style={s.scanText}>{addExpense.scanning}</Text>
                        </View>
                      )}
                      {!scanning && (
                        <View style={s.zoomHint}>
                          <Feather name="zoom-in" size={16} color="#fff" />
                        </View>
                      )}
                    </Pressable>
                  )}
                  {!scanning && AttachmentsStrip()}
                  {!scanning && FormFields()}
                </>
              )}

              {mode === "MANUAL" && (
                <>
                  {isEditMode && ReceiptSection()}
                  {isEditMode && AttachmentsStrip()}
                  {FormFields()}
                </>
              )}
            </ScrollView>
          </KeyboardAvoidingView>

          {mode !== "SELECT" && !scanning && (
            <Pressable
              testID="add-expense-submit"
              style={({ pressed }) => [
                s.submitBtn,
                isSubmitting && s.disabled,
                pressed && { opacity: 0.85 },
              ]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text style={s.submitText}>{addExpense.submit}</Text>
              )}
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>

    {/* Full-screen receipt lightbox */}
    {receiptLightboxVisible && (
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={() => setReceiptLightboxVisible(false)}
        statusBarTranslucent
      >
        <Pressable
          style={s.lightboxBackdrop}
          onPress={() => setReceiptLightboxVisible(false)}
        >
          <Pressable
            style={s.lightboxContent}
            onPress={(e) => e.stopPropagation()}
          >
            <Image
              source={{ uri: (receiptUri ?? existingReceiptUri)! }}
              style={s.lightboxImage}
              resizeMode="contain"
            />
          </Pressable>
          <Pressable
            style={s.lightboxClose}
            onPress={() => setReceiptLightboxVisible(false)}
            hitSlop={12}
          >
            <Feather name="x" size={22} color="#fff" />
          </Pressable>
        </Pressable>
      </Modal>
    )}
    </>
  );

  // Extra attachments beyond the primary receipt: remaining kept attachments
  // (edit mode) and newly uploaded extras, plus add buttons (max 5, PDF ok).
  function AttachmentsStrip() {
    const keptExtras = keptAttachments.filter(
      (a) => a.id !== existingAttachment?.id || attachmentRemoved
    );
    const newExtras = newAttachments
      .map((a, i) => ({ ...a, index: i }))
      .filter((a) => a.fileUrl !== objectPath);
    const canAdd = totalAttachments < MAX_ATTACHMENTS;
    if (keptExtras.length === 0 && newExtras.length === 0 && !canAdd && !uploadingExtra) {
      return null;
    }
    return (
      <View style={s.receiptSection} testID="attachments-strip">
        <Text style={s.label}>
          {addExpense.attachmentsLabel(totalAttachments, MAX_ATTACHMENTS)}
        </Text>
        <View style={s.attachRow}>
          {keptExtras.map((a) => (
            <View key={`kept-${a.id}`} style={s.attachThumb} testID={`kept-attachment-${a.id}`}>
              <KeptAttachmentThumb fileUrl={a.fileUrl} fileType={a.fileType} />
              <Pressable
                testID={`remove-kept-attachment-${a.id}`}
                style={s.attachRemove}
                hitSlop={8}
                onPress={() =>
                  setKeptAttachments((prev) => prev.filter((k) => k.id !== a.id))
                }
              >
                <Feather name="x" size={12} color="#fff" />
              </Pressable>
            </View>
          ))}
          {newExtras.map((a) => (
            <View key={`new-${a.fileUrl}`} style={s.attachThumb} testID={`new-attachment-${a.index}`}>
              {a.localUri && a.fileType.startsWith("image/") ? (
                <Image source={{ uri: a.localUri }} style={s.attachImage} resizeMode="cover" />
              ) : (
                <View style={s.attachPdf}>
                  <Feather name="file-text" size={20} color={colors.mutedForeground} />
                  <Text style={s.attachPdfText}>PDF</Text>
                </View>
              )}
              <Pressable
                testID={`remove-new-attachment-${a.index}`}
                style={s.attachRemove}
                hitSlop={8}
                onPress={() => removeNewAttachment(a.index)}
              >
                <Feather name="x" size={12} color="#fff" />
              </Pressable>
            </View>
          ))}
          {uploadingExtra && (
            <View style={[s.attachThumb, s.attachPdf]}>
              <ActivityIndicator size="small" color={colors.primaryText} />
            </View>
          )}
        </View>
        {canAdd && !uploadingExtra && (
          <View style={s.receiptActions}>
            <Pressable
              testID="attach-camera-btn"
              style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
              onPress={addFromCamera}
            >
              <Feather name="camera" size={14} color={colors.foreground} />
              <Text style={s.receiptActionText}>{addExpense.takeButton}</Text>
            </Pressable>
            <Pressable
              testID="attach-gallery-btn"
              style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
              onPress={addFromGallery}
            >
              <Feather name="image" size={14} color={colors.foreground} />
              <Text style={s.receiptActionText}>{addExpense.uploadButton}</Text>
            </Pressable>
            <Pressable
              testID="attach-pdf-btn"
              style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
              onPress={addPdf}
            >
              <Feather name="file-text" size={14} color={colors.foreground} />
              <Text style={s.receiptActionText}>{addExpense.attachPdfButton}</Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  }

  function ReceiptSection() {
    if (hasReceipt) {
      return (
        <View style={s.receiptSection}>
          <Text style={s.label}>{addExpense.receiptLabel}</Text>
          <Pressable
            onPress={() => setReceiptLightboxVisible(true)}
            style={s.receiptPreview}
          >
            <Image
              source={{ uri: displayReceiptUri! }}
              style={s.receiptImage}
              resizeMode="contain"
            />
            {scanning && (
              <View style={s.scanOverlay}>
                <ActivityIndicator color={colors.primary} size="large" />
                <Text style={s.scanText}>{addExpense.scanning}</Text>
              </View>
            )}
            {!scanning && (
              <View style={s.zoomHint}>
                <Feather name="zoom-in" size={16} color="#fff" />
              </View>
            )}
          </Pressable>
          {!scanning && (
            <View style={s.receiptActions}>
              <Pressable
                style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
                onPress={replaceFromCamera}
              >
                <Feather name="camera" size={14} color={colors.foreground} />
                <Text style={s.receiptActionText}>{addExpense.retakeButton}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [s.receiptActionBtn, pressed && { opacity: 0.7 }]}
                onPress={replaceFromGallery}
              >
                <Feather name="image" size={14} color={colors.foreground} />
                <Text style={s.receiptActionText}>{addExpense.uploadButton}</Text>
              </Pressable>
              <Pressable
                testID="receipt-delete-btn"
                style={({ pressed }) => [
                  s.receiptActionBtn,
                  s.receiptRemoveBtn,
                  pressed && { opacity: 0.7 },
                ]}
                onPress={() => {
                  showConfirm(
                    addExpense.deleteReceiptConfirmTitle,
                    undefined,
                    async () => {
                      if (existingAttachment) {
                        try {
                          await deleteAttachment({
                            expenseId: existingAttachment.expenseId,
                            attachmentId: existingAttachment.id,
                          });
                          queryClient.invalidateQueries({
                            queryKey: getGetTripQueryKey(trip.id),
                          });
                          queryClient.invalidateQueries({
                            queryKey: getGetTripTimelineQueryKey(trip.id),
                          });
                          queryClient.invalidateQueries({
                            queryKey: getGetTripSummaryQueryKey(trip.id),
                          });
                          queryClient.invalidateQueries({
                            queryKey: getInfiniteListTripsQueryKey(),
                          });
                        } catch {
                          showAlert(addExpense.deleteReceiptErrorTitle, addExpense.deleteReceiptErrorMessage);
                          return;
                        }
                      }
                      setAttachmentRemoved(true);
                      setReceiptUri(null);
                      setObjectPath(null);
                    },
                    { destructive: true }
                  );
                }}
              >
                <Feather name="trash-2" size={14} color={colors.destructive} />
                <Text style={[s.receiptActionText, { color: colors.destructive }]}>
                  {addExpense.deleteReceiptButton}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      );
    }

    return (
      <View style={s.receiptSection}>
        <Text style={s.label}>{addExpense.receiptLabel}</Text>
        <View style={s.receiptActions}>
          <Pressable
            style={({ pressed }) => [s.receiptActionBtn, s.receiptAddBtn, pressed && { opacity: 0.7 }]}
            onPress={replaceFromCamera}
          >
            <Feather name="camera" size={14} color={colors.foreground} />
            <Text style={s.receiptActionText}>{addExpense.takeButton}</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [s.receiptActionBtn, s.receiptAddBtn, pressed && { opacity: 0.7 }]}
            onPress={replaceFromGallery}
          >
            <Feather name="image" size={14} color={colors.foreground} />
            <Text style={s.receiptActionText}>{addExpense.uploadButton}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  function FormFields() {
    return (
      <View style={{ gap: 12 }}>
        <View>
          <Text style={s.label}>{addExpense.descriptionLabel}</Text>
          <TextInput
            style={[s.input, focusedField === "description" && s.inputFocused]}
            value={description}
            onChangeText={setDescription}
            placeholder={addExpense.descriptionPlaceholder}
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primaryText}
            onFocus={() => setFocusedField("description")}
            onBlur={() => setFocusedField(null)}
            testID="expense-description-input"
          />
        </View>

        <View style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 2 }}>
            <Text style={s.label}>{addExpense.amountLabel}</Text>
            <TextInput
              testID="expense-amount-input"
              style={[s.input, focusedField === "amount" && s.inputFocused]}
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              placeholderTextColor={colors.mutedForeground}
              selectionColor={colors.primaryText}
              onFocus={() => setFocusedField("amount")}
              onBlur={() => setFocusedField(null)}
              keyboardType="decimal-pad"
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.label}>{addExpense.currencyLabel}</Text>
            <View style={s.currencyPicker}>
              <Text style={s.currencyPickerText}>{currency}</Text>
              <Feather
                name="chevron-down"
                size={14}
                color={colors.mutedForeground}
              />
            </View>
          </View>
        </View>

        <View style={s.currencyRow}>
          {CURRENCIES.map((c) => (
            <Pressable
              key={c}
              testID={`currency-chip-${c}`}
              accessibilityState={{ selected: currency === c }}
              aria-selected={currency === c}
              style={[s.currencyChip, currency === c && s.currencyChipActive]}
              onPress={() => setCurrency(c)}
            >
              <Text
                style={[
                  s.currencyChipText,
                  currency === c && s.currencyChipTextActive,
                ]}
              >
                {c}
              </Text>
            </Pressable>
          ))}
        </View>

        {currency !== trip.baseCurrency && (
          <View style={s.liveRateRow} testID="expense-live-rate-row">
            {rateFetching ? (
              <ActivityIndicator size="small" color={colors.mutedForeground} />
            ) : liveRate !== null ? (
              <>
                <Feather name="refresh-cw" size={12} color={colors.mutedForeground} />
                <Text style={s.liveRateText}>
                  1 {currency} ≈{" "}
                  {liveRate.toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                  {trip.baseCurrency}
                </Text>
                <Text style={s.liveRateFreshness} testID="expense-rate-freshness">
                  · {secondsAgo < 5 ? addExpense.justNow : addExpense.secondsAgo(secondsAgo)}
                </Text>
              </>
            ) : (
              <View style={s.noRateWarning} testID="no-rate-warning">
                <Feather name="alert-triangle" size={12} color={colors.destructive} />
                <Text style={s.noRateWarningText}>{addExpense.noRateDesc(currency)}</Text>
              </View>
            )}
          </View>
        )}

        <View>
          <Text style={s.label}>{addExpense.dateLabel}</Text>
          <TextInput
            style={[s.input, focusedField === "date" && s.inputFocused]}
            value={expenseDate}
            onChangeText={(t) => setExpenseDate(formatDateInput(t))}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primaryText}
            onFocus={() => setFocusedField("date")}
            onBlur={() => setFocusedField(null)}
            keyboardType="numeric"
            maxLength={10}
          />
        </View>

        {trip.categories && trip.categories.length > 0 && (
          <View>
            <Text style={s.label}>{addExpense.categoryLabel}</Text>
            <View style={{ gap: 6 }}>
              <Pressable
                testID="category-chip-null"
                accessibilityState={{ selected: categoryId === null }}
                style={[s.catChip, categoryId === null && s.catChipActive]}
                onPress={() => setCategoryId(null)}
              >
                <Text
                  style={[
                    s.catChipText,
                    categoryId === null && s.catChipTextActive,
                  ]}
                >
                  {addExpense.generalCategory}
                </Text>
              </Pressable>
              {trip.categories.map((cat) => (
                <Pressable
                  key={cat.id}
                  testID={`category-chip-${cat.id}`}
                  accessibilityState={{ selected: categoryId === cat.id }}
                  style={[
                    s.catChip,
                    categoryId === cat.id && s.catChipActive,
                  ]}
                  onPress={() => setCategoryId(cat.id)}
                >
                  <Text
                    style={[
                      s.catChipText,
                      categoryId === cat.id && s.catChipTextActive,
                    ]}
                  >
                    {cat.categoryName}
                  </Text>
                  <Text style={s.catBudget}>
                    {Math.round(cat.allocatedAmount).toLocaleString("en-US")}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {showOccupantPicker && (
          <View>
            <View style={s.occupantHeader}>
              <Text style={s.label}>
                {isPersonPickSelected ? addExpense.travellersLabel : addExpense.occupantsLabel}
              </Text>
              {allParticipants.length > 0 && (
                <Pressable
                  testID="occupants-select-all"
                  onPress={toggleSelectAllOccupants}
                  style={({ pressed }) => [s.selectAllBtn, pressed && { opacity: 0.7 }]}
                >
                  <Text style={s.selectAllText}>
                    {allOccupantsSelected ? addExpense.clearAll : addExpense.selectAll}
                  </Text>
                </Pressable>
              )}
            </View>
            {allParticipants.length === 0 ? (
              <Text style={s.occupantEmpty}>{addExpense.noParticipants}</Text>
            ) : (
              <View style={s.occupantList}>
                {allParticipants.map((p) => {
                  const isSelected = roomOccupants.some(
                    (o) =>
                      (p.userId != null && o.userId === p.userId) ||
                      o.userName === p.userName
                  );
                  return (
                    <Pressable
                      key={p.userId ?? p.userName}
                      testID={`occupant-chip-${p.userName}`}
                      onPress={() =>
                        toggleOccupant({ userId: p.userId ?? null, userName: p.userName })
                      }
                      style={({ pressed }) => [
                        s.occupantChip,
                        isSelected && s.occupantChipActive,
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Text
                        style={[s.occupantChipText, isSelected && s.occupantChipTextActive]}
                      >
                        {formatParticipantName({
                          userName: p.userName,
                          gender: p.gender,
                          nickName: p.nickName,
                        })}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {roomOccupants.length > 0 && (
              <View style={s.splitSection}>
                <Text style={s.label}>{addExpense.splitMethodLabel}</Text>
                <View style={s.splitToggleRow}>
                  <Pressable
                    testID="split-method-equal"
                    accessibilityState={{ selected: !customSplit }}
                    style={[s.splitToggleBtn, !customSplit && s.splitToggleBtnActive]}
                    onPress={() => setCustomSplit(false)}
                  >
                    <Text
                      style={[s.splitToggleText, !customSplit && s.splitToggleTextActive]}
                    >
                      {addExpense.splitEqual}
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="split-method-custom"
                    accessibilityState={{ selected: customSplit }}
                    style={[s.splitToggleBtn, customSplit && s.splitToggleBtnActive]}
                    onPress={() => setCustomSplit(true)}
                  >
                    <Text
                      style={[s.splitToggleText, customSplit && s.splitToggleTextActive]}
                    >
                      {addExpense.splitCustom}
                    </Text>
                  </Pressable>
                </View>
                {customSplit && (
                  <View style={s.splitRows}>
                    {roomOccupants.map((o) => (
                      <View key={occupantKey(o)} style={s.splitRow}>
                        <Text style={s.splitName} numberOfLines={1}>
                          {formatParticipantName({
                            userName: o.userName,
                            gender: allParticipants.find(
                              (p) =>
                                (o.userId != null && p.userId === o.userId) ||
                                p.userName === o.userName
                            )?.gender,
                            nickName: allParticipants.find(
                              (p) =>
                                (o.userId != null && p.userId === o.userId) ||
                                p.userName === o.userName
                            )?.nickName,
                          })}
                        </Text>
                        <TextInput
                          testID={`split-amount-${o.userName}`}
                          style={[
                            s.input,
                            s.splitInput,
                            focusedField === `split-${occupantKey(o)}` && s.inputFocused,
                          ]}
                          value={splitAmounts[occupantKey(o)] ?? ""}
                          onChangeText={(v) => setSplitAmount(o, v)}
                          placeholder={addExpense.splitAmountPlaceholder}
                          placeholderTextColor={colors.mutedForeground}
                          selectionColor={colors.primaryText}
                          keyboardType="numeric"
                          onFocus={() => setFocusedField(`split-${occupantKey(o)}`)}
                          onBlur={() => setFocusedField(null)}
                        />
                      </View>
                    ))}
                    <Text style={s.splitRemaining} testID="split-remaining">
                      {addExpense.splitRemaining(
                        (
                          (Number(amount) || 0) -
                          roomOccupants.reduce(
                            (acc, o) => acc + (Number(splitAmounts[occupantKey(o)]) || 0),
                            0
                          )
                        ).toLocaleString("en-US")
                      )}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {!isNoBill && (
          <View>
            <Text style={s.label}>{addExpense.remarkLabel}</Text>
            <TextInput
              style={[s.input, s.textArea, focusedField === "remark" && s.inputFocused]}
              value={remark}
              onChangeText={setRemark}
              placeholder={addExpense.remarkPlaceholder}
              placeholderTextColor={colors.mutedForeground}
              selectionColor={colors.primaryText}
              onFocus={() => setFocusedField("remark")}
              onBlur={() => setFocusedField(null)}
              multiline
              numberOfLines={3}
            />
          </View>
        )}
      </View>
    );
  }
}

// Thumbnail for an attachment that already exists on the server: fetches the
// object blob (images only) and renders it, or a file icon for PDFs.
function KeptAttachmentThumb({ fileUrl, fileType }: { fileUrl: string; fileType?: string | null }) {
  const colors = useColors();
  // Older attachments may lack fileType — treat them as images (legacy uploads).
  const isImage = !fileType || fileType.startsWith("image/");
  const [uri, setUri] = useState<string | null>(null);
  const { data: blob } = useGetStorageObject(fileUrl, {
    query: {
      queryKey: getGetStorageObjectQueryKey(fileUrl),
      enabled: isImage && !!fileUrl,
    },
  });
  useEffect(() => {
    if (!blob) {
      setUri(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setUri(reader.result as string);
    reader.readAsDataURL(blob);
  }, [blob]);

  if (isImage && uri) {
    return <Image source={{ uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />;
  }
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 2 }}>
      <Feather name="file-text" size={20} color={colors.mutedForeground} />
      <Text style={{ fontFamily: "NotoSansLao_500Medium", fontSize: 10, color: colors.mutedForeground }}>
        {isImage ? "" : "PDF"}
      </Text>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: "flex-end",
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 20,
      paddingTop: 12,
      maxHeight: "90%",
    },
    handle: {
      alignSelf: "center",
      width: 36,
      height: 4,
      backgroundColor: colors.border,
      borderRadius: 2,
      marginBottom: 16,
    },
    sheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 20,
    },
    sheetTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
      textAlign: "left",
    },
    closeBtn: { padding: 4 },
    modeSelect: { flexDirection: "row", gap: 10 },
    modeBtn: {
      flex: 1,
      aspectRatio: 0.8,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      padding: 12,
    },
    modeBtnSecondary: {
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modeNoBill: {
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modeBtnTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.primaryForeground,
      textAlign: "center",
    },
    modeBtnSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      color: colors.mutedForeground,
      textAlign: "center",
    },
    receiptPreview: {
      height: 180,
      backgroundColor: colors.input,
      borderRadius: colors.radius,
      overflow: "hidden",
    },
    receiptImage: { width: "100%", height: "100%" },
    // Covers the receipt photo, so it is a dark scrim in both schemes — the
    // spinner and label on it deliberately keep the brand yellow, which reads
    // against dark either way.
    scanOverlay: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: colors.overlay,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    scanText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.primary,
    },
    label: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 6,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    input: {
      height: 46,
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      color: colors.foreground,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
    },
    inputFocused: {
      borderColor: colors.primaryText,
    },
    textArea: {
      height: 80,
      paddingTop: 10,
      textAlignVertical: "top",
    },
    currencyPicker: {
      height: 46,
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    currencyPickerText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    currencyRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    liveRateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 20,
    },
    liveRateText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    liveRateFreshness: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    noRateWarning: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 5,
      flex: 1,
    },
    noRateWarningText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.destructive,
      flex: 1,
    },
    currencyChip: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 2,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    currencyChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    currencyChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    currencyChipTextActive: { color: colors.primaryForeground },
    catChip: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    catChipActive: { borderColor: colors.primaryText, backgroundColor: colors.primarySoft },
    catChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    catChipTextActive: { color: colors.primaryText },
    catBudget: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    submitBtn: {
      height: 52,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 8,
    },
    submitText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.primaryForeground,
    },
    disabled: { opacity: 0.5 },
    receiptSection: { gap: 8 },
    zoomHint: {
      position: "absolute",
      bottom: 8,
      right: 8,
      backgroundColor: colors.overlay,
      borderRadius: 12,
      padding: 4,
    },
    // Full-screen receipt viewer, not a scrim: stays near-opaque black in both
    // schemes so the photo reads, which is why its close "x" stays white.
    lightboxBackdrop: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.92)",
      justifyContent: "center",
      alignItems: "center",
    },
    lightboxContent: {
      width: "100%",
      height: "80%",
    },
    lightboxImage: {
      width: "100%",
      height: "100%",
    },
    lightboxClose: {
      position: "absolute",
      top: 52,
      right: 20,
      backgroundColor: colors.overlay,
      borderRadius: 20,
      padding: 8,
    },
    receiptActions: { flexDirection: "row", gap: 8 },
    attachRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
    attachThumb: {
      width: 64,
      height: 64,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.secondary,
      overflow: "hidden",
    },
    attachImage: { width: "100%", height: "100%" },
    attachPdf: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
    },
    attachPdfText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    attachRemove: {
      position: "absolute",
      top: 2,
      right: 2,
      width: 18,
      height: 18,
      borderRadius: 9,
      // Floats on the thumbnail image: dark in both schemes, white "x" on top.
      backgroundColor: colors.overlay,
      alignItems: "center",
      justifyContent: "center",
    },
    receiptActionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    receiptAddBtn: {
      flex: 1,
      justifyContent: "center",
    },
    receiptRemoveBtn: {
      borderColor: colors.destructive,
    },
    receiptActionText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    occupantHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 8,
    },
    selectAllBtn: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.primaryText,
    },
    selectAllText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.primaryText,
    },
    occupantList: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    occupantChip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    occupantChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primaryText,
    },
    occupantChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    occupantChipTextActive: {
      color: colors.primaryText,
    },
    occupantEmpty: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    splitSection: {
      marginTop: 12,
    },
    splitToggleRow: {
      flexDirection: "row",
      gap: 8,
    },
    splitToggleBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: colors.radius,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
    },
    splitToggleBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primaryText,
    },
    splitToggleText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    splitToggleTextActive: {
      color: colors.primaryText,
    },
    splitRows: {
      marginTop: 10,
      gap: 8,
    },
    splitRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    splitName: {
      flex: 1,
      minWidth: 0,
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    splitInput: {
      width: 130,
      textAlign: "right",
    },
    splitRemaining: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      textAlign: "right",
    },
  });
}
