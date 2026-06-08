import React, { useState, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import {
  useCreateTrip,
  useListMasterCategories,
  getListTripsQueryKey,
  getGetDashboardQueryKey,
  getGetCurrentUserQueryKey,
  ExchangeRate,
  TripInputStatus,
  type CurrentUser,
} from "@workspace/api-client-react";
import {
  BUDGET_CURRENCIES,
  EXCHANGE_RATE_CURRENCIES,
  type BudgetCurrency,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { Plus, Trash2, ArrowLeft } from "lucide-react";

const TRIP_PREFILL_KEY = "trip_prefill";

const FALLBACK_RATES: ExchangeRate[] = [
  { currency: "USD", rate: 22000 },
  { currency: "CNY", rate: 3000 },
  { currency: "VND", rate: 1 },
];

interface BudgetRow {
  categoryName: string;
  subItem: string;
  allocatedAmount: number;
  currency: BudgetCurrency;
}

function emptyRow(): BudgetRow {
  return { categoryName: "", subItem: "", allocatedAmount: 0, currency: "LAK" };
}

export default function TripNew() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const cachedUser = queryClient.getQueryData<CurrentUser>(getGetCurrentUserQueryKey());

  const { data: masterCats, isLoading: catsLoading } = useListMasterCategories();
  const categoryNames = useMemo(() => masterCats?.map((c) => c.name) ?? [], [masterCats]);

  const createMutation = useCreateTrip({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListTripsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
        sessionStorage.removeItem(TRIP_PREFILL_KEY);
        toast({ title: "ສ້າງສຳເລັດ", description: "ລາຍການໃໝ່ຖືກສ້າງແລ້ວ." });
        setLocation(`/trips/${data.id}`);
      },
      onError: () => {
        toast({ variant: "destructive", title: "ຜິດພາດ", description: "ບໍ່ສາມາດສ້າງໄດ້." });
      },
    },
  });

  const [tripName, setTripName] = useState("");
  const [destination, setDestination] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [endDate, setEndDate] = useState(new Date().toISOString().split("T")[0]);
  const [baseCurrency, setBaseCurrency] = useState("LAK");
  const [rows, setRows] = useState<BudgetRow[]>([emptyRow()]);
  const [exchangeRates, setExchangeRates] = useState<ExchangeRate[]>(() => {
    const saved = (cachedUser as unknown as Record<string, unknown>)?.defaultExchangeRates;
    if (Array.isArray(saved) && saved.length > 0) return saved as ExchangeRate[];
    return FALLBACK_RATES;
  });
  const [prefillBanner, setPrefillBanner] = useState("");
  const [prefillApplied, setPrefillApplied] = useState(false);

  useEffect(() => {
    if (catsLoading || prefillApplied) return;
    const raw = sessionStorage.getItem(TRIP_PREFILL_KEY);
    if (!raw) { setPrefillApplied(true); return; }
    try {
      const data = JSON.parse(raw);
      if (data.suggestedName) setTripName(data.suggestedName);
      if (data.baseCurrency) setBaseCurrency(data.baseCurrency);
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        setRows(data.categories.map((c: Partial<BudgetRow>) => ({
          categoryName: c.categoryName && categoryNames.includes(c.categoryName)
            ? c.categoryName
            : (categoryNames[0] ?? ""),
          subItem: c.subItem ?? "",
          allocatedAmount: c.allocatedAmount ?? 0,
          currency: (BUDGET_CURRENCIES as readonly string[]).includes(c.currency ?? "")
            ? c.currency as BudgetCurrency
            : "LAK",
        })));
      }
      if (data.source === "template") setPrefillBanner(`ໃຊ້ແມ່ແບບ: ${data.templateName}`);
      if (data.source === "upload") setPrefillBanner("ດຶງຂໍ້ມູນຈາກໄຟລ໌ສຳເລັດ");
    } catch {
      // invalid sessionStorage JSON — ignore
    }
    setPrefillApplied(true);
  }, [catsLoading, categoryNames, prefillApplied]);

  function updateRow(idx: number, patch: Partial<BudgetRow>) {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => [...prev, { ...emptyRow(), categoryName: categoryNames[0] ?? "" }]);
  }

  function removeRow(idx: number) {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tripName.trim()) {
      toast({ variant: "destructive", title: "ກະລຸນາປ້ອນຊື່ການເດີນທາງ" });
      return;
    }
    if (exchangeRates.some((r) => !r.currency || !(r.rate > 0))) {
      toast({
        variant: "destructive",
        title: "ອັດຕາແລກປ່ຽນບໍ່ຖືກຕ້ອງ",
        description: "ກະລຸນາໃສ່ອັດຕາທີ່ຫຼາຍກວ່າ 0 ຫຼື ລຶບແຖວທີ່ບໍ່ໃຊ້.",
      });
      return;
    }

    const validRows = rows.filter((r) => r.categoryName && (r.allocatedAmount > 0 || r.subItem.trim() !== ""));

    createMutation.mutate({
      data: {
        tripName: tripName.trim(),
        destination: destination.trim(),
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        baseCurrency,
        status: "ACTIVE" as TripInputStatus,
        categories: validRows.map((r) => ({
          categoryName: r.categoryName,
          subItem: r.subItem.trim() || undefined,
          allocatedAmount: r.allocatedAmount,
          currency: r.currency,
        })),
        exchangeRates,
      },
    });
  };

  return (
    <div className="space-y-5 pb-24 animate-in fade-in slide-in-from-bottom-4 duration-400">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setLocation("/trips")}
          className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-xl font-bold">ສ້າງການເດີນທາງ</h1>
      </div>

      {prefillBanner && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-primary/10 border border-primary/20 text-sm text-primary font-medium">
          <span className="text-base">✓</span>
          {prefillBanner}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Trip Info */}
        <Card>
          <CardContent className="p-4 space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">ຊື່ການເດີນທາງ *</Label>
              <Input
                value={tripName}
                onChange={(e) => setTripName(e.target.value)}
                placeholder="ເຊັ່ນ: ໄປວຽກຫຼວງພະບາງ"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">ສະຖານທີ່ປາຍທາງ</Label>
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="ເຊັ່ນ: ຫຼວງພະບາງ"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">ວັນທີເລີ່ມ</Label>
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">ວັນທີສິ້ນສຸດ</Label>
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Budget Lines */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <div>
                <p className="text-sm font-bold">ລາຍການງົບປະມານ</p>
                <p className="text-xs text-muted-foreground mt-0.5">ໝວດໝູ່ + ລາຍລະອຽດ + ຈຳນວນເງິນ</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={addRow}
                className="shrink-0"
                disabled={catsLoading || categoryNames.length === 0}
              >
                <Plus className="w-4 h-4 mr-1" />
                ເພີ່ມ
              </Button>
            </div>

            {catsLoading && (
              <p className="text-xs text-muted-foreground text-center py-2">ກຳລັງໂຫຼດໝວດໝູ່...</p>
            )}

            {!catsLoading && categoryNames.length === 0 && (
              <p className="text-xs text-amber-500 text-center py-2">
                ຍັງບໍ່ມີໝວດໝູ່ — Admin ຕ້ອງເພີ່ມໝວດໝູ່ກ່ອນ
              </p>
            )}

            {rows.length === 0 && !catsLoading && (
              <p className="text-xs text-muted-foreground text-center py-4">
                ກົດ "ເພີ່ມ" ເພື່ອເພີ່ມລາຍການງົບ
              </p>
            )}

            <div className="space-y-3">
              {rows.map((row, idx) => (
                <div key={idx} className="rounded-xl border border-border bg-card/50 p-3 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <Select
                        value={row.categoryName}
                        onValueChange={(v) => updateRow(idx, { categoryName: v })}
                      >
                        <SelectTrigger className="h-9 text-xs font-semibold">
                          <SelectValue placeholder="ເລືອກໝວດໝູ່..." />
                        </SelectTrigger>
                        <SelectContent>
                          {categoryNames.map((cat) => (
                            <SelectItem key={cat} value={cat} className="text-xs">
                              {cat}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <Input
                    placeholder="ລາຍລະອຽດ / ລາຍການຍ່ອຍ (ຖ້າມີ)"
                    value={row.subItem}
                    onChange={(e) => updateRow(idx, { subItem: e.target.value })}
                    className="h-9 text-sm"
                  />

                  <div className="flex gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      placeholder="ຈຳນວນ"
                      value={row.allocatedAmount || ""}
                      onChange={(e) => updateRow(idx, { allocatedAmount: Number(e.target.value) })}
                      className="h-9 text-sm flex-1"
                    />
                    <Select
                      value={row.currency}
                      onValueChange={(v) => updateRow(idx, { currency: v as BudgetCurrency })}
                    >
                      <SelectTrigger className="h-9 w-24 shrink-0 text-xs font-semibold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {BUDGET_CURRENCIES.map((c) => (
                          <SelectItem key={c} value={c} className="text-xs">
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Exchange Rates */}
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <div>
                <p className="text-sm font-bold">ອັດຕາແລກປ່ຽນ</p>
                <p className="text-xs text-muted-foreground mt-0.5">1 ໜ່ວຍ = ເທົ່າໃດກີບ (₭)</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="button-add-rate"
                onClick={() => setExchangeRates([...exchangeRates, { currency: "USD", rate: 0 }])}
                className="shrink-0"
              >
                <Plus className="w-4 h-4 mr-1" />
                ເພີ່ມ
              </Button>
            </div>

            {exchangeRates.length === 0 && (
              <p className="text-xs text-muted-foreground">
                ບໍ່ມີອັດຕາແລກປ່ຽນ. ກົດ "ເພີ່ມ" ເພື່ອຮອງຮັບສະກຸນເງິນຕ່າງປະເທດ.
              </p>
            )}

            {exchangeRates.map((rate, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <Select
                  value={rate.currency}
                  onValueChange={(v) => {
                    const next = [...exchangeRates];
                    next[idx] = { ...next[idx], currency: v };
                    setExchangeRates(next);
                  }}
                >
                  <SelectTrigger className="w-24" data-testid={`select-rate-currency-${idx}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXCHANGE_RATE_CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="ອັດຕາ (ກີບ)"
                  value={rate.rate || ""}
                  data-testid={`input-rate-value-${idx}`}
                  onChange={(e) => {
                    const next = [...exchangeRates];
                    next[idx] = { ...next[idx], rate: Number(e.target.value) };
                    setExchangeRates(next);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setExchangeRates(exchangeRates.filter((_, i) => i !== idx))}
                  className="w-8 h-8 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Button
          type="submit"
          className="w-full h-12 text-base font-bold"
          disabled={createMutation.isPending}
        >
          {createMutation.isPending ? "ກຳລັງສ້າງ..." : "ບັນທຶກການເດີນທາງ"}
        </Button>
      </form>
    </div>
  );
}
