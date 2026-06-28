import React, { useState } from "react";
import { useLocation } from "wouter";
import { Plus, Minus, AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import type { Participant, EmployeeOption, EmployeeLevel } from "./tripTypes";
import { getOverseasRates } from "./allowanceMatrix";

type OverseasAllowanceRow = { id: number; country: string; level: number; mealRate: number };

function getOverseasMeal(rows: OverseasAllowanceRow[], dest: string, level: number): number | null {
  const row = rows.find(r => r.country === dest && r.level === level);
  if (row) return Number(row.mealRate);
  return getOverseasRates(dest, level)?.meal ?? null;
}

interface Props {
  participants: Participant[];
  onChange: (updated: Participant[]) => void;
  employees: EmployeeOption[];
  levels: EmployeeLevel[];
  isLoading: boolean;
  isAdmin?: boolean;
  destType?: "domestic" | "international";
  destination?: string;
  overseasAllowances?: OverseasAllowanceRow[];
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

const EXTERNAL_SENTINEL = "__external__";

interface RowProps {
  idx: number;
  p: Participant;
  employees: EmployeeOption[];
  levels: EmployeeLevel[];
  isLoading: boolean;
  isAdmin: boolean;
  destType: "domestic" | "international";
  destination: string;
  overseasAllowances: OverseasAllowanceRow[];
  onNavigate: () => void;
  onUpdate: (patch: Partial<Participant>) => void;
}

function ParticipantRow({ idx, p, employees, levels, isLoading, isAdmin, destType, destination, overseasAllowances, onNavigate, onUpdate }: RowProps) {
  const { t } = useI18n();
  const [guestName, setGuestName] = useState(p.isExternalGuest ? p.userName : "");

  const selectValue = p.isExternalGuest
    ? EXTERNAL_SENTINEL
    : p.userId !== null
    ? String(p.userId)
    : "";

  function handleSelectChange(value: string) {
    if (value === "") {
      onUpdate({ userId: null, userName: "", role: "", perDiemRate: 0, accommodationRate: 0, levelNumber: null, isExternalGuest: false });
      setGuestName("");
      return;
    }
    if (value === EXTERNAL_SENTINEL) {
      onUpdate({ userId: null, userName: guestName.trim(), role: "GUEST", perDiemRate: 0, accommodationRate: 0, levelNumber: null, isExternalGuest: true });
      return;
    }
    const emp = employees.find(e => String(e.id) === value);
    if (!emp) return;
    onUpdate({
      userId: emp.id,
      userName: emp.fullName,
      role: emp.role,
      perDiemRate: emp.perDiemRate,
      accommodationRate: emp.accommodationRate,
      levelNumber: emp.levelNumber,
      isExternalGuest: false,
      gender: emp.gender,
    });
    setGuestName("");
  }

  function handleGuestNameBlur() {
    onUpdate({ userName: guestName.trim() });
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
  const isGuest = p.isExternalGuest === true;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground font-mono shrink-0 w-5 text-right">
          {idx + 1}.
        </span>

        <select
          disabled={isLoading}
          value={selectValue}
          onChange={e => handleSelectChange(e.target.value)}
          data-testid={`participant-select-${idx}`}
          className="flex-1 text-sm bg-background border border-border rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
        >
          <option value="">{isLoading ? t.tripParticipant.loadingOption : t.tripParticipant.selectTraveler}</option>
          {employees.map(emp => (
            <option key={emp.id} value={String(emp.id)}>
              {emp.fullName}{emp.levelNumber !== null ? ` (L${emp.levelNumber})` : ""}
            </option>
          ))}
          <option disabled>──────────────</option>
          <option value={EXTERNAL_SENTINEL}>{t.tripParticipant.externalGuestOption}</option>
        </select>

        {noLevel && (
          isAdmin ? (
            <button
              type="button"
              title={t.tripParticipant.noLevelAdminTitle}
              onClick={onNavigate}
              className="shrink-0 hover:opacity-70 transition-opacity"
            >
              <AlertTriangle className="w-4 h-4 text-warning" />
            </button>
          ) : (
            <span title={t.tripParticipant.noLevelTitle}>
              <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
            </span>
          )
        )}
      </div>

      {isGuest && (
        <div className="ml-7 space-y-1.5">
          <input
            type="text"
            value={guestName}
            placeholder={t.tripParticipant.guestNamePlaceholder}
            autoComplete="off"
            onChange={e => setGuestName(e.target.value)}
            onBlur={handleGuestNameBlur}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleGuestNameBlur(); } }}
            className="w-full text-sm bg-background border border-border rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 font-semibold border border-sky-500/30">
              {t.tripParticipant.externalGuestBadge}
            </span>
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[10px] text-muted-foreground shrink-0">{t.tripParticipant.equivalentLevel}</span>
              <select
                value={p.levelNumber ?? ""}
                onChange={e => handleGuestLevelChange(Number(e.target.value))}
                className="text-xs bg-background border border-border rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">{t.tripParticipant.selectShort}</option>
                {levels.map(lvl => (
                  <option key={lvl.levelNumber} value={lvl.levelNumber}>
                    {t.tripParticipant.levelOption(lvl.levelNumber, lvl.levelName)}
                  </option>
                ))}
              </select>
            </div>
            {p.levelNumber !== null && p.perDiemRate > 0 && (
              <span className="text-[10px] text-muted-foreground w-full text-right">
                {t.tripParticipant.rateKip(p.perDiemRate.toLocaleString(), p.accommodationRate.toLocaleString())}
              </span>
            )}
          </div>
        </div>
      )}

      {p.userId !== null && !p.isExternalGuest && (
        <div className="ml-7 flex gap-2 items-center flex-wrap">
          {p.levelNumber !== null && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-semibold">
              {t.tripParticipant.levelBadge(p.levelNumber)}
            </span>
          )}
          {p.role === "PRESIDENT" && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 font-semibold border border-amber-500/30">
              {t.status.roles.PRESIDENT}
            </span>
          )}
          {(() => {
            if (destType === "international" && p.levelNumber !== null) {
              const meal = getOverseasMeal(overseasAllowances, destination, p.levelNumber);
              const hotel = getOverseasRates(destination, p.levelNumber)?.hotel ?? null;
              if (meal !== null) {
                return (
                  <span className="text-[10px] text-sky-400 ml-auto">
                    {t.tripParticipant.rateUsd(meal.toLocaleString(), hotel !== null ? hotel.toLocaleString() : null)}
                  </span>
                );
              }
            }
            return p.perDiemRate > 0 ? (
              <span className="text-[10px] text-muted-foreground ml-auto">
                {t.tripParticipant.rateKip(p.perDiemRate.toLocaleString(), p.accommodationRate.toLocaleString())}
              </span>
            ) : null;
          })()}
        </div>
      )}
    </div>
  );
}

