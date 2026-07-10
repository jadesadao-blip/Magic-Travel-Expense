import React, { useState } from "react";
import { useLocation } from "wouter";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  useListTemplates,
  getListTemplatesQueryKey,
} from "@workspace/api-client-react";
import { LayoutTemplate, PenLine, ChevronLeft, X } from "lucide-react";
import { useI18n } from "@/i18n";

const TRIP_PREFILL_KEY = "trip_prefill";

type Step = "choice" | "template" | "preview";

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

export default function CreateTripModal({ open, onOpenChange }: Props) {
  const [, setLocation] = useLocation();
  const { t } = useI18n();
  const [step, setStep] = useState<Step>("choice");
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);

  const { data: templates } = useListTemplates({ query: { queryKey: getListTemplatesQueryKey() } });

  function close() {
    onOpenChange(false);
    setTimeout(() => {
      setStep("choice");
      setPreviewData(null);
    }, 300);
  }

  function goManual() {
    sessionStorage.removeItem(TRIP_PREFILL_KEY);
    close();
    setLocation("/trips/new");
  }

  function selectTemplate(templateId: string) {
    const tpl = templates?.find(x => x.id === templateId);
    if (!tpl) return;
    setPreviewData({
      suggestedName: tpl.name,
      baseCurrency: tpl.baseCurrency,
      categories: tpl.categories.map((c) => ({
        categoryName: c.categoryName,
        subItem: "",
        allocatedAmount: c.allocatedAmount,
        currency: "LAK",
      })),
    });
    setStep("preview");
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
      source: "template",
      suggestedName: previewData.suggestedName,
      baseCurrency: previewData.baseCurrency,
      categories: previewData.categories,
    }));
    close();
    setLocation("/trips/new");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="create-trip-modal" className="max-w-sm mx-auto rounded-2xl p-0 overflow-hidden border border-border">
        <DialogHeader className="px-5 pt-5 pb-3">
          {step !== "choice" && (
            <button
              className="absolute top-4 left-4 w-8 h-8 flex items-center justify-center rounded-full hover:bg-muted"
              onClick={() => {
                if (step === "preview") {
                  setPreviewData(null);
                  setStep("template");
                } else {
                  setStep("choice");
                }
              }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <DialogTitle className="text-center text-base font-bold">
            {step === "choice" && t.modalCreateTrip.titleChoice}
            {step === "template" && t.modalCreateTrip.titleTemplate}
            {step === "preview" && t.modalCreateTrip.titlePreview}
          </DialogTitle>
          <DialogDescription className="sr-only">{t.modalCreateTrip.dialogDesc}</DialogDescription>
        </DialogHeader>

        <div className="px-5 pb-5 space-y-3">
          {step === "choice" && (
            <>
              <ChoiceCard
                icon={<LayoutTemplate className="w-6 h-6" />}
                title={t.modalCreateTrip.choiceTemplateTitle}
                desc={t.modalCreateTrip.choiceTemplateDesc}
                onClick={() => setStep("template")}
              />
              <ChoiceCard
                icon={<PenLine className="w-6 h-6" />}
                title={t.modalCreateTrip.choiceManualTitle}
                desc={t.modalCreateTrip.choiceManualDesc}
                onClick={goManual}
              />
            </>
          )}

          {step === "template" && (
            <div className="space-y-2">
              {(templates ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">{t.modalCreateTrip.noTemplates}</p>
              )}
              {(templates ?? []).map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => selectTemplate(tpl.id)}
                  className="w-full flex justify-between items-center p-4 rounded-xl bg-card border border-border hover:border-primary/40 hover:bg-muted/30 transition-all text-left"
                >
                  <div>
                    <div className="font-semibold text-sm">{tpl.name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{t.modalCreateTrip.templateMeta(tpl.categories.length, tpl.baseCurrency)}</div>
                  </div>
                  <span className="text-xs font-bold text-primary">{t.modalCreateTrip.selectArrow}</span>
                </button>
              ))}
            </div>
          )}

          {step === "preview" && previewData && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground text-center">
                {t.modalCreateTrip.previewHint}
              </p>

              {previewData.categories.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-4 rounded-xl border border-dashed border-border">
                  {t.modalCreateTrip.noCategoriesPreview}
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
                        aria-label={t.modalCreateTrip.removeCategoryLabel(cat.categoryName)}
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
                {t.modalCreateTrip.createPlanCount(previewData.categories.length)}
              </Button>
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            className="w-full text-sm text-muted-foreground hover:text-foreground"
            onClick={close}
          >
            {t.common.cancel}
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
