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
        toast({ title: "ບັນທຶກສຳເລັດ", description: "ປ່ຽນໝວດໝູ່ແລ້ວ." });
        onOpenChange(false);
      },
      onError: (err: unknown) => {
        const msg =
          (err as { data?: { error?: string } })?.data?.error ||
          "ບໍ່ສາມາດບັນທຶກໄດ້.";
        toast({ variant: "destructive", title: "ຜິດພາດ", description: msg });
      },
    },
  });

  const deleteExpense = useDeleteExpense({
    mutation: {
      onSuccess: () => {
        invalidateAll();
        toast({ title: "ລຶບສຳເລັດ", description: "ລຶບລາຍຈ່າຍແລ້ວ." });
        setDeleteConfirmOpen(false);
        onOpenChange(false);
      },
      onError: (err: unknown) => {
        const msg =
          (err as { data?: { error?: string } })?.data?.error ||
          "ບໍ່ສາມາດລຶບໄດ້.";
        toast({ variant: "destructive", title: "ຜິດພາດ", description: msg });
      },
    },
  });

  function handleSave() {
    if (!expense) return;
    if (!categoryId) {
      toast({ variant: "destructive", title: "ກະລຸນາເລືອກໝວດໝູ່" });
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
            <DialogTitle>ປ່ຽນໝວດໝູ່</DialogTitle>
          </DialogHeader>

          {expense && (
            <div className="space-y-4">
              <div className="rounded-xl bg-muted p-3 text-sm">
                <div className="font-medium">{expense.description}</div>
              </div>

              <div className="space-y-2">
                <Label>ໝວດໝູ່</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger data-testid="select-reassign-category">
                    <SelectValue placeholder="ເລືອກໝວດໝູ່" />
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
              {updateExpense.isPending ? "ກຳລັງບັນທຶກ..." : "ບັນທຶກ"}
            </Button>
            <Button
              variant="destructive"
              className="w-full h-11"
              onClick={() => setDeleteConfirmOpen(true)}
              disabled={isBusy}
              data-testid="button-delete-expense"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              ລຶບລາຍຈ່າຍນີ້
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ຢືນຢັນການລຶບ</AlertDialogTitle>
            <AlertDialogDescription>
              ທ່ານຕ້ອງການລຶບລາຍຈ່າຍ{" "}
              <span className="font-semibold text-foreground">
                &ldquo;{expense?.description}&rdquo;
              </span>{" "}
              ແທ້ບໍ? ການກະທຳນີ້ບໍ່ສາມາດຍົກເລີກໄດ້.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleteExpense.isPending}
              data-testid="button-delete-cancel"
            >
              ຍົກເລີກ
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={deleteExpense.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-delete-confirm"
            >
              {deleteExpense.isPending ? "ກຳລັງລຶບ..." : "ລຶບ"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
