import React, { useRef, useState, useCallback } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import {
  Upload, FileSpreadsheet, AlertTriangle, CheckCircle2,
  Loader2, ChevronRight, X, Info,
} from "lucide-react";
import { useCreateTrip, useCreateCategory, useCreateExpense, useListTrips, getGetDashboardQueryKey } from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { parseExpenseExcel, toTripInput, toExpenseInputs } from "@/lib/excelImport";
import type { ImportParseResult } from "@/lib/excelImport";
import { useLocation } from "wouter";
import { useI18n } from "@/i18n";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

type Step = "upload" | "preview" | "choose" | "importing" | "done";

const CURRENCY_SYMBOLS: Record<string, string> = {
  LAK: "₭", USD: "$", CNY: "¥", VND: "₫", THB: "฿",
};

function fmt(amount: number, currency: string) {
  const sym = CURRENCY_SYMBOLS[currency] ?? currency;
  return `${sym}${new Intl.NumberFormat().format(amount)}`;
}

export default function ImportExcelModal({ open, onOpenChange }: Props) {
  const { t } = useI18n();
  const [step, setStep] = useState<Step>("upload");
  const [parsed, setParsed] = useState<ImportParseResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [existingTripId, setExistingTripId] = useState<string>("");
  const [importProgress, setImportProgress] = useState("");
  const [, navigate] = useLocation();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: existingTripsResp } = useListTrips();
  const existingTrips: import("@workspace/api-client-react").Trip[] = existingTripsResp?.data ?? [];

  const createTrip = useCreateTrip();
  const createCategory = useCreateCategory();
  const createExpense = useCreateExpense();

  function reset() {
    setStep("upload");
    setParsed(null);
    setParseError(null);
    setIsDragging(false);
    setTargetMode("new");
    setExistingTripId("");
    setImportProgress("");
  }

  async function handleFile(file: File) {
    setParseError(null);
    try {
      const result = await parseExpenseExcel(file, t.libExcel);
      setParsed(result);
      setStep("preview");
    } catch (e) {
      setParseError(e instanceof Error ? e.message : t.modalImport.parseFailed);
    }
  }

  function onFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) handleFile(f);
    e.target.value = "";
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }

  const doImport = useCallback(async () => {
    if (!parsed) return;
    setStep("importing");

    try {
      let tripId: number;
      let createdCategories: Array<{ id: number; categoryName: string }>;

      if (targetMode === "new") {
        setImportProgress(t.modalImport.creatingTrip);
        const tripPayload = toTripInput(parsed.meta, parsed.categories);
        const trip = await createTrip.mutateAsync({ data: tripPayload });
        tripId = trip.id;
        createdCategories = trip.categories ?? [];
      } else {
        tripId = parseInt(existingTripId, 10);
        setImportProgress(t.modalImport.creatingCategories);
        const catResults = await Promise.all(
          parsed.categories.map(c =>
            createCategory.mutateAsync({
              tripId,
              data: { categoryName: c.categoryName, allocatedAmount: c.allocatedAmount },
            })
          )
        );
        createdCategories = catResults.map(c => ({ id: c.id, categoryName: c.categoryName }));
      }

      setImportProgress(t.modalImport.importingExpenses(0, parsed.expenses.length));
      const expenseInputs = toExpenseInputs(parsed.expenses, createdCategories);

      for (let i = 0; i < expenseInputs.length; i++) {
        await createExpense.mutateAsync({ tripId, data: expenseInputs[i] });
        setImportProgress(t.modalImport.importingExpenses(i + 1, expenseInputs.length));
      }

      await queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
      setStep("done");

      setTimeout(() => {
        onOpenChange(false);
        reset();
        navigate(`/trips/${tripId}`);
      }, 1800);
    } catch (e) {
      toast({
        title: t.modalImport.importFailedTitle,
        description: e instanceof Error ? e.message : t.modalImport.genericError,
        variant: "destructive",
      });
      setStep("preview");
    }
  }, [parsed, targetMode, existingTripId, createTrip, createCategory, createExpense, queryClient, toast, onOpenChange, navigate]);

  function handleClose() {
    if (step === "importing") return;
    onOpenChange(false);
    reset();
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FileSpreadsheet className="w-5 h-5 text-primary" />
            {t.modalImport.title}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t.modalImport.description}
          </DialogDescription>
        </DialogHeader>

        {step === "upload" && (
          <div className="space-y-4 py-2">
            {parseError && (
              <Alert variant="destructive">
                <AlertTriangle className="w-4 h-4" />
                <AlertDescription>{parseError}</AlertDescription>
              </Alert>
            )}

            <div
              role="button"
              tabIndex={0}
              onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={e => e.key === "Enter" && fileInputRef.current?.click()}
              className={`
                border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center
                gap-3 cursor-pointer transition-colors select-none
                ${isDragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/30"}
              `}
            >
              <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                <Upload className="w-7 h-7 text-primary" />
              </div>
              <div className="text-center">
                <p className="font-semibold text-sm">{t.modalImport.dropPrompt}</p>
                <p className="text-xs text-muted-foreground mt-1">{t.modalImport.clickToSelect}</p>
              </div>
              <Badge variant="outline" className="text-xs font-mono">.xlsx</Badge>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.pdf,application/pdf"
              className="hidden"
              onChange={onFileInputChange}
            />

            <div className="rounded-lg bg-muted/40 p-3 space-y-1.5 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5" /> {t.modalImport.supportedStructure}
              </p>
              <ul className="space-y-1 pl-5 list-disc">
                <li>{t.modalImport.structureRow1}</li>
                <li>{t.modalImport.structureRow2}</li>
                <li>{t.modalImport.structureRow3}</li>
                <li>{t.modalImport.structureRow4}</li>
                <li>{t.modalImport.structureRow5}</li>
              </ul>
            </div>
          </div>
        )}

        {step === "preview" && parsed && (
          <div className="space-y-5 py-2">
            {parsed.warnings.length > 0 && (
              <Alert>
                <AlertTriangle className="w-4 h-4" />
                <AlertDescription>
                  <ul className="space-y-0.5 text-xs">
                    {parsed.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-1">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t.modalImport.tripInfo}</p>
              <div className="rounded-lg border bg-muted/20 p-3 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t.modalImport.nameLabel}</span>
                  <span className="font-semibold truncate max-w-[60%] text-right">{parsed.meta.tripName}</span>
                </div>
                {parsed.meta.destination && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t.modalImport.destinationLabel}</span>
                    <span className="font-medium">{parsed.meta.destination}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t.modalImport.rangeLabel}</span>
                  <span className="font-mono text-xs">{parsed.meta.startDate} → {parsed.meta.endDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t.modalImport.baseCurrencyLabel}</span>
                  <Badge variant="secondary">{parsed.meta.baseCurrency}</Badge>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t.modalImport.budgetCategoriesCount(parsed.categories.length)}
              </p>
              <div className="rounded-lg border divide-y text-sm">
                {parsed.categories.map((c, i) => (
                  <div key={i} className="flex justify-between items-center px-3 py-2">
                    <span className="truncate max-w-[55%]">{c.categoryName}</span>
                    <span className="font-num font-semibold text-xs">
                      {c.allocatedAmount > 0 ? fmt(c.allocatedAmount, c.currency) : <span className="text-muted-foreground">—</span>}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              {(() => {
                const uncertainCount = parsed.expenses.filter(e => e.uncertain).length;
                if (uncertainCount === 0) return null;
                return (
                  <Alert className="border-yellow-400/60 bg-yellow-50 dark:bg-yellow-950/30 py-2.5">
                    <AlertTriangle className="w-4 h-4 text-yellow-500" />
                    <AlertDescription className="text-xs text-yellow-800 dark:text-yellow-300">
                      <span className="font-semibold">{t.modalImport.uncertainRows(uncertainCount)}</span> {t.modalImport.uncertainNeedCheckPrefix} <AlertTriangle className="w-3 h-3 inline text-yellow-500 mx-0.5" /> {t.modalImport.uncertainNeedCheckSuffix}
                    </AlertDescription>
                  </Alert>
                );
              })()}
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {t.modalImport.expensesCount(parsed.expenses.length)}
              </p>
              <div className="rounded-lg border divide-y text-sm max-h-56 overflow-y-auto">
                {parsed.expenses.length === 0 ? (
                  <p className="text-center text-muted-foreground text-xs py-4">{t.modalImport.noExpenses}</p>
                ) : parsed.expenses.map((e, i) => (
                  <div
                    key={i}
                    className={`flex items-center gap-2 px-3 py-2 ${e.uncertain ? "bg-yellow-50/60 dark:bg-yellow-950/20" : ""}`}
                  >
                    <div className="flex-shrink-0 w-5 flex items-center justify-center">
                      {e.uncertain ? (
                        <span title={e.uncertaintyReason ?? t.modalImport.needsCheck}>
                          <AlertTriangle className="w-3.5 h-3.5 text-yellow-500" />
                        </span>
                      ) : null}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-xs font-medium">{e.description}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {e.expenseDate}
                        {e.uncertain && e.uncertaintyReason && (
                          <span className="ml-1 text-yellow-600 dark:text-yellow-400">· {e.uncertaintyReason}</span>
                        )}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0 space-y-0.5">
                      <p className="font-num text-xs font-semibold">{fmt(e.amountPaid, e.currency)}</p>
                      {e.isNoBill && <Badge variant="outline" className="text-[10px] px-1 py-0">No Bill</Badge>}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <Button variant="ghost" size="sm" onClick={() => { setParsed(null); setStep("upload"); }} className="flex-1">
                <X className="w-4 h-4 mr-1" /> {t.modalImport.reload}
              </Button>
              <Button size="sm" onClick={() => setStep("choose")} className="flex-1">
                {t.common.next} <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>
        )}

        {step === "choose" && parsed && (
          <div className="space-y-5 py-2">
            <p className="text-sm text-muted-foreground">
              {t.modalImport.choosePrompt}
            </p>

            <div className="space-y-3">
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border-2 cursor-pointer transition-colors
                  ${targetMode === "new" ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"}`}
              >
                <input
                  type="radio"
                  className="mt-0.5"
                  checked={targetMode === "new"}
                  onChange={() => setTargetMode("new")}
                />
                <div>
                  <p className="font-semibold text-sm">{t.modalImport.createNewTrip}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t.modalImport.createNewTripDesc(parsed.meta.tripName)}
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-3 rounded-xl border-2 cursor-pointer transition-colors
                  ${targetMode === "existing" ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"}`}
              >
                <input
                  type="radio"
                  className="mt-0.5"
                  checked={targetMode === "existing"}
                  onChange={() => setTargetMode("existing")}
                />
                <div className="flex-1">
                  <p className="font-semibold text-sm">{t.modalImport.addToExistingTrip}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t.modalImport.addToExistingTripDesc}
                  </p>
                  {targetMode === "existing" && (
                    <Select value={existingTripId} onValueChange={setExistingTripId}>
                      <SelectTrigger className="mt-2 h-8 text-xs">
                        <SelectValue placeholder={t.modalImport.selectTripPlaceholder} />
                      </SelectTrigger>
                      <SelectContent>
                        {(existingTrips as Trip[]).map(t => (
                          <SelectItem key={t.id} value={String(t.id)} className="text-xs">
                            {t.tripName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </label>
            </div>

            <Separator />

            <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
              <p>{t.modalImport.whatWillBeImported}</p>
              <ul className="pl-4 list-disc space-y-0.5">
                <li>{t.modalImport.summaryCategories(parsed.categories.length)}</li>
                <li>{t.modalImport.summaryExpenses(parsed.expenses.length)}</li>
                {parsed.expenses.filter(e => e.isNoBill).length > 0 && (
                  <li>{t.modalImport.summaryNoBill(parsed.expenses.filter(e => e.isNoBill).length)}</li>
                )}
                {parsed.expenses.filter(e => e.uncertain).length > 0 && (
                  <li className="text-yellow-600 dark:text-yellow-400 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 inline" />
                    {t.modalImport.summaryUncertain(parsed.expenses.filter(e => e.uncertain).length)}
                  </li>
                )}
              </ul>
            </div>

            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setStep("preview")} className="flex-1">
                {t.common.back}
              </Button>
              <Button
                size="sm"
                onClick={doImport}
                disabled={targetMode === "existing" && !existingTripId}
                className="flex-1"
              >
                {t.modalImport.importAction}
              </Button>
            </div>
          </div>
        )}

        {step === "importing" && (
          <div className="py-12 flex flex-col items-center gap-4 text-center">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <div>
              <p className="font-semibold text-sm">{t.modalImport.importing}</p>
              <p className="text-xs text-muted-foreground mt-1">{importProgress}</p>
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="py-12 flex flex-col items-center gap-3 text-center">
            <div className="w-14 h-14 rounded-full bg-green-500/10 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-green-500" />
            </div>
            <div>
              <p className="font-semibold text-sm">{t.modalImport.importDone}</p>
              <p className="text-xs text-muted-foreground mt-1">{t.modalImport.redirecting}</p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
