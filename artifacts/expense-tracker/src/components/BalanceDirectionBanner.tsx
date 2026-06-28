import React from "react";
import { useI18n } from "@/i18n";

interface BalanceDirectionBannerProps {
  netBalance: number;
}

/**
 * Displays the balance direction badge inside the summary-submit dialog.
 *
 * Direction rules:
 *   netBalance > 0  → RETURN   (surplus — employee must return money)
 *   netBalance < 0  → REIMBURSE (shortfall — company must reimburse)
 *   netBalance === 0 → SETTLED  (no badge rendered)
 *
 * The formatted absolute-value amount is NOT rendered here; this component
 * is responsible only for the direction label and badge.
 */
export function BalanceDirectionBanner({ netBalance }: BalanceDirectionBannerProps) {
  const { t } = useI18n();
  const direction =
    netBalance > 0 ? "RETURN" : netBalance < 0 ? "REIMBURSE" : "SETTLED";

  const colorClass =
    direction === "RETURN"
      ? "text-emerald-600 dark:text-emerald-400"
      : direction === "REIMBURSE"
      ? "text-destructive"
      : "text-muted-foreground";

  const borderBgClass =
    direction === "RETURN"
      ? "border-emerald-500/30 bg-emerald-500/5"
      : direction === "REIMBURSE"
      ? "border-destructive/30 bg-destructive/5"
      : "border-border/30 bg-muted/10";

  const badgeBgClass =
    direction === "RETURN"
      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
      : direction === "REIMBURSE"
      ? "bg-destructive/15 text-destructive"
      : "bg-muted text-muted-foreground";

  const label =
    direction === "RETURN"
      ? t.cards.balanceBanner.surplus
      : direction === "REIMBURSE"
      ? t.cards.balanceBanner.shortfall
      : t.cards.balanceBanner.even;

  const formatted = new Intl.NumberFormat("en-LA", {
    style: "currency",
    currency: "LAK",
    maximumFractionDigits: 0,
  })
    .format(Math.abs(netBalance))
    .replace("LAK", "₭");

  return (
    <div
      data-testid="balance-direction-row"
      className={`flex items-center justify-between rounded-lg border px-3.5 py-2.5 ${borderBgClass}`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`text-sm font-semibold ${colorClass}`}>{label}</span>
        {direction !== "SETTLED" && (
          <span
            data-testid="banner-direction"
            data-direction={direction}
            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${badgeBgClass}`}
          >
            {direction}
          </span>
        )}
      </div>
      <span className={`text-sm font-num font-extrabold tabular-nums ${colorClass}`}>
        {formatted}
      </span>
    </div>
  );
}
