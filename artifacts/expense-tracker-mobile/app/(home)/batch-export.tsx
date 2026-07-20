import { useGetCurrentUser, customFetch } from "@workspace/api-client-react";
import { useAuth } from "@clerk/expo";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { showAlert } from "@/utils/alert";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

interface ExportPreview {
  tripCount: number;
  expenseCount: number;
  dateRange: { from: string | null; to: string | null };
  statuses: string[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function buildExportParams(
  fromDate: string,
  toDate: string,
  selectedStatuses: string[],
): URLSearchParams {
  const params = new URLSearchParams();
  if (DATE_RE.test(fromDate)) params.set("from", fromDate);
  if (DATE_RE.test(toDate)) params.set("to", toDate);
  selectedStatuses.forEach((s) => params.append("status", s));
  return params;
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

function canBatchExport(role: string | undefined): boolean {
  return role === "FINANCE" || role === "ADMIN" || role === "SUPER_ADMIN";
}

function formatDateInput(text: string): string {
  const clean = text.replace(/\D/g, "");
  if (clean.length <= 4) return clean;
  if (clean.length <= 6) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
}

export default function BatchExportScreen() {
  const colors = useColors();
  const batchExport = useI18n().t.batchExport;
  const TRIP_STATUSES: { value: string; label: string }[] = [
    { value: "DRAFT", label: batchExport.statusDraft },
    { value: "ACTIVE", label: batchExport.statusActive },
    { value: "SUBMITTED", label: batchExport.statusSubmitted },
    { value: "APPROVED", label: batchExport.statusApproved },
    { value: "CLEARED", label: batchExport.statusCleared },
    { value: "REJECTED", label: batchExport.statusRejected },
  ];
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { getToken } = useAuth();

  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [downloadPhase, setDownloadPhase] = useState<"generating" | "saving">("generating");

  const allowed = canBatchExport(currentUser?.role);

  const debouncedFrom = useDebouncedValue(fromDate, 400);
  const debouncedTo = useDebouncedValue(toDate, 400);
  const debouncedStatuses = useDebouncedValue(selectedStatuses, 400);

  const previewParams = buildExportParams(debouncedFrom, debouncedTo, debouncedStatuses);
  const previewQueryString = previewParams.toString();

  const {
    data: preview,
    isFetching: isPreviewFetching,
    isError: isPreviewError,
  } = useQuery<ExportPreview>({
    queryKey: ["export-preview", previewQueryString],
    enabled: allowed,
    queryFn: () =>
      customFetch<ExportPreview>(
        `/api/export/excel/preview${previewQueryString ? `?${previewQueryString}` : ""}`,
      ),
  });

  const hasZeroTrips = preview != null && preview.tripCount === 0;

  const topPad = Platform.OS === "web" ? 24 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const s = styles(colors);

  function toggleStatus(value: string) {
    setSelectedStatuses((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value],
    );
  }

  async function handleDownloadPdf() {
    if (isDownloadingPdf || isDownloading || hasZeroTrips) return;
    setIsDownloadingPdf(true);
    try {
      const params = buildExportParams(fromDate, toDate, selectedStatuses);
      const qs = params.toString();

      if (Platform.OS === "web" && typeof document !== "undefined") {
        const res = await fetch(`/api/export/pdf${qs ? `?${qs}` : ""}`);
        if (!res.ok) {
          showAlert(batchExport.exportErrorTitle, batchExport.exportErrorMessage);
          return;
        }
        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/pdf")) {
          const body = await res.json().catch(() => ({}));
          showAlert(
            batchExport.exportErrorTitle,
            (body as { error?: string }).error ?? batchExport.pdfZeroTripsMessage,
          );
          return;
        }
        const blob = await res.blob();
        const now = new Date().toISOString().split("T")[0];
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `trips_batch_${now}.pdf`;
        anchor.click();
        URL.revokeObjectURL(url);
        showAlert(batchExport.exportSuccessTitle);
      } else {
        showAlert(batchExport.exportSuccessTitle, batchExport.pdfWebMessage);
      }
    } catch {
      showAlert(batchExport.exportErrorTitle, batchExport.exportErrorMessage);
    } finally {
      setIsDownloadingPdf(false);
    }
  }

  async function handleDownload() {
    if (isDownloading || hasZeroTrips) return;
    setIsDownloading(true);
    setDownloadPhase("generating");
    try {
      const params = buildExportParams(fromDate, toDate, selectedStatuses);
      const qs = params.toString();
      const now = new Date().toISOString().split("T")[0];
      const filename = `trips_batch_${now}.xlsx`;

      if (Platform.OS === "web" && typeof document !== "undefined") {
        const blob = await customFetch<Blob>(
          `/api/export/excel${qs ? `?${qs}` : ""}`,
          { method: "GET", responseType: "blob" },
        );
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(url);
        showAlert(batchExport.exportSuccessTitle);
      } else {
        const token = await getToken();
        const domain = process.env.EXPO_PUBLIC_DOMAIN;
        const baseUrl = domain ? `https://${domain}` : "";
        const url = `${baseUrl}/api/export/excel${qs ? `?${qs}` : ""}`;
        const localUri = `${FileSystem.cacheDirectory}${filename}`;

        setDownloadPhase("saving");
        const result = await FileSystem.downloadAsync(url, localUri, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });

        if (result.status < 200 || result.status >= 300) {
          throw new Error(`Export failed: HTTP ${result.status}`);
        }

        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(result.uri, {
            mimeType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            dialogTitle: filename,
            UTI: "org.openxmlformats.spreadsheetml.sheet",
          });
        } else {
          showAlert(batchExport.exportSuccessTitle);
        }
      }
    } catch {
      showAlert(batchExport.exportErrorTitle, batchExport.exportErrorMessage);
    } finally {
      setIsDownloading(false);
      setDownloadPhase("generating");
    }
  }

