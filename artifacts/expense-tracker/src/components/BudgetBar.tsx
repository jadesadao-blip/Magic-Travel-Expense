import React from "react";

export function BudgetBar({
  actual,
  planned,
  size = "md",
  testId,
}: {
  actual: number;
  planned: number | null;
  size?: "sm" | "md";
  testId?: string;
}) {
  if (planned == null || planned <= 0) return null;
  const pct = Math.min((actual / planned) * 100, 100);
  const over = actual > planned;
  const h = size === "sm" ? "h-1.5" : "h-2";
  const barColor = over ? "bg-destructive" : pct >= 80 ? "bg-amber-500" : "bg-primary";
  return (
    <div
      className={`w-full rounded-full bg-muted ${h} overflow-hidden`}
      data-testid={testId ? `budget-bar-${testId}` : undefined}
    >
      <div
        className={`${h} rounded-full transition-all ${barColor}`}
        style={{ width: `${pct}%` }}
        data-testid={testId ? `budget-bar-fill-${testId}` : undefined}
      />
    </div>
  );
}
