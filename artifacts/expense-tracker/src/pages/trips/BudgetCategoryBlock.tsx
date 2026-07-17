import React, { useRef, useState } from "react";
import { Trash2, Plus, GripVertical, Lock, PencilLine, BedDouble, User, Users, Paperclip, X, FileText } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type BudgetCurrency, useRequestUploadUrl } from "@workspace/api-client-react";
import { stripPerDiemNameMarkers } from "@workspace/perdiem-rules";
import { parseCurrencyInput, formatCurrencyDisplay, formatCurrencyBlur, emptySubItem } from "./currencyFormat";
import type { SubItem, CategoryBlock, Participant, CategoryAttachment } from "./tripTypes";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useI18n } from "@/i18n";
import { useToast } from "@/hooks/use-toast";

const ROMAN = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX"];
function toRoman(n: number) { return ROMAN[n - 1] ?? String(n); }
function stripRomanPrefix(name: string) {
  return name.replace(/^\s*(I{1,3}|IV|VI{0,3}|IX|X{0,3})\s*[.)]\s*/i, "").trim();
}

export type { SubItem, CategoryBlock };

export interface AccommodationProps {
  participants: Participant[];
  tripDays: number;
  isOverseas: boolean;
  destination: string;
}

interface Props {
  block: CategoryBlock;
  blockIndex: number;
  categoryNames: string[];
  usedCategories: string[];
  availableCurrencies: string[];
  descriptionSuggestions: string[];
  personAutoMode?: boolean;
  tripParticipants?: Participant[];
  perDiemNote?: { isOverseas: boolean; hasPresident: boolean };
  advanceCashNote?: boolean;
  isPreTripCategory?: boolean;
  accommodationProps?: AccommodationProps;
  onChange: (updated: CategoryBlock) => void;
  onRemove: () => void;
}

const MAX_CATEGORY_ATTACHMENTS = 5;
function isAllowedAttachment(file: File): boolean {
  const type = file.type.toLowerCase();
  return type.startsWith("image/") || type === "application/pdf";
}

function computeRoomAmount(room: SubItem, props: AccommodationProps): string {
  // Overseas accommodation is a manual per-room trip total entered by the
  // planner (in USD). Changing a room's occupants must never auto-fill or
  // overwrite that typed amount — preserve whatever is already there.
  if (props.isOverseas) return room.rawAmount;

  const occupants = (room.roomOccupantIds ?? [])
    .filter(id => id !== "")
    .map(id => props.participants.find(p => p.id === id))
    .filter((p): p is Participant => p !== undefined && p.userName.length > 0);

  if (occupants.length === 0) return "";

  const maxRate = Math.max(0, ...occupants.map(p => p.accommodationRate));

  return maxRate > 0 ? formatCurrencyDisplay(props.tripDays * maxRate) : "";
}