  if (userLoading) {
    return (
      <View style={[s.center, { paddingTop: topPad }]}>
        <ActivityIndicator size="large" color={colors.primaryText} />
      </View>
    );
  }

  if (!allowed) {
    return (
      <View style={[s.center, { paddingTop: topPad, paddingHorizontal: 24 }]}>
        <Feather name="shield-off" size={40} color={colors.mutedForeground} />
        <Text style={s.noAccessTitle}>{batchExport.noAccessTitle}</Text>
        <Text style={s.noAccessMessage}>{batchExport.noAccessMessage}</Text>
        <Pressable
          style={({ pressed }) => [s.backBtn, pressed && { opacity: 0.7 }]}
          onPress={() => router.back()}
        >
          <Text style={s.backBtnText}>{batchExport.back}</Text>
        </Pressable>
      </View>
    );
  }

  const summaryStatuses =
    selectedStatuses.length === 0
      ? batchExport.allStatuses
      : selectedStatuses
          .map((v) => TRIP_STATUSES.find((st) => st.value === v)?.label ?? v)
          .join(", ");
  const summaryDates =
    fromDate || toDate
      ? `${fromDate || batchExport.start} → ${toDate || batchExport.now}`
      : batchExport.allDates;

  return (
    <ScrollView
      style={s.container}
      contentContainerStyle={{
        paddingTop: topPad + 8,
        paddingHorizontal: 16,
        paddingBottom: bottomPad + 40,
      }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.header}>
        <Text style={s.title}>{batchExport.title}</Text>
        <Text style={s.subtitle}>{batchExport.subtitle}</Text>
      </View>

      <View style={s.card}>
        {/* Date range */}
        <Text style={s.sectionLabel}>{batchExport.dateRange}</Text>
        <View style={s.dateRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.fieldLabel}>{batchExport.fromDate}</Text>
            <TextInput
              style={s.input}
              value={fromDate}
              onChangeText={(t) => setFromDate(formatDateInput(t))}
              placeholder={batchExport.datePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              maxLength={10}
              testID="from-date-input"
            />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.fieldLabel}>{batchExport.toDate}</Text>
            <TextInput
              style={s.input}
              value={toDate}
              onChangeText={(t) => setToDate(formatDateInput(t))}
              placeholder={batchExport.datePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              maxLength={10}
              testID="to-date-input"
            />
          </View>
        </View>

        {/* Status filter */}
        <Text style={[s.sectionLabel, { marginTop: 20 }]}>
          {batchExport.statusFilter}
        </Text>
        <View style={s.statusGrid}>
          {TRIP_STATUSES.map((st) => {
            const checked = selectedStatuses.includes(st.value);
            return (
              <Pressable
                key={st.value}
                onPress={() => toggleStatus(st.value)}
                style={[s.statusChip, checked && s.statusChipActive]}
                testID={`status-${st.value}`}
              >
                <View style={[s.checkbox, checked && s.checkboxActive]}>
                  {checked && (
                    <Feather name="check" size={12} color={colors.primaryForeground} />
                  )}
                </View>
                <Text style={[s.statusChipText, checked && s.statusChipTextActive]}>
                  {st.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Summary line */}
        <View style={s.summaryRow}>
          <Feather name="file-text" size={13} color={colors.mutedForeground} />
          <Text style={s.summaryText} numberOfLines={2}>
            {summaryStatuses} · {summaryDates}
          </Text>
        </View>

        {/* Live preview */}
        <View
          style={[
            s.previewBox,
            hasZeroTrips && { borderColor: colors.warning, backgroundColor: colors.warningSoft },
          ]}
          testID="export-preview"
        >
          {isPreviewError ? (
            <Text style={s.previewError}>{batchExport.previewError}</Text>
          ) : preview == null && isPreviewFetching ? (
            <View style={s.previewLoadingRow}>
              <ActivityIndicator size="small" color={colors.mutedForeground} />
              <Text style={s.previewLoadingText}>{batchExport.checking}</Text>
            </View>
          ) : preview != null ? (
            <View style={{ gap: 8 }}>
              <View style={s.previewHeader}>
                <View style={s.previewCountRow}>
                  <Text style={s.previewCount} testID="preview-trip-count">
                    {preview.tripCount}
                  </Text>
                  <Text style={s.previewCountLabel}>{batchExport.trips}</Text>
                </View>
                {isPreviewFetching && (
                  <ActivityIndicator size="small" color={colors.mutedForeground} />
                )}
              </View>
              {hasZeroTrips ? (
                <Text style={s.zeroText}>{batchExport.zeroTrips}</Text>
              ) : (
                <View style={s.previewMetaRow}>
                  <Text style={s.previewMeta}>
                    <Text style={s.previewMetaStrong}>{preview.expenseCount}</Text>{" "}
                    {batchExport.expenses}
                  </Text>
                  {preview.dateRange.from && preview.dateRange.to && (
                    <Text style={s.previewMeta}>
                      {String(preview.dateRange.from).slice(0, 10)} →{" "}
                      {String(preview.dateRange.to).slice(0, 10)}
                    </Text>
                  )}
                </View>
              )}
            </View>
          ) : null}
        </View>

        {/* Download buttons */}
        <View style={s.downloadRow}>
          <Pressable
            style={({ pressed }) => [
              s.downloadBtn,
              (isDownloading || isDownloadingPdf || hasZeroTrips) && s.downloadBtnDisabled,
              pressed && !(isDownloading || isDownloadingPdf || hasZeroTrips) && { opacity: 0.85 },
            ]}
            onPress={handleDownload}
            disabled={isDownloading || isDownloadingPdf || hasZeroTrips}
            testID="download-excel-btn"
          >
            {isDownloading ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Feather name="download" size={16} color={colors.primaryForeground} />
            )}
            <Text style={s.downloadBtnText}>
              {isDownloading
                ? downloadPhase === "saving"
                  ? batchExport.exportSaving
                  : batchExport.generating
                : preview != null && !hasZeroTrips
                  ? `${batchExport.downloadExcel} (${preview.tripCount})`
                  : batchExport.downloadExcel}
            </Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              s.downloadBtnOutline,
              (isDownloading || isDownloadingPdf || hasZeroTrips) && s.downloadBtnDisabled,
              pressed && !(isDownloading || isDownloadingPdf || hasZeroTrips) && { opacity: 0.85 },
            ]}
            onPress={handleDownloadPdf}
            disabled={isDownloading || isDownloadingPdf || hasZeroTrips}
            testID="download-pdf-btn"
          >
            {isDownloadingPdf ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <Feather name="file-text" size={16} color={colors.primaryText} />
            )}
            <Text style={s.downloadBtnOutlineText}>
              {isDownloadingPdf ? batchExport.generating : batchExport.downloadPdf}
            </Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

function styles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    center: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
    },
    noAccessTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      marginTop: 4,
    },
    noAccessMessage: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      textAlign: "center",
    },
    backBtn: {
      marginTop: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
    },
    backBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    header: { marginBottom: 16 },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 24,
      color: colors.foreground,
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
    },
    sectionLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      marginBottom: 10,
    },
    dateRow: { flexDirection: "row", gap: 12 },
    fieldLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 6,
    },
    input: {
      height: 46,
      backgroundColor: colors.input,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.foreground,
    },
    statusGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    statusChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      width: "48%",
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: colors.radiusInput,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: `${colors.muted}80`,
    },
    statusChipActive: {
      borderColor: colors.primaryBorder,
      backgroundColor: colors.primarySoft,
    },
    checkbox: {
      width: 18,
      height: 18,
      borderRadius: 5,
      borderWidth: 1,
      borderColor: colors.mutedForeground,
      alignItems: "center",
      justifyContent: "center",
    },
    checkboxActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    statusChipText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
      flexShrink: 1,
    },
    statusChipTextActive: { color: colors.primaryText },
    summaryRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginTop: 16,
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    summaryText: {
      flex: 1,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    previewBox: {
      marginTop: 16,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: `${colors.muted}80`,
      padding: 14,
      minHeight: 64,
      justifyContent: "center",
    },
    previewError: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.destructive,
    },
    previewLoadingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    previewLoadingText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    previewHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    previewCountRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
    previewCount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 26,
      color: colors.foreground,
    },
    previewCountLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    zeroText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.warning,
    },
    previewMetaRow: { gap: 4 },
    previewMeta: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    previewMetaStrong: {
      fontFamily: "NotoSansLao_700Bold",
      color: colors.foreground,
    },
    downloadRow: {
      marginTop: 20,
      flexDirection: "row",
      gap: 10,
    },
    downloadBtn: {
      flex: 1,
      height: 50,
      borderRadius: colors.radiusInput,
      backgroundColor: colors.primary,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    downloadBtnOutline: {
      flex: 1,
      height: 50,
      borderRadius: colors.radiusInput,
      borderWidth: 1.5,
      borderColor: colors.primaryBorder,
      backgroundColor: "transparent",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    downloadBtnDisabled: { opacity: 0.5 },
    downloadBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    downloadBtnOutlineText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryText,
    },
  });
}
