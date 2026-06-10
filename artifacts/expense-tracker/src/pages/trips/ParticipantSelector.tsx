import React from "react";
import { useLocation } from "wouter";
import { Plus, Minus, AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { Participant, EmployeeOption } from "./tripTypes";

interface Props {
  participants: Participant[];
  onChange: (updated: Participant[]) => void;
  employees: EmployeeOption[];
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
    roomType: "single",
  };
}

export default function ParticipantSelector({ participants, onChange, employees, isLoading, isAdmin }: Props) {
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

  function handleEmployeeSelect(idx: number, rawValue: string) {
    const empId = rawValue === "" ? null : Number(rawValue);
    const emp = employees.find((e) => e.id === empId);
    if (!emp) {
      updateParticipant(idx, { userId: null, userName: "", role: "", perDiemRate: 0, accommodationRate: 0 });
      return;
    }
    updateParticipant(idx, {
      userId: emp.id,
      userName: emp.fullName,
      role: emp.role,
      perDiemRate: emp.perDiemRate,
      accommodationRate: emp.accommodationRate,
    });
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-bold">ຜູ້ເດີນທາງ</p>
            <p className="text-xs text-muted-foreground mt-0.5">ເລືອກພະນັກງານທີ່ຮ່ວມເດີນທາງ</p>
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
            {participants.map((p, idx) => {
              const noLevel = p.userId !== null && p.perDiemRate === 0 && p.accommodationRate === 0;
              return (
                <div key={p.id} className="flex items-start gap-2">
                  <span className="text-xs text-muted-foreground font-mono pt-2.5 shrink-0 w-5 text-right">
                    {idx + 1}.
                  </span>
                  <div className="flex-1 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <select
                        value={p.userId !== null ? String(p.userId) : ""}
                        onChange={(e) => handleEmployeeSelect(idx, e.target.value)}
                        disabled={isLoading}
                        className="flex-1 text-sm bg-background border border-border rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
                      >
                        <option value="">— ເລືອກພະນັກງານ —</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={String(emp.id)}>
                            {emp.employeeCode ? `${emp.employeeCode} – ` : ""}{emp.fullName}
                          </option>
                        ))}
                      </select>
                      {noLevel && (
                        isAdmin ? (
                          <button
                            type="button"
                            title="ພະນັກງານຍັງບໍ່ມີລະດັບ — ກົດເພື່ອໄປຕັ້ງລະດັບ"
                            onClick={() => setLocation("/admin/users")}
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
                    {p.userId !== null && (
                      <div className="flex gap-1.5 items-center">
                        <span className="text-[10px] text-muted-foreground shrink-0">ຫ້ອງ:</span>
                        <button
                          type="button"
                          onClick={() => updateParticipant(idx, { roomType: "single" })}
                          className={`text-xs px-2.5 py-1 rounded-full border transition-all ${
                            p.roomType === "single"
                              ? "bg-primary text-primary-foreground border-primary"
                              : "border-border text-muted-foreground hover:border-primary/40"
                          }`}
                        >
                          ຫ້ອງດ່ຽວ
                        </button>
                        <button
                          type="button"
                          onClick={() => updateParticipant(idx, { roomType: "shared" })}
                          className={`text-xs px-2.5 py-1 rounded-full border transition-all ${
                            p.roomType === "shared"
                              ? "bg-primary text-primary-foreground border-primary"
                              : "border-border text-muted-foreground hover:border-primary/40"
                          }`}
                        >
                          ຫ້ອງລວມ
                        </button>
                        {p.role === "MANAGER" && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 font-semibold border border-amber-500/30">
                            ຜູ້ຈັດການ
                          </span>
                        )}
                        {p.perDiemRate > 0 && (
                          <span className="text-[10px] text-muted-foreground ml-auto">
                            ກິນ {p.perDiemRate.toLocaleString()} / ທີ່ພັກ{" "}
                            {(p.roomType === "shared" ? p.accommodationRate * 0.5 : p.accommodationRate).toLocaleString()} ₭/ວັນ
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
