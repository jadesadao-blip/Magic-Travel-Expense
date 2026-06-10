import React, { useState, useRef, useEffect } from "react";
import { useLocation } from "wouter";
import { Plus, Minus, AlertTriangle, X, UserPlus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { Participant, EmployeeOption, EmployeeLevel } from "./tripTypes";

interface Props {
  participants: Participant[];
  onChange: (updated: Participant[]) => void;
  employees: EmployeeOption[];
  levels: EmployeeLevel[];
  isLoading: boolean;
  isAdmin?: boolean;
}

function emptyParticipant(): Participant {
  return {
    id: crypto.randomUUID(),
    userId: null,
    userName: "",
    role: "",
    perDiemRate: 0,
    accommodationRate: 0,
    levelNumber: null,
    isExternalGuest: false,
  };
}

// ── Combobox row ───────────────────────────────────────────────────────────
interface RowProps {
  idx: number;
  p: Participant;
  employees: EmployeeOption[];
  levels: EmployeeLevel[];
  isLoading: boolean;
  isAdmin: boolean;
  onNavigate: () => void;
  onUpdate: (patch: Partial<Participant>) => void;
}

function ParticipantRow({ idx, p, employees, levels, isLoading, isAdmin, onNavigate, onUpdate }: RowProps) {
  const [inputValue, setInputValue] = useState(p.userName);
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Keep input in sync when external changes push a new userName
  useEffect(() => {
    setInputValue(p.userName);
  }, [p.userName]);

  const filtered = inputValue.trim().length === 0
    ? employees
    : employees.filter(e =>
        e.fullName.toLowerCase().includes(inputValue.toLowerCase()) ||
        (e.employeeCode ?? "").toLowerCase().includes(inputValue.toLowerCase())
      );

  function selectEmployee(emp: EmployeeOption) {
    onUpdate({
      userId: emp.id,
      userName: emp.fullName,
      role: emp.role,
      perDiemRate: emp.perDiemRate,
      accommodationRate: emp.accommodationRate,
      levelNumber: emp.levelNumber,
      isExternalGuest: false,
    });
    setInputValue(emp.fullName);
    setIsOpen(false);
  }

  function commitFreeText(value: string) {
    const trimmed = value.trim();
    if (trimmed === "") {
      // Clear the slot
      onUpdate({ userId: null, userName: "", role: "", perDiemRate: 0, accommodationRate: 0, levelNumber: null, isExternalGuest: false });
      return;
    }
    // Check if it exactly matches a known employee
    const match = employees.find(e => e.fullName.toLowerCase() === trimmed.toLowerCase());
    if (match) {
      selectEmployee(match);
      return;
    }
    // External guest
    onUpdate({ userId: null, userName: trimmed, role: "GUEST", perDiemRate: 0, accommodationRate: 0, levelNumber: null, isExternalGuest: true });
  }

  function handleBlur(e: React.FocusEvent) {
    // Don't close if focus moves within the container
    if (containerRef.current?.contains(e.relatedTarget as Node)) return;
    setIsOpen(false);
    commitFreeText(inputValue);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      setIsOpen(false);
      commitFreeText(inputValue);
      inputRef.current?.blur();
    }
    if (e.key === "Escape") {
      setIsOpen(false);
      setInputValue(p.userName);
      inputRef.current?.blur();
    }
    if (e.key === "ArrowDown" && filtered.length > 0) {
      e.preventDefault();
      setIsOpen(true);
    }
  }

  function handleClear() {
    onUpdate({ userId: null, userName: "", role: "", perDiemRate: 0, accommodationRate: 0, levelNumber: null, isExternalGuest: false });
    setInputValue("");
    setIsOpen(false);
    inputRef.current?.focus();
  }

  function handleGuestLevelChange(levelNumber: number) {
    const lvl = levels.find(l => l.levelNumber === levelNumber);
    onUpdate({
      levelNumber,
      perDiemRate: lvl?.perDiemRate ?? 0,
      accommodationRate: lvl?.accommodationRate ?? 0,
    });
  }

  const noLevel = p.userId !== null && !p.isExternalGuest && p.perDiemRate === 0 && p.accommodationRate === 0;
  const isGuest = p.isExternalGuest === true && p.userName !== "";
  const hasValue = p.userName !== "";

  return (
    <div key={p.id} className="flex items-start gap-2">
      <span className="text-xs text-muted-foreground font-mono pt-2.5 shrink-0 w-5 text-right">
        {idx + 1}.
      </span>
      <div className="flex-1 space-y-1.5">
        {/* Combobox */}
        <div ref={containerRef} className="relative" onBlur={handleBlur}>
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                placeholder={isLoading ? "ກຳລັງໂຫຼດ…" : "ເລືອກ ຫຼື ພິມຊື່ແຂກ…"}
                disabled={isLoading}
                autoComplete="off"
                spellCheck={false}
                className="w-full text-sm bg-background border border-border rounded px-2 py-1.5 pr-6 focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                onChange={e => {
                  setInputValue(e.target.value);
                  setIsOpen(true);
                }}
                onFocus={() => setIsOpen(true)}
                onKeyDown={handleKeyDown}
              />
              {hasValue && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={handleClear}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            {noLevel && (
              isAdmin ? (
                <button
                  type="button"
                  title="ພະນັກງານຍັງບໍ່ມີລະດັບ — ກົດເພື່ອໄປຕັ້ງລະດັບ"
                  onClick={onNavigate}
                  className="shrink-0 hover:opacity-70 transition-opacity"
                >
                  <AlertTriangle className="w-4 h-4 text-warning" />
                </button>
              ) : (
                <span title="ພະນັກງານຍັງບໍ່ມີລະດັບ — ອັດຕາຈະເປັນ 0">
                  <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
                </span>
              )
            )}
          </div>

          {/* Dropdown */}
          {isOpen && (
            <div
              className="absolute z-50 left-0 right-0 top-full mt-0.5 bg-popover border border-border rounded shadow-lg max-h-52 overflow-y-auto"
              onMouseDown={e => e.preventDefault()}
            >
              {filtered.length === 0 && inputValue.trim().length > 0 ? (
                <div className="px-3 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>ກົດ Enter ເພື່ອເພີ່ມ <strong>"{inputValue.trim()}"</strong> ເປັນແຂກພາຍນອກ</span>
                </div>
              ) : filtered.length === 0 ? (
                <div className="px-3 py-2.5 text-xs text-muted-foreground">ບໍ່ພົບຂໍ້ມູນ</div>
              ) : (
                filtered.map(emp => (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => selectEmployee(emp)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-muted transition-colors flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      {emp.employeeCode ? (
                        <span className="text-muted-foreground text-xs mr-1">{emp.employeeCode}</span>
                      ) : null}
                      {emp.fullName}
                    </span>
                    {emp.levelNumber !== null && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-semibold shrink-0">
                        L{emp.levelNumber}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* DB-user badges */}
        {p.userId !== null && !p.isExternalGuest && (
          <div className="flex gap-2 items-center flex-wrap">
            {p.levelNumber !== null && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-semibold">
                ລະດັບ {p.levelNumber}
              </span>
            )}
            {p.role === "MANAGER" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 font-semibold border border-amber-500/30">
                ປະທານ
              </span>
            )}
            {p.perDiemRate > 0 && (
              <span className="text-[10px] text-muted-foreground ml-auto">
                ກິນ {p.perDiemRate.toLocaleString()} / ທີ່ພັກ {p.accommodationRate.toLocaleString()} ₭/ວັນ
              </span>
            )}
          </div>
        )}

        {/* External guest equivalent-level selector */}
        {isGuest && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 font-semibold border border-sky-500/30">
              ແຂກພາຍນອກ
            </span>
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[10px] text-muted-foreground shrink-0">ທຽບເທົ່າ Level:</span>
              <select
                value={p.levelNumber ?? ""}
                onChange={e => handleGuestLevelChange(Number(e.target.value))}
                className="text-xs bg-background border border-border rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">— ເລືອກ —</option>
                {levels.map(lvl => (
                  <option key={lvl.levelNumber} value={lvl.levelNumber}>
                    Level {lvl.levelNumber} — {lvl.levelName}
                  </option>
                ))}
              </select>
            </div>
            {p.levelNumber !== null && p.perDiemRate > 0 && (
              <span className="text-[10px] text-muted-foreground w-full text-right">
                ກິນ {p.perDiemRate.toLocaleString()} / ທີ່ພັກ {p.accommodationRate.toLocaleString()} ₭/ວັນ
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main selector ──────────────────────────────────────────────────────────
export default function ParticipantSelector({ participants, onChange, employees, levels, isLoading, isAdmin }: Props) {
  const [, setLocation] = useLocation();

  function setCount(n: number) {
    const count = Math.max(0, Math.min(20, n));
    if (count > participants.length) {
      onChange([...participants, ...Array.from({ length: count - participants.length }, emptyParticipant)]);
    } else {
      onChange(participants.slice(0, count));
    }
  }

  function updateParticipant(idx: number, patch: Partial<Participant>) {
    onChange(participants.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-bold">ຜູ້ເດີນທາງ</p>
            <p className="text-xs text-muted-foreground mt-0.5">ເລືອກພະນັກງານ ຫຼື ພິມຊື່ແຂກພາຍນອກ</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCount(participants.length - 1)}
              disabled={participants.length === 0}
              className="w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:bg-muted disabled:opacity-40 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-sm font-bold w-6 text-center">{participants.length}</span>
            <button
              type="button"
              onClick={() => setCount(participants.length + 1)}
              disabled={participants.length >= 20}
              className="w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:bg-muted disabled:opacity-40 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {participants.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-3">
            ກົດ <strong>+</strong> ເພື່ອເພີ່ມຜູ້ເດີນທາງ (ເສີມ — ໃຊ້ສຳລັບຄຳນວນງົບອັດຕໂນມັດ)
          </p>
        )}

        {participants.length > 0 && (
          <div className="space-y-2">
            {participants.map((p, idx) => (
              <ParticipantRow
                key={p.id}
                idx={idx}
                p={p}
                employees={employees}
                levels={levels}
                isLoading={isLoading}
                isAdmin={isAdmin ?? false}
                onNavigate={() => setLocation("/admin/users")}
                onUpdate={patch => updateParticipant(idx, patch)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
