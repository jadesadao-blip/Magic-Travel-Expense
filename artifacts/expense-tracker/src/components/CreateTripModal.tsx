import React, { useState, useRef, useEffect } from "react";
import { useLocation } from "wouter";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  useRequestUploadUrl,
  useParsePlan,
  useAiJob,
  useListTemplates,
  getListTemplatesQueryKey,
} from "@workspace/api-client-react";
import type { AiJobStatus, TemplateCategory } from "@workspace/api-client-react";
import { FileSpreadsheet, LayoutTemplate, PenLine, Loader2, AlertTriangle, ChevronLeft, CheckCircle2, X } from "lucide-react";

const TRIP_PREFILL_KEY = "trip_prefill";

type Step = "choice" | "template" | "upload" | "preview";

interface ParsedCategory {
  categoryName: string;
  subItem: string;
  allocatedAmount: number;
  currency: string;
}

interface PreviewData {
  suggestedName: string;
  baseCurrency: string;
  categories: ParsedCategory[];
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const STATUS_LABEL: Record<AiJobStatus, string> = {
  PENDING: "ກຳລັງລໍຖ້າ...",
  PROCESSING: "ກຳລັງວິເຄາະໄຟລ໌...",
  COMPLETED: "ສຳເລັດ!",
  FAILED: "ເກີດຂໍ້ຜິດພາດ",
};

export default function CreateTripModal({ open, onOpenChange }: Props) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("choice");
  const [previewFrom, setPreviewFrom] = useState<"upload" | "template">("upload");
  const [uploading, setUploading] = useState(false);
  const [parseFailed, setParseFailed] = useState(false);
  const [jobId, setJobId] = useState<number | null>(null);
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const handledJobRef = useRef<number | null>(null);

  const requestUpload = useRequestUploadUrl();
  const parsePlan = useParsePlan();
  const { data: templates } = useListTemplates({ query: { queryKey: getListTemplatesQueryKey() } });

  const { data: jobData } = useAiJob(jobId);

  useEffect(() => {
    if (!jobData) return;
    if (jobData.jobId === handledJobRef.current) return;
    if (jobData.status !== "COMPLETED" && jobData.status !== "FAILED") return;

    handledJobRef.current = jobData.jobId;

    if (jobData.status === "COMPLETED" && jobData.result) {
      const result = jobData.result;
      const categories: ParsedCategory[] = (result.categories ?? []).map((c: TemplateCategory) => ({
        categoryName: c.categoryName,
        subItem: "",
        allocatedAmount: c.allocatedAmount,
        currency: "LAK",
      }));
      setPreviewData({
        suggestedName: result.suggestedName ?? "",
        baseCurrency: result.baseCurrency ?? "LAK",
        categories,
      });
      setJobId(null);
      setUploading(false);
      setPreviewFrom("upload");
      setStep("preview");
    } else if (jobData.status === "FAILED") {
      setJobId(null);
      setUploading(false);
      setParseFailed(true);
      toast({
        variant: "destructive",
        title: "ອ່ານໄຟລ໌ບໍ່ສຳເລັດ",
        description: "ກະລຸນາລອງໃໝ່ ຫຼື ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ.",
      });
    }
  }, [jobData]);

  function close() {
    onOpenChange(false);
    setTimeout(() => {
      setStep("choice");
      setParseFailed(false);
      setJobId(null);
      setUploading(false);
      setPreviewData(null);
      handledJobRef.current = null;
    }, 300);
  }

  function goManual() {
    sessionStorage.removeItem(TRIP_PREFILL_KEY);
    close();
    setLocation("/trips/new");
  }

  function selectTemplate(templateId: string) {
    const t = templates?.find(x => x.id === templateId);
    if (!t) return;
    setPreviewData({
      suggestedName: t.name,
      baseCurrency: t.baseCurrency,
      categories: t.categories.map((c) => ({
        categoryName: c.categoryName,
        subItem: "",
        allocatedAmount: c.allocatedAmount,
        currency: "LAK",
      })),
    });
    setPreviewFrom("template");
    setStep("preview");
  }

