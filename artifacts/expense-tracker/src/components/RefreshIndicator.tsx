import { Loader2 } from "lucide-react";
import { useI18n } from "@/i18n";

interface RefreshIndicatorProps {
  isFetching: boolean;
  secondsAgo: number;
}

export function RefreshIndicator({ isFetching, secondsAgo }: RefreshIndicatorProps) {
  const { t } = useI18n();
  if (isFetching) {
    return <Loader2 className="w-3 h-3 text-muted-foreground/60 animate-spin" />;
  }
  if (secondsAgo > 0) {
    return (
      <span className="text-[10px] text-muted-foreground/50 tabular-nums">
        {secondsAgo < 5 ? t.common.justNow : `${secondsAgo}s ago`}
      </span>
    );
  }
  return null;
}
