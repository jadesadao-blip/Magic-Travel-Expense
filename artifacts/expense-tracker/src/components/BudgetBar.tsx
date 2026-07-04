import React from "react";

export function BudgetBar({
  actual,
  planned,
  size = "md",
  testId,
  leftLabel,
  rightLabel,
}: {
  actual: number;
  planned: number | null;
  size?: "sm" | "md";
  testId?: string;
  leftLabel?: React.ReactNode;
  rightLabel?: React.ReactNode;
}) {
  if (planned == null || planned <= 0) return null;
  const pct = Math.min((actual / planned) * 100, 100);
  const over = actual > planned;
  const h = size === "sm" ? "h-1.5" : "h-2";
  const barColor = over ? "bg-destructive" : pct >= 80 ? "bg-amber-500" : "bg-primary";
  const bar = (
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

  if (leftLabel == null && rightLabel == null) return bar;

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span
          className="text-muted-foreground"
          data-testid={testId ? `budget-bar-left-${testId}` : undefined}
        >
          {leftLabel}
        </span>
        <span
          className={`font-num tabular-nums text-right ${over ? "text-destructive font-medium" : "text-muted-foreground"}`}
          data-testid={testId ? `budget-bar-right-${testId}` : undefined}
        >
          {rightLabel}
        </span>
      </div>
      {bar}
    </div>
  );
}
