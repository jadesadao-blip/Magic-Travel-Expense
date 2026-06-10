import { Trash2, Plus, GripVertical, Lock, PencilLine } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type BudgetCurrency } from "@workspace/api-client-react";
import { parseCurrencyInput, formatCurrencyBlur, emptySubItem } from "./currencyFormat";
import type { SubItem, CategoryBlock } from "./tripTypes";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";


const ROMAN = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX"];
function toRoman(n: number) { return ROMAN[n - 1] ?? String(n); }
function stripRomanPrefix(name: string) {
  return name.replace(/^\s*(I{1,3}|IV|VI{0,3}|IX|X{0,3})\s*[.)]\s*/i, "").trim();
}

export type { SubItem, CategoryBlock };

interface Props {
  block: CategoryBlock;
  blockIndex: number;
  categoryNames: string[];
  usedCategories: string[];
  availableCurrencies: string[];
  descriptionSuggestions: string[];
  personAutoMode?: boolean;
  onChange: (updated: CategoryBlock) => void;
  onRemove: () => void;
}

export default function BudgetCategoryBlock({
  block,
  blockIndex,
  categoryNames,
  usedCategories,
  availableCurrencies,
  descriptionSuggestions,
  personAutoMode = false,
  onChange,
  onRemove,
}: Props) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: block.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
    position: "relative",
  };

  const blockTotal = block.subItems.reduce((sum, item) => {
    const parsed = parseCurrencyInput(item.rawAmount);
    return sum + (isNaN(parsed) ? 0 : parsed);
  }, 0);

  const currencies = block.subItems.map((i) => i.currency);
  const allSameCurrency = currencies.every((c) => c === currencies[0]);
  const totalDisplay =
    allSameCurrency && block.subItems.length > 0
      ? `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(blockTotal)} ${currencies[0]}`
      : `${block.subItems.length} ລາຍການ`;

  const blockIsAutoManaged = block.subItems.some(
    (s) => s.autoCalc || s.managerException || s.autoPopulated,
  );

  function updateSubItem(subIdx: number, patch: Partial<SubItem>) {
    onChange({
      ...block,
      subItems: block.subItems.map((s, i) => (i === subIdx ? { ...s, ...patch } : s)),
    });
  }

  function addSubItem() {
    const lastCurrency = block.subItems[block.subItems.length - 1]?.currency ?? "LAK";
    onChange({
      ...block,
      subItems: [...block.subItems, { ...emptySubItem(), currency: lastCurrency }],
    });
  }

  function removeSubItem(subIdx: number) {
    onChange({
      ...block,
      subItems: block.subItems.filter((_, i) => i !== subIdx),
    });
  }

  const availableCategories = categoryNames.filter(
    (name) => name === block.categoryName || !usedCategories.includes(name),
  );

  return (
    <div ref={setNodeRef} style={style} className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Block Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 bg-muted/30 border-b border-border">
        <button
          type="button"
          className="cursor-grab active:cursor-grabbing touch-none shrink-0 rounded p-0.5 text-muted-foreground/50 hover:text-muted-foreground focus:outline-none"
          aria-label="ລາກເພື່ອຈັດລຳດັບ"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden">
          <span className="font-bold text-sm shrink-0 text-foreground">{toRoman(blockIndex + 1)}.</span>
          <Select
            value={block.categoryName}
            onValueChange={(v) => onChange({ ...block, categoryName: v })}
          >
            <SelectTrigger className="h-8 text-xs font-bold border-none bg-transparent shadow-none px-0 focus:ring-0 min-w-0">
              <SelectValue placeholder="ເລືອກໝວດໝູ່...">
                {block.categoryName
                  ? <span className="font-bold text-sm">{stripRomanPrefix(block.categoryName)}</span>
                  : <span className="text-muted-foreground font-normal">ເລືອກໝວດໝູ່...</span>
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {availableCategories.map((cat) => (
                <SelectItem key={cat} value={cat} className="text-xs">
                  {stripRomanPrefix(cat)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {blockIsAutoManaged && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-semibold shrink-0">
            AUTO
          </span>
        )}
        {allSameCurrency && blockTotal > 0 && (
          <span className="text-xs font-semibold text-primary shrink-0">{totalDisplay}</span>
        )}
        <button
          type="button"
          onClick={onRemove}
          className="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
          aria-label="ລຶບໝວດໝູ່"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Sub-items */}
      <div className="p-3 space-y-2">
        {/* Datalist for description suggestions (non-auto-managed blocks only) */}
        {!blockIsAutoManaged && descriptionSuggestions.length > 0 && (
          <datalist id={`desc-suggestions-${block.id}`}>
            {descriptionSuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        )}

        {block.subItems.map((item, subIdx) => {
          const isLocked = item.autoCalc === true && !item.managerException;
          const isManagerEditable = item.managerException === true;
          const isAutoPopulated = item.autoPopulated === true;
          const descReadOnly = isLocked || isManagerEditable || isAutoPopulated;
          const amountReadOnly = isLocked;

          return (
            <div
              key={item.id}
              className={`flex items-start gap-2 rounded-lg p-1.5 -mx-1.5 ${
                isManagerEditable ? "bg-amber-500/5 border border-amber-500/20" : ""
              } ${isLocked ? "bg-muted/30" : ""}`}
            >
              <span className="text-xs text-muted-foreground font-mono pt-2.5 shrink-0 w-7 text-right">
                {blockIndex + 1}.{subIdx + 1}
              </span>
              <div className="flex-1 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Input
                    placeholder="ລາຍລະອຽດ / ລາຍການຍ່ອຍ (ຖ້າມີ)"
                    value={item.description}
                    readOnly={descReadOnly}
                    list={!descReadOnly && !blockIsAutoManaged
                      ? `desc-suggestions-${block.id}`
                      : undefined}
                    onChange={(e) =>
                      !descReadOnly
                        ? updateSubItem(subIdx, { description: e.target.value })
                        : undefined
                    }
                    className={`h-8 text-sm ${descReadOnly ? "bg-muted/50 cursor-default select-none" : ""}`}
                  />
                  {isManagerEditable && (
                    <span
                      title="ຜູ້ຈັດການ — ສາມາດແກ້ໄຂຈຳນວນໄດ້"
                      className="shrink-0 flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 border border-amber-500/30 font-semibold whitespace-nowrap"
                    >
                      <PencilLine className="w-2.5 h-2.5" />
                      ຂໍ້ຍົກເວັ້ນ
                    </span>
                  )}
                  {isLocked && (
                    <Lock className="w-3 h-3 shrink-0 text-muted-foreground/60" />
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    inputMode="decimal"
                    placeholder="0.00"
                    value={item.rawAmount}
                    readOnly={amountReadOnly}
                    onChange={(e) => {
                      if (amountReadOnly) return;
                      const v = e.target.value.replace(/[^0-9.]/g, "");
                      const parts = v.split(".");
                      const intFormatted = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
                      const formatted = parts.length > 1 ? `${intFormatted}.${parts[1]}` : intFormatted;
                      updateSubItem(subIdx, { rawAmount: formatted });
                    }}
                    onBlur={(e) => {
                      if (amountReadOnly) return;
                      const formatted = formatCurrencyBlur(e.target.value);
                      updateSubItem(subIdx, { rawAmount: formatted });
                    }}
                    onFocus={(e) => {
                      if (amountReadOnly) return;
                      const raw = e.target.value.replace(/,/g, "");
                      updateSubItem(subIdx, {
                        rawAmount: raw === "0.00" || raw === "0" ? "" : raw,
                      });
                    }}
                    className={`h-8 text-sm flex-1 font-mono ${
                      amountReadOnly ? "bg-muted/50 cursor-default text-muted-foreground" : ""
                    } ${isManagerEditable ? "border-amber-500/40 focus-visible:ring-amber-500/30" : ""}`}
                  />
                  <Select
                    value={item.currency}
                    disabled={amountReadOnly}
                    onValueChange={(v) =>
                      !amountReadOnly ? updateSubItem(subIdx, { currency: v as BudgetCurrency }) : undefined
                    }
                  >
                    <SelectTrigger
                      className={`h-8 w-[4.5rem] shrink-0 text-xs font-semibold ${amountReadOnly ? "opacity-60" : ""}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCurrencies.map((c) => (
                        <SelectItem key={c} value={c} className="text-xs">
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {(personAutoMode
                ? block.subItems.length > 0
                : !isLocked && !isManagerEditable && !isAutoPopulated && block.subItems.length > 1
              ) && (
                <button
                  type="button"
                  onClick={() => removeSubItem(subIdx)}
                  className="mt-2 w-7 h-7 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                  aria-label="ລຶບລາຍການ"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {!blockIsAutoManaged && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addSubItem}
            className="w-full h-7 text-xs text-muted-foreground hover:text-primary border border-dashed border-border hover:border-primary/40 mt-1"
          >
            <Plus className="w-3 h-3 mr-1" />
            ເພີ່ມລາຍການຍ່ອຍ
          </Button>
        )}
      </div>
    </div>
  );
}
