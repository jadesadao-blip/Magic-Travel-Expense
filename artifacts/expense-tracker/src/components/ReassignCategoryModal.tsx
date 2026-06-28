import React, { useState } from "react";
import {
  useUpdateExpense,
  useDeleteExpense,
  getGetTripQueryKey,
  getGetTripTimelineQueryKey,
  getGetDashboardQueryKey,
  getGetTripSummaryQueryKey,
  type TripDetail,
  type Expense,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useI18n } from "@/i18n";
import { Trash2 } from "lucide-react";

interface Props {
  trip: TripDetail;
  expense: Expense | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ReassignCategoryModal({
  trip,
  expense,
  open,
  onOpenChange,
}: Props) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useI18n();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const validCategoryIds = new Set(trip.categories?.map((c) => c.id) ?? []);
  const currentIsValid =
    expense?.categoryId != null && validCategoryIds.has(expense.categoryId);
  const initialCategoryId = currentIsValid ? String(expense!.categoryId) : "";

  const [categoryId, setCategoryId] = useState<string>(initialCategoryId);
  const [lastExpenseId, setLastExpenseId] = useState<number | null>(
    expense?.id ?? null,
  );

  // Reset the selection whenever a different expense is opened, without an
  // effect (React-recommended "adjust state during render" pattern).
  if (expense && expense.id !== lastExpenseId) {
    setLastExpenseId(expense.id);
    setCategoryId(initialCategoryId);
  }

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(trip.id) });
    queryClient.invalidateQueries({
      queryKey: getGetTripTimelineQueryKey(trip.id),
    });
    queryClient.invalidateQueries({
      queryKey: getGetTripSummaryQueryKey(trip.id),
    });
    queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
  }

  const updateExpense = useUpdateExpense({
    mutation: {
      onSuccess: () => {
        invalidateAll();
        toast({
          title: t.common.savedTitle,
          description: t.modalMisc.reassignSuccessDesc,
        });
        onOpenChange(false);
      },
      onError: (err: unknown) => {
        const msg =
          (err as { data?: { error?: string } })?.data?.error ||
          t.modalMisc.saveFailedDesc;
        toast({
          variant: "destructive",
          title: t.common.errorTitle,
          description: msg,
        });
      },
    },
  });

  const deleteExpense = useDeleteExpense({
    mutation: {
      onSuccess: () => {
        invalidateAll();
        toast({
          title: t.modalMisc.deleteSuccessTitle,
          description: t.modalMisc.deleteSuccessDesc,
        });
        setDeleteConfirmOpen(false);
        onOpenChange(false);
      },
      onError: (err: unknown) => {
        const msg =
          (err as { data?: { error?: string } })?.data?.error ||
          t.modalMisc.deleteFailedDesc;
        toast({
          variant: "destructive",
          title: t.common.errorTitle,
          description: msg,
        });
      },
    },
  });

  function handleSave() {
    if (!expense) return;
    if (!categoryId) {
      toast({
        variant: "destructive",
        title: t.modalMisc.selectCategoryRequired,
      });
      return;
    }
    updateExpense.mutate({
      expenseId: expense.id,
      data: { categoryId: Number(categoryId) },
    });
  }

  function handleDeleteConfirm() {
    if (!expense) return;
    deleteExpense.mutate({ expenseId: expense.id });
  }

  const isBusy = updateExpense.isPending || deleteExpense.isPending;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t.modalMisc.reassignTitle}</DialogTitle>
          </DialogHeader>

          {expense && (
            <div className="space-y-4">
              <div className="rounded-xl bg-muted p-3 text-sm">
                <div className="font-medium">{expense.description}</div>
              </div>

              <div className="space-y-2">
                <Label>{t.modalMisc.categoryLabel}</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger data-testid="select-reassign-category">
                    <SelectValue
                      placeholder={t.modalMisc.selectCategoryPlaceholder}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {trip.categories?.map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.categoryName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button
              className="w-full h-11"
              onClick={handleSave}
              disabled={isBusy}
              data-testid="button-save-reassign"
            >
              {updateExpense.isPending
                ? t.modalMisc.savingEllipsis
                : t.common.save}
            </Button>
            <Button
              variant="destructive"
              className="w-full h-11"
              onClick={() => setDeleteConfirmOpen(true)}
              disabled={isBusy}
              data-testid="button-delete-expense"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              {t.modalMisc.deleteThisExpense}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t.modalMisc.confirmDeleteTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t.modalMisc.deleteConfirmBefore}{" "}
              <span className="font-semibold text-foreground">
                &ldquo;{expense?.description}&rdquo;
              </span>
              {t.modalMisc.deleteConfirmAfter}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleteExpense.isPending}
              data-testid="button-delete-cancel"
            >
              {t.common.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={deleteExpense.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-delete-confirm"
            >
              {deleteExpense.isPending
                ? t.modalMisc.deletingEllipsis
                : t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
