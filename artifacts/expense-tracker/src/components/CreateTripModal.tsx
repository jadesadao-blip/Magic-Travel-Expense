import React, { useState, useRef } from "react";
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
import { useRequestUploadUrl, useParsePlan, useListTemplates, getListTemplatesQueryKey } from "@workspace/api-client-react";
import { FileSpreadsheet, LayoutTemplate, PenLine, Loader2, AlertTriangle, ChevronLeft } from "lucide-react";

const TRIP_PREFILL_KEY = "trip_prefill";

type Step = "choice" | "template" | "upload";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function CreateTripModal({ open, onOpenChange }: Props) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("choice");
  const [uploading, setUploading] = useState(false);
  const [parseFailed, setParseFailed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const requestUpload = useRequestUploadUrl();
  const parsePlan = useParsePlan();
  const { data: templates } = useListTemplates({ query: { queryKey: getListTemplatesQueryKey() } });

  function close() {
    onOpenChange(false);
    setTimeout(() => { setStep("choice"); setParseFailed(false); }, 300);
  }

  function goManual() {
    sessionStorage.removeItem(TRIP_PREFILL_KEY);
    close();
    setLocation("/trips/new");
  }

  function selectTemplate(templateId: string) {
    const t = templates?.find(x => x.id === templateId);
    if (!t) return;
    sessionStorage.setItem(TRIP_PREFILL_KEY, JSON.stringify({
      source: "template",
      templateName: t.name,
      baseCurrency: t.baseCurrency,
      categories: t.categories.map((c) => ({
        categoryName: c.categoryName,
        subItem: "",
        allocatedAmount: c.allocatedAmount,
        currency: "LAK",
      })),
    }));
    close();
    setLocation("/trips/new");
  }

  async function handleFile(file: File) {
    setParseFailed(false);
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
      const result = await parsePlan.mutateAsync({
        data: { objectPath: uploadInfo.objectPath, fileType: file.type },
      });
      sessionStorage.setItem(TRIP_PREFILL_KEY, JSON.stringify({
        source: "upload",
        suggestedName: result.suggestedName ?? "",
        baseCurrency: result.baseCurrency ?? "LAK",
        categories: (result.categories ?? []).map((c) => ({
          categoryName: c.categoryName,
          subItem: "",
          allocatedAmount: c.allocatedAmount,
          currency: "LAK",
        })),
      }));
      close();
      setLocation("/trips/new");
    } catch {
      setParseFailed(true);
      toast({ variant: "destructive", title: "ອ່ານໄຟລ໌ບໍ່ສຳເລັດ", description: "ກະລຸນາລອງໃໝ່ ຫຼື ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງ." });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm mx-auto rounded-2xl p-0 overflow-hidden border border-border">
        <DialogHeader className="px-5 pt-5 pb-3">
          {step !== "choice" && (
            <button
              className="absolute top-4 left-4 w-8 h-8 flex items-center justify-center rounded-full hover:bg-muted"
              onClick={() => { setStep("choice"); setParseFailed(false); }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <DialogTitle className="text-center text-base font-bold">
            {step === "choice" && "ສ້າງແຜນໃໝ່"}
            {step === "template" && "ເລືອກແມ່ແບບ"}
            {step === "upload" && "ອັບໂຫຼດໄຟລ໌"}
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
                  <>
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span>ກຳລັງອ່ານ...</span>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="w-6 h-6" />
                    <span>ເລືອກໄຟລ໌</span>
                  </>
                )}
              </Button>
              {parseFailed && (
                <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>ບໍ່ສາມາດອ່ານໄຟລ໌ — ລອງໄຟລ໌ອື່ນ ຫຼື ປ້ອນເອງ.</span>
                </div>
              )}
              <Button type="button" variant="ghost" className="w-full text-sm" onClick={goManual}>
                ປ້ອນຂໍ້ມູນດ້ວຍຕົນເອງແທນ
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