export default function BudgetCategoryBlock({
  block,
  blockIndex,
  categoryNames,
  usedCategories,
  availableCurrencies,
  descriptionSuggestions,
  personAutoMode = false,
  tripParticipants,
  perDiemNote,
  advanceCashNote = false,
  isPreTripCategory = false,
  accommodationProps,
  onChange,
  onRemove,
}: Props) {
  const { t } = useI18n();
  const { toast } = useToast();
  const requestUpload = useRequestUploadUrl();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const attachments = block.attachments ?? [];
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: block.id });

  async function handleAttachmentFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    const room = MAX_CATEGORY_ATTACHMENTS - attachments.length;
    if (room <= 0) return;
    const allowed = picked.filter(isAllowedAttachment);
    if (allowed.length < picked.length) {
      toast({ variant: "destructive", title: t.tripBudget.attachOnlyImagesPdf });
    }
    const toUpload = allowed.slice(0, room);
    if (toUpload.length === 0) return;

    setUploadingAttachment(true);
    const uploaded: CategoryAttachment[] = [];
    try {
      for (const file of toUpload) {
        const info = await requestUpload.mutateAsync({
          data: { name: file.name, size: file.size, contentType: file.type },
        });
        const putRes = await fetch(info.uploadURL, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!putRes.ok) throw new Error("upload failed");
        uploaded.push({ fileType: file.type, fileUrl: info.objectPath, fileName: file.name });
      }
      onChange({ ...block, attachments: [...attachments, ...uploaded] });
    } catch {
      toast({ variant: "destructive", title: t.tripBudget.attachUploadFailed });
    } finally {
      setUploadingAttachment(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removeAttachment(idx: number) {
    onChange({ ...block, attachments: attachments.filter((_, i) => i !== idx) });
  }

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
  const allSameCurrency = currencies.length > 0 && currencies.every((c) => c === currencies[0]);
  const totalDisplay =
    allSameCurrency && block.subItems.length > 0
      ? `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(blockTotal)} ${currencies[0]}`
      : t.tripBudget.itemCount(block.subItems.length);

  const [focusedDescIdx, setFocusedDescIdx] = useState<number | null>(null);

  const blockIsAutoManaged = !accommodationProps && block.subItems.some(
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
  // Legacy trips can carry a category name that is no longer in the master
  // list; keep it selectable so the edit form shows it instead of blank.
  if (block.categoryName && !availableCategories.includes(block.categoryName)) {
    availableCategories.unshift(block.categoryName);
  }

  // ─── Accommodation helpers ─────────────────────────────────────────────
  function isOccupantInOtherRoom(participantId: string, currentRoomIdx: number): boolean {
    if (!participantId) return false;
    return block.subItems.some((room, idx) =>
      idx !== currentRoomIdx && (room.roomOccupantIds ?? []).includes(participantId),
    );
  }

  function addRoom() {
    const currency: BudgetCurrency = accommodationProps?.isOverseas ? "USD" : "LAK";
    const newRoom: SubItem = {
      id: crypto.randomUUID(),
      description: "",
      rawAmount: "",
      currency,
      roomType: "single",
      roomOccupantIds: [],
    };
    onChange({ ...block, subItems: [...block.subItems, newRoom] });
  }

  function updateRoomType(roomIdx: number, roomType: "single" | "shared") {
    const room = block.subItems[roomIdx];
    const ids = roomType === "single"
      ? (room.roomOccupantIds ?? []).slice(0, 1)
      : [...(room.roomOccupantIds ?? [])];
    const updatedRoom: SubItem = { ...room, roomType, roomOccupantIds: ids };
    const rawAmount = accommodationProps ? computeRoomAmount(updatedRoom, accommodationProps) : room.rawAmount;
    const currency: BudgetCurrency = accommodationProps?.isOverseas ? "USD" : "LAK";
    onChange({
      ...block,
      subItems: block.subItems.map((s, i) => i === roomIdx ? { ...updatedRoom, rawAmount, currency } : s),
    });
  }

  function updateRoomOccupant(roomIdx: number, slot: 0 | 1, participantId: string) {
    const room = block.subItems[roomIdx];
    const ids = [...(room.roomOccupantIds ?? [])];
    ids[slot] = participantId;
    const updatedRoom: SubItem = { ...room, roomOccupantIds: ids };
    const rawAmount = accommodationProps ? computeRoomAmount(updatedRoom, accommodationProps) : room.rawAmount;
    const currency: BudgetCurrency = accommodationProps?.isOverseas ? "USD" : "LAK";
    onChange({
      ...block,
      subItems: block.subItems.map((s, i) => i === roomIdx ? { ...updatedRoom, rawAmount, currency } : s),
    });
  }

  return (
    <div ref={setNodeRef} style={style} className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Block Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 bg-muted/30 border-b border-border">
        <button
          type="button"
          className="cursor-grab active:cursor-grabbing touch-none shrink-0 rounded p-0.5 text-muted-foreground/50 hover:text-muted-foreground focus:outline-none"
          aria-label={t.tripBudget.dragToReorder}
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
            <SelectTrigger data-testid={`block-category-${blockIndex}`} className="h-8 text-xs font-bold border-none bg-transparent shadow-none px-0 focus:ring-0 min-w-0">
              <SelectValue placeholder={t.tripBudget.selectCategory}>
                {block.categoryName
                  ? <span className="font-bold text-sm">{stripRomanPrefix(block.categoryName)}</span>
                  : <span className="text-muted-foreground font-normal">{t.tripBudget.selectCategory}</span>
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
        {accommodationProps && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 border border-sky-500/20 font-semibold shrink-0 flex items-center gap-1">
            <BedDouble className="w-3 h-3" />
            {t.tripBudget.accommodation}
          </span>
        )}
        {allSameCurrency && blockTotal > 0 && (
          <span className="text-xs font-semibold text-primary shrink-0">{totalDisplay}</span>
        )}
        <button
          type="button"
          onClick={onRemove}
          className="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
          aria-label={t.tripBudget.deleteCategory}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── Pre-trip supporting documents (flight / accommodation / visa) ── */}
      {isPreTripCategory && (
        <div className="px-3 pt-2.5 pb-1 border-b border-border/60 bg-muted/10 space-y-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Paperclip className="w-3 h-3 text-muted-foreground shrink-0" />
            <span className="text-[11px] font-semibold text-foreground">{t.tripBudget.attachDocuments}</span>
            <span className="text-[10px] text-muted-foreground">{t.tripBudget.attachHint}</span>
          </div>
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((a, i) => (
                <span
                  key={`${a.fileUrl}-${i}`}
                  data-testid={`category-attachment-${blockIndex}-${i}`}
                  className="inline-flex items-center gap-1 max-w-[12rem] text-[11px] px-2 py-0.5 rounded-full border border-border bg-background text-foreground"
                >
                  <FileText className="w-3 h-3 shrink-0 text-muted-foreground" />
                  <span className="truncate">{a.fileName ?? a.fileUrl.split("/").pop()}</span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(i)}
                    aria-label={t.tripBudget.attachRemove}
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,application/pdf"
            className="hidden"
            data-testid={`category-attachment-input-${blockIndex}`}
            onChange={(e) => handleAttachmentFiles(e.target.files)}
          />
          {attachments.length < MAX_CATEGORY_ATTACHMENTS && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={uploadingAttachment}
              onClick={() => fileInputRef.current?.click()}
              className="h-7 text-[11px] text-primary hover:text-primary border border-dashed border-primary/40 hover:border-primary/60 hover:bg-primary/5"
            >
              <Paperclip className="w-3 h-3 mr-1" />
              {uploadingAttachment ? t.tripBudget.attachUploading : t.tripBudget.attachAdd}
            </Button>
          )}
        </div>
      )}

      {/* ── Accommodation room-pairing UI ── */}
      {accommodationProps ? (
        <div className="p-3 space-y-2">
          {block.subItems.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-2">
              {t.tripBudget.emptyRoomsPrefix} <strong>{t.tripBudget.addRoom}</strong> {t.tripBudget.emptyRoomsSuffix}
            </p>
          )}
          {block.subItems.map((room, roomIdx) => {
            const isShared = room.roomType === "shared";
            const occ0 = room.roomOccupantIds?.[0] ?? "";
            const occ1 = room.roomOccupantIds?.[1] ?? "";
            const availParticipants = accommodationProps.participants.filter(p => p.userName.length > 0);

            return (
              <div key={room.id} data-testid={`room-row-${roomIdx}`} data-room-id={room.id} className="rounded-lg border border-border bg-muted/10 p-2.5 space-y-2">
                {/* Room header */}
                <div className="flex items-center gap-2">
                  <BedDouble className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span className="text-xs font-bold text-foreground shrink-0">{t.tripBudget.roomLabel(roomIdx + 1)}</span>
                  <div className="flex gap-1 ml-auto">
                    <button
                      type="button"
                      onClick={() => updateRoomType(roomIdx, "single")}
                      className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-all ${
                        !isShared
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      <User className="w-3 h-3" />
                      {t.tripBudget.single}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateRoomType(roomIdx, "shared")}
                      className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-all ${
                        isShared
                          ? "bg-primary text-primary-foreground border-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      <Users className="w-3 h-3" />
                      {t.tripBudget.shared}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSubItem(roomIdx)}
                    className="w-6 h-6 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                {/* Occupant selectors */}
                <div className="space-y-1.5">
                  <select
                    value={occ0}
                    onChange={(e) => updateRoomOccupant(roomIdx, 0, e.target.value)}
                    className="w-full text-sm bg-background border border-border rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    <option value="">{t.tripBudget.selectRoomOccupant}</option>
                    {availParticipants.map(p => (
                      <option
                        key={p.id}
                        value={p.id}
                        disabled={isOccupantInOtherRoom(p.id, roomIdx) || (isShared && p.id === occ1)}
                      >
                        {p.userName}
                        {p.levelNumber ? t.tripBudget.levelSuffix(p.levelNumber) : ""}
                      </option>
                    ))}
                  </select>

                  {isShared && (
                    <select
                      value={occ1}
                      onChange={(e) => updateRoomOccupant(roomIdx, 1, e.target.value)}
                      className="w-full text-sm bg-background border border-border rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      <option value="">{t.tripBudget.selectRoommate}</option>
                      {availParticipants.map(p => (
                        <option
                          key={p.id}
                          value={p.id}
                          disabled={isOccupantInOtherRoom(p.id, roomIdx) || p.id === occ0}
                        >
                          {p.userName}
                          {p.levelNumber ? t.tripBudget.levelSuffix(p.levelNumber) : ""}
                        </option>
                      ))}
                    </select>
                  )}

                  {isShared && occ0 && occ1 && (
                    <p className="text-[10px] text-muted-foreground text-right">
                      {t.tripBudget.budgetFormula(accommodationProps.tripDays)}
                    </p>
                  )}
                </div>

                {/* Amount + currency */}
                <div className="flex gap-2">
                  <Input
                    inputMode="decimal"
                    placeholder="0.00"
                    data-testid={`room-amount-${roomIdx}`}
                    value={room.rawAmount}
                    onChange={(e) => {
                      const v = e.target.value.replace(/[^0-9.]/g, "");
                      const parts = v.split(".");
                      const intF = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
                      updateSubItem(roomIdx, { rawAmount: parts.length > 1 ? `${intF}.${parts[1]}` : intF });
                    }}
                    onBlur={(e) => updateSubItem(roomIdx, { rawAmount: formatCurrencyBlur(e.target.value) })}
                    onFocus={(e) => {
                      const raw = e.target.value.replace(/,/g, "");
                      updateSubItem(roomIdx, { rawAmount: raw === "0.00" || raw === "0" ? "" : raw });
                    }}
                    className="h-8 text-sm flex-1 font-mono"
                  />
                  <Select
                    value={room.currency}
                    onValueChange={(v) => updateSubItem(roomIdx, { currency: v as BudgetCurrency })}
                  >
                    <SelectTrigger className="h-8 w-[4.5rem] shrink-0 text-xs font-semibold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCurrencies.map((c) => (
                        <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            );
          })}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addRoom}
            className="w-full h-8 text-xs text-sky-600 hover:text-sky-700 border border-dashed border-sky-400/40 hover:border-sky-500/60 hover:bg-sky-500/5 mt-1"
          >
            <BedDouble className="w-3.5 h-3.5 mr-1.5" />
            {t.tripBudget.addRoom}
          </Button>
        </div>
      ) : (
        /* ── Standard sub-items UI ── */
        <div className="p-3 space-y-2">
          {advanceCashNote && (
            <p className="text-xs text-muted-foreground">
              {t.tripBudget.advanceCashNote}
            </p>
          )}

          {perDiemNote?.isOverseas && perDiemNote.hasPresident && (
            <div className="flex items-start gap-2 rounded-md border border-yellow-600/40 bg-yellow-500/10 px-2.5 py-2 text-xs text-yellow-700 dark:text-yellow-400">
              <span className="shrink-0 mt-0.5">⚠</span>
              <span>
                {t.tripBudget.presidentNotePrefix}<strong>{t.tripBudget.presidentNoteRole}</strong>{t.tripBudget.presidentNoteMid}<strong>{t.tripBudget.presidentNoteWomen}</strong> = <strong>{t.tripBudget.presidentNotePercent}</strong>{t.tripBudget.presidentNoteSuffix}
              </span>
            </div>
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
                data-testid={`subitem-row-${subIdx}`}
                data-row-id={item.id}
                className={`flex items-start gap-2 rounded-lg p-1.5 -mx-1.5 ${
                  isManagerEditable ? "bg-amber-500/5 border border-amber-500/20" : ""
                } ${isLocked ? "bg-muted/30" : ""}`}
              >
                <span className="text-xs text-muted-foreground font-mono pt-2.5 shrink-0 w-7 text-right">
                  {blockIndex + 1}.{subIdx + 1}
                </span>
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    {/* Bug 5: participant dropdown for auto-populated person rows */}
                    {isAutoPopulated && tripParticipants && tripParticipants.length > 0 ? (
                      <select
                        value={tripParticipants.find(p => p.userName === stripPerDiemNameMarkers(item.description))?.id ?? ""}
                        onChange={(e) => {
                          const p = tripParticipants.find(pt => pt.id === e.target.value);
                          if (p) updateSubItem(subIdx, { description: p.userName });
                        }}
                        className="flex-1 h-8 text-sm bg-background border border-border rounded-md px-2 focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">{t.tripBudget.selectTraveler}</option>
                        {tripParticipants.filter(p => p.userName.trim()).map(p => (
                          <option key={p.id} value={p.id}>
                            {p.userName}{p.levelNumber ? ` (L${p.levelNumber})` : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                    <Input
                      placeholder={t.tripBudget.descriptionPlaceholder}
                      value={item.description}
                      readOnly={descReadOnly}
                      onChange={(e) =>
                        !descReadOnly ? updateSubItem(subIdx, { description: e.target.value }) : undefined
                      }
                      onFocus={() => !descReadOnly && setFocusedDescIdx(subIdx)}
                      onBlur={() => setTimeout(() => setFocusedDescIdx(null), 150)}
                      className={`h-8 text-sm ${descReadOnly ? "bg-muted/50 cursor-default select-none" : ""}`}
                    />
                    )}
                    {isManagerEditable && (
                      <span
                        title={t.tripBudget.presidentEditableTitle}
                        className="shrink-0 flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 border border-amber-500/30 font-semibold whitespace-nowrap"
                      >
                        <PencilLine className="w-2.5 h-2.5" />
                        {t.tripBudget.exception}
                      </span>
                    )}
                    {isLocked && <Lock className="w-3 h-3 shrink-0 text-muted-foreground/60" />}
                  </div>
                  {focusedDescIdx === subIdx && !descReadOnly && !blockIsAutoManaged && descriptionSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {descriptionSuggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            updateSubItem(subIdx, { description: s });
                            setFocusedDescIdx(null);
                          }}
                          className="text-xs px-2 py-0.5 rounded-full border border-border bg-muted hover:bg-primary/10 hover:border-primary/40 hover:text-primary transition-colors whitespace-nowrap"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Input
                      inputMode="decimal"
                      placeholder="0.00"
                      data-testid={`subitem-amount-${subIdx}`}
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
                        updateSubItem(subIdx, { rawAmount: formatCurrencyBlur(e.target.value) });
                      }}
                      onFocus={(e) => {
                        if (amountReadOnly) return;
                        const raw = e.target.value.replace(/,/g, "");
                        updateSubItem(subIdx, { rawAmount: raw === "0.00" || raw === "0" ? "" : raw });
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
                          <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {item.reducedByPresident && (
                    <p className="text-[10px] text-amber-600 font-medium mt-0.5">
                      {t.tripBudget.reducedByPresidentNote}
                    </p>
                  )}
                </div>
                {(personAutoMode
                  ? block.subItems.length > 0
                  : !isLocked && !isManagerEditable && !isAutoPopulated && block.subItems.length > 1
                ) && (
                  <button
                    type="button"
                    onClick={() => removeSubItem(subIdx)}
                    className="mt-2 w-7 h-7 shrink-0 flex items-center justify-center rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                    aria-label={t.tripBudget.deleteItem}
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
              {t.tripBudget.addSubItem}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