export default function ParticipantSelector({ participants, onChange, employees, levels, isLoading, isAdmin, destType = "domestic", destination = "", overseasAllowances = [] }: Props) {
  const { t } = useI18n();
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
            <p className="text-sm font-bold">{t.tripParticipant.title}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{t.tripParticipant.subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCount(participants.length - 1)}
              disabled={participants.length === 0}
              data-testid="participant-remove"
              className="w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:bg-muted disabled:opacity-40 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-sm font-bold w-6 text-center" data-testid="participant-count">{participants.length}</span>
            <button
              type="button"
              onClick={() => setCount(participants.length + 1)}
              disabled={participants.length >= 20}
              data-testid="participant-add"
              className="w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:bg-muted disabled:opacity-40 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {participants.length === 0 && (
          <p className="text-xs text-muted-foreground text-center py-3">
            {t.tripParticipant.addHintPrefix} <strong>+</strong> {t.tripParticipant.addHintSuffix}
          </p>
        )}

        {participants.length > 0 && (
          <div className="space-y-3">
            {participants.map((p, idx) => (
              <ParticipantRow
                key={p.id}
                idx={idx}
                p={p}
                employees={employees}
                levels={levels}
                isLoading={isLoading}
                isAdmin={isAdmin ?? false}
                destType={destType}
                destination={destination}
                overseasAllowances={overseasAllowances}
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