  async function handleFile(file: File) {
    setParseFailed(false);
    setUploading(true);
    handledJobRef.current = null;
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
      const accepted = await parsePlan.mutateAsync({
        data: { objectPath: uploadInfo.objectPath, fileType: file.type },
      });
      setJobId(accepted.jobId);
    } catch {
      setParseFailed(true);
      setUploading(false);
      toast({ variant: "destructive", title: "ອ່ານໄຟລ໌ບໍ່ສຳເລັດ", description: "ກະລຸນາລອງໃໝ່ ຫຼື ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ." });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removePreviewCategory(index: number) {
    if (!previewData) return;
    setPreviewData({
      ...previewData,
      categories: previewData.categories.filter((_, i) => i !== index),
    });
  }

  function confirmPreview() {
    if (!previewData) return;
    sessionStorage.setItem(TRIP_PREFILL_KEY, JSON.stringify({
      source: previewFrom,
      suggestedName: previewData.suggestedName,
      baseCurrency: previewData.baseCurrency,
      categories: previewData.categories,
    }));
    close();
    setLocation("/trips/new");
  }

  const pollingStatus = jobId != null ? (jobData?.status ?? "PENDING") : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm mx-auto rounded-2xl p-0 overflow-hidden border border-border">
        <DialogHeader className="px-5 pt-5 pb-3">
          {step !== "choice" && !uploading && (
            <button
              className="absolute top-4 left-4 w-8 h-8 flex items-center justify-center rounded-full hover:bg-muted"
              onClick={() => {
                if (step === "preview") {
                  setPreviewData(null);
                  setStep(previewFrom);
                } else {
                  setStep("choice");
                  setParseFailed(false);
                }
              }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <DialogTitle className="text-center text-base font-bold">
            {step === "choice" && "ສ້າງແຜນໃໝ່"}
            {step === "template" && "ເລືອກແມ່ແບບ"}
            {step === "upload" && "ອັບໂຫຼດໄຟລ໌"}
            {step === "preview" && "ກວດສອບໝວດໝູ່"}
          </DialogTitle>
          <DialogDescription className="sr-only">ສ້າງແຜນການເດີນທາງໃໝ່</DialogDescription>
        </DialogHeader>

        <div className="px-5 pb-5 space-y-3">
          {step === "choice" && (
            <>
              <ChoiceCard
                icon={<FileSpreadsheet className="w-6 h-6" />}
                title="ອັບໂຫຼດໄຟລ໌"
                desc="Excel / PDF ດຶງໝວດໝູ່ອັດຕະໂນມັດ"
                onClick={() => setStep("upload")}
              />
              <ChoiceCard
                icon={<LayoutTemplate className="w-6 h-6" />}
                title="ໃຊ້ແມ່ແບບ"
                desc="ເລືອກຈາກແມ່ແບບ ພາຍໃນ / ຕ່າງປະເທດ"
                onClick={() => setStep("template")}
              />
              <ChoiceCard
                icon={<PenLine className="w-6 h-6" />}
                title="ປ້ອນຂໍ້ມູນເອງ"
                desc="ຕື່ມຂໍ້ມູນໝວດໝູ່ງົບ ດ້ວຍຕົນເອງ"
                onClick={goManual}
              />
            </>
          )}

          {step === "template" && (
            <div className="space-y-2">
              {(templates ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">ຍັງບໍ່ມີແມ່ແບບ</p>
              )}
              {(templates ?? []).map((t) => (
                <button
                  key={t.id}
                  onClick={() => selectTemplate(t.id)}
                  className="w-full flex justify-between items-center p-4 rounded-xl bg-card border border-border hover:border-primary/40 hover:bg-muted/30 transition-all text-left"
                >
                  <div>
                    <div className="font-semibold text-sm">{t.name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{t.categories.length} ໝວດໝູ່ • {t.baseCurrency}</div>
                  </div>
                  <span className="text-xs font-bold text-primary">ເລືອກ →</span>
                </button>
              ))}
            </div>
          )}

          {step === "upload" && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground text-center">
                ອັບໂຫຼດໄຟລ໌ Excel ຫຼື PDF ເພື່ອດຶງໝວດໝູ່ງົບ ອັດຕະໂນມັດ
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full h-24 flex flex-col gap-2 border-dashed"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <JobProgressDisplay status={pollingStatus} />
                ) : (
                  <>
                    <FileSpreadsheet className="w-6 h-6" />
                    <span>ເລືອກໄຟລ໌</span>
                  </>
                )}
              </Button>

              {uploading && pollingStatus && (
                <JobStatusBadge status={pollingStatus} />
              )}

              {parseFailed && (
                <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>ບໍ່ສາມາດອ່ານໄຟລ໌ — ລອງໄຟລ໌ອື່ນ ຫຼື ປ້ອນເອງ.</span>
                </div>
              )}
              <Button type="button" variant="ghost" className="w-full text-sm" onClick={goManual} disabled={uploading}>
                ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງແທນ
              </Button>
            </div>
          )}

          {step === "preview" && previewData && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground text-center">
                ກວດສອບໝວດໝູ່ທີ່ດຶງໄດ້ — ກົດ ✕ ເພື່ອລຶບ ຫຼື ກົດ "ສ້າງແຜນ" ເພື່ອດຳເນີນການ
              </p>

              {previewData.categories.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-4 rounded-xl border border-dashed border-border">
                  ບໍ່ມີໝວດໝູ່ — ກົດກັບຄືນ ຫຼື ປ້ອນເອງ
                </div>
              ) : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                  {previewData.categories.map((cat, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold truncate">{cat.categoryName}</div>
                        <div className="text-xs text-muted-foreground">
                          {cat.allocatedAmount.toLocaleString()} {cat.currency}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`ລຶບ ${cat.categoryName}`}
                        onClick={() => removePreviewCategory(i)}
                        className="shrink-0 w-6 h-6 flex items-center justify-center rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <Button
                type="button"
                className="w-full"
                disabled={previewData.categories.length === 0}
                onClick={confirmPreview}
              >
                ສ້າງແຜນ ({previewData.categories.length} ໝວດໝູ່)
              </Button>
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            className="w-full text-sm text-muted-foreground hover:text-foreground"
            disabled={uploading}
            onClick={close}
          >
            ຍົກເລີກ
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function JobProgressDisplay({ status }: { status: AiJobStatus | null }) {
  if (status === "COMPLETED") {
    return (
      <>
        <CheckCircle2 className="w-6 h-6 text-green-500" />
        <span className="text-green-600">{STATUS_LABEL.COMPLETED}</span>
      </>
    );
  }
  return (
    <>
      <Loader2 className="w-6 h-6 animate-spin" />
      <span>{status ? STATUS_LABEL[status] : "ກຳລັງອັບໂຫຼດ..."}</span>
    </>
  );
}

function JobStatusBadge({ status }: { status: AiJobStatus }) {
  const isTerminal = status === "COMPLETED" || status === "FAILED";
  const isCompleted = status === "COMPLETED";
  const isFailed = status === "FAILED";

  return (
    <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
      isCompleted
        ? "border-green-200 bg-green-50 text-green-700"
        : isFailed
        ? "border-destructive/40 bg-destructive/10 text-destructive"
        : "border-primary/20 bg-primary/5 text-primary"
    }`}>
      {isTerminal ? (
        isCompleted ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        )
      ) : (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      )}
      <span className="font-medium">{STATUS_LABEL[status]}</span>
      {!isTerminal && (
        <span className="ml-auto text-muted-foreground">
          {status === "PENDING" ? "ລໍຖ້າ AI" : "AI ກຳລັງອ່ານ"}
        </span>
      )}
    </div>
  );
}

function ChoiceCard({ icon, title, desc, onClick }: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-4 p-4 rounded-xl bg-card border border-border hover:border-primary/50 hover:bg-muted/30 active:scale-[0.98] transition-all text-left"
    >
      <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div>
        <div className="font-bold text-sm">{title}</div>
        <div className="text-xs text-muted-foreground mt-0.5">{desc}</div>
      </div>
    </button>
  );
}
