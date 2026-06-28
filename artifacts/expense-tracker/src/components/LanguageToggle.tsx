import { Languages } from "lucide-react";
import { useI18n } from "@/i18n";

/**
 * Compact LO/EN switch. Shows the language the user would switch TO, so the
 * action reads clearly. Used in the desktop header and the mobile menu.
 */
export default function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, toggle } = useI18n();
  const nextLabel = lang === "lo" ? "EN" : "ລາວ";

  return (
    <button
      type="button"
      onClick={toggle}
      data-testid="language-toggle"
      aria-label="Toggle language"
      title="Toggle language"
      className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-full border border-border bg-card text-xs font-semibold text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors shrink-0 ${className}`}
    >
      <Languages className="w-4 h-4 shrink-0" />
      <span className="tabular-nums">{nextLabel}</span>
    </button>
  );
}
