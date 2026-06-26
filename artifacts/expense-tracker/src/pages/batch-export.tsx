import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useGetCurrentUser } from "@workspace/api-client-react";
import { ArrowLeft, ShieldAlert, FileSpreadsheet, FileText, Loader2, FileX, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

interface ExportPreview {
  tripCount: number;
  expenseCount: number;
  dateRange: { from: string | null; to: string | null };
  statuses: string[];
}

function buildExportParams(
  fromDate: string,
  toDate: string,
  selectedStatuses: string[],
): URLSearchParams {
  const params = new URLSearchParams();
  if (fromDate) params.set("from", fromDate);
  if (toDate) params.set("to", toDate);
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

const TRIP_STATUSES: { value: string; label: string }[] = [
  { value: "DRAFT",     label: "ຮ່າງ" },
  { value: "ACTIVE",    label: "ກຳລັງເດີນທາງ" },
  { value: "SUBMITTED", label: "ລໍຖ້າອະນຸມັດ" },
  { value: "APPROVED",  label: "ລໍຖ້າສະສາງ" },
  { value: "CLEARED",   label: "ສະສາງສຳເລັດ" },
  { value: "REJECTED",  label: "ຕ້ອງແກ້ໄຂ" },
];

function canBatchExport(role: string | undefined): boolean {
  return role === "FINANCE" || role === "ADMIN" || role === "SUPER_ADMIN";
}

export default function BatchExportPage() {
  const [, setLocation] = useLocation();
  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser();
  const { toast } = useToast();

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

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
    error: previewError,
    refetch: refetchPreview,
  } = useQuery<ExportPreview>({
    queryKey: ["export-preview", previewQueryString],
    enabled: allowed,
    queryFn: async () => {
      const res = await fetch(`/api/export/excel/preview?${previewQueryString}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      return (await res.json()) as ExportPreview;
    },
  });

  const hasZeroTrips = preview != null && preview.tripCount === 0;

  function toggleStatus(value: string) {
    setSelectedStatuses((prev) =>
      prev.includes(value) ? prev.filter((s) => s !== value) : [...prev, value],
    );
  }

  async function handleDownload() {
    setIsDownloading(true);
    try {
      const params = buildExportParams(fromDate, toDate, selectedStatuses);

      const res = await fetch(`/api/export/excel?${params.toString()}`);

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const now = new Date().toISOString().split("T")[0];
      const a = document.createElement("a");
      a.href = url;
      a.download = `trips_batch_${now}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast({ title: "ດາວໂຫຼດສຳເລັດ", description: `trips_batch_${now}.xlsx` });
    } catch (err) {
      toast({
        title: "ດາວໂຫຼດລົ້ມເຫລວ",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setIsDownloading(false);
    }
  }

  async function handleDownloadPdf() {
    setIsDownloadingPdf(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60_000);
    try {
      const params = buildExportParams(fromDate, toDate, selectedStatuses);

      const res = await fetch(`/api/export/pdf?${params.toString()}`, {
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
      }

      // Zero-trip case: server responds with JSON instead of a PDF blob.
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/pdf")) {
        const body = await res.json().catch(() => ({}));
        toast({
          title: "ບໍ່ມີຂໍ້ມູນ",
          description:
            (body as { error?: string }).error ?? "ບໍ່ມີການເດີນທາງທີ່ກົງກັບການກັ່ນຕອງ",
        });
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const now = new Date().toISOString().split("T")[0];
      const a = document.createElement("a");
      a.href = url;
      a.download = `trips_batch_${now}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast({ title: "ດາວໂຫຼດສຳເລັດ", description: `trips_batch_${now}.pdf` });
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === "AbortError";
      toast({
        title: "ດາວໂຫຼດລົ້ມເຫລວ",
        description: isAbort
          ? "ໃຊ້ເວລາດົນເກີນໄປ — ກະລຸນາລອງໃໝ່ ຫຼື ຫຼຸດຊ່ວງວັນທີ"
          : err instanceof Error
            ? err.message
            : "Unknown error",
        variant: "destructive",
      });
    } finally {
      clearTimeout(timeoutId);
      setIsDownloadingPdf(false);
    }
  }

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!canBatchExport(currentUser?.role)) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
        <ShieldAlert className="w-12 h-12 text-muted-foreground" />
        <p className="text-base font-semibold">ບໍ່ມີສິດເຂົ້າເຖິງ</p>
        <p className="text-sm text-muted-foreground">ໜ້ານີ້ສຳລັບ Finance ແລະ Admin ເທົ່ານັ້ນ</p>
        <button
          onClick={() => setLocation("/dashboard")}
          className="text-sm px-4 py-2 rounded-lg border border-border hover:bg-muted"
        >
          ກັບຄືນ
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 animate-in fade-in slide-in-from-bottom-4 duration-400 max-w-lg">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/dashboard")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-bold">Batch Export</h1>
          <p className="text-xs text-muted-foreground">ດາວໂຫຼດ Excel ຫຼາຍການເດີນທາງພ້ອມກັນ</p>
        </div>
      </div>

      <Card className="border-border/60">
        <CardContent className="p-5 space-y-6">
          {/* Date range */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">ຊ່ວງວັນທີ (ທາງເລືອກ)</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">ຈາກວັນທີ</label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  max={toDate || undefined}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">ຫາວັນທີ</label>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  min={fromDate || undefined}
                />
              </div>
            </div>
          </div>

          {/* Status filter */}
          <div className="space-y-3">
            <p className="text-sm font-semibold">ສະຖານະ (ທາງເລືອກ — ບໍ່ເລືອກ = ທັງໝົດ)</p>
            <div className="grid grid-cols-2 gap-2">
              {TRIP_STATUSES.map((s) => {
                const checked = selectedStatuses.includes(s.value);
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => toggleStatus(s.value)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-colors text-left ${
                      checked
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-muted/30 text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                        checked ? "bg-primary border-primary" : "border-muted-foreground/40"
                      }`}
                    >
                      {checked && (
                        <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 text-primary-foreground" fill="none">
                          <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Summary line */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground border-t border-border pt-4">
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>
              {selectedStatuses.length === 0
                ? "ທຸກສະຖານະ"
                : selectedStatuses.map((v) => TRIP_STATUSES.find((s) => s.value === v)?.label ?? v).join(", ")}
              {fromDate || toDate
                ? ` · ${fromDate || "ເລີ່ມ"} → ${toDate || "ປັດຈຸບັນ"}`
                : " · ທຸກຊ່ວງເວລາ"}
            </span>
          </div>

          {/* Live preview */}
          <div
            className={`rounded-xl border p-4 transition-colors ${
              isPreviewError
                ? "border-destructive/40 bg-destructive/5"
                : hasZeroTrips
                  ? "border-amber-300 bg-amber-50"
                  : "border-border bg-muted/30"
            }`}
          >
            {isPreviewError ? (
              <div
                role="alert"
                data-testid="preview-error"
                className="flex flex-col items-center gap-3 py-2 text-center"
              >
                <FileX className="w-7 h-7 text-destructive shrink-0" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-destructive">
                    ໂຫຼດຕົວຢ່າງບໍ່ສຳເລັດ
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {previewError instanceof TypeError
                      ? "ກວດສອບການເຊື່ອມຕໍ່ອິນເຕີເນັດ ແລ້ວລອງໃໝ່."
                      : previewError instanceof Error &&
                          /^HTTP 5/.test(previewError.message)
                        ? "ເຊີບເວີມີບັນຫາ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້."
                        : "ເກີດຄວາມຜິດພາດ. ກະລຸນາລອງໃໝ່ອີກຄັ້ງ."}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="preview-retry-button"
                  onClick={() => void refetchPreview()}
                  disabled={isPreviewFetching}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold hover:bg-muted transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isPreviewFetching ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  {isPreviewFetching ? "ກຳລັງໂຫຼດ…" : "ລອງໃໝ່"}
                </button>
              </div>
            ) : preview == null && isPreviewFetching ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ກຳລັງກວດສອບ...</span>
              </div>
            ) : preview != null ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold tabular-nums">{preview.tripCount}</span>
                    <span className="text-sm text-muted-foreground">ການເດີນທາງ</span>
                  </div>
                  {isPreviewFetching && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                  )}
                </div>
                {hasZeroTrips ? (
                  <p className="text-sm text-amber-700">
                    ບໍ່ມີການເດີນທາງທີ່ກົງກັບການກັ່ນຕອງ — ປັບການກັ່ນຕອງ ກ່ອນດາວໂຫຼດ
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {preview.expenseCount}
                      </span>{" "}
                      ລາຍການຄ່າໃຊ້ຈ່າຍ
                    </span>
                    {preview.dateRange.from && preview.dateRange.to && (
                      <span>
                        {String(preview.dateRange.from).slice(0, 10)} →{" "}
                        {String(preview.dateRange.to).slice(0, 10)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Download buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownload}
              disabled={isDownloading || isDownloadingPdf || hasZeroTrips}
              className="h-11 rounded-xl bg-primary text-primary-foreground font-bold text-sm flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isDownloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              {isDownloading
                ? "ກຳລັງສ້າງ..."
                : preview != null && !hasZeroTrips
                  ? `ດາວໂຫຼດ Excel (${preview.tripCount})`
                  : "ດາວໂຫຼດ Excel"}
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloading || isDownloadingPdf || hasZeroTrips}
              className="h-11 rounded-xl border border-primary text-primary font-bold text-sm flex items-center justify-center gap-2 hover:bg-primary/10 active:scale-95 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isDownloadingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              {isDownloadingPdf ? "ກຳລັງສ້າງ..." : "ດາວໂຫຼດ PDF"}
            </button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
