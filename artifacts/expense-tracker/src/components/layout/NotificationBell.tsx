import React, { useState } from "react";
import { Bell, CheckCircle, XCircle, Clock, Banknote, Info, Plane, AlarmClock } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { customFetch } from "@workspace/api-client-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useI18n, type Strings } from "@/i18n";

type Notification = {
  id: number;
  tripId: number | null;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
};

type NotifListResponse = {
  notifications: Notification[];
  unreadCount: number;
  total: number;
};

type UnreadResponse = {
  unreadCount: number;
};

function timeAgo(dateStr: string, t: Strings): string {
  const n = t.cards.notifications;
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return n.justNow;
  if (mins < 60) return n.minutesAgo(mins);
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return n.hoursAgo(hrs);
  return n.daysAgo(Math.floor(hrs / 24));
}

function NotifIcon({ type }: { type: string }) {
  switch (type) {
    case "TRIP_APPROVED":
      return <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />;
    case "TRIP_REJECTED":
      return <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />;
    case "TRIP_SUBMITTED":
      return <Clock className="w-4 h-4 text-warning shrink-0 mt-0.5" />;
    case "TRIP_CLEARED":
      return <Banknote className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />;
    case "TRIP_START":
      return <Plane className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />;
    case "TRIP_END":
      return <AlarmClock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />;
    default:
      return <Info className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />;
  }
}

interface NotificationBellProps {
  variant?: "topbar" | "circle";
}

export default function NotificationBell({ variant = "topbar" }: NotificationBellProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();

  const { data: unreadData } = useQuery<UnreadResponse>({
    queryKey: ["notifications", "unreadCount"],
    queryFn: () => customFetch<UnreadResponse>("/api/notifications?is_read=false&limit=1"),
    refetchInterval: 30_000,
  });
  const unreadCount = unreadData?.unreadCount ?? 0;

  const { data: listData, isLoading } = useQuery<NotifListResponse>({
    queryKey: ["notifications", "list"],
    queryFn: () => customFetch<NotifListResponse>("/api/notifications?limit=20"),
    enabled: open,
    staleTime: 0,
  });
  const notifications = listData?.notifications ?? [];

  async function handleMarkAllRead() {
    await customFetch("/api/notifications/read-all", { method: "PATCH" });
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  }

  async function handleNotificationClick(n: Notification) {
    setOpen(false);
    if (!n.isRead) {
      try {
        await customFetch(`/api/notifications/${n.id}/read`, { method: "PATCH" });
        queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } catch {
        // Marking read is best-effort; still navigate so the click feels responsive.
      }
    }
    if (n.tripId != null) {
      navigate(`/trips/${n.tripId}`);
    }
  }

  const btnCls =
    variant === "circle"
      ? "relative flex items-center justify-center w-9 h-9 rounded-full border border-border bg-card hover:bg-muted text-muted-foreground transition-colors"
      : "relative flex items-center justify-center w-8 h-8 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors";

  const iconCls = variant === "circle" ? "w-4 h-4" : "h-4 w-4";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={btnCls}
          aria-label={t.cards.notifications.ariaLabel}
          data-testid="notification-bell"
        >
          <Bell className={iconCls} />
          {unreadCount > 0 && (
            <span
              data-testid="notification-unread-badge"
              className="absolute top-1 right-1 w-2 h-2 rounded-full bg-destructive"
            />
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={8} className="w-80 p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <span className="font-semibold text-sm">{t.cards.notifications.title}</span>
          {unreadCount > 0 && (
            <span className="text-xs text-muted-foreground">{t.cards.notifications.unreadCount(unreadCount)}</span>
          )}
        </div>

        <div className="max-h-80 overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground text-sm">
              {t.cards.loading}
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-muted-foreground">
              <Bell className="w-8 h-8 opacity-30" />
              <span className="text-sm">{t.cards.notifications.empty}</span>
            </div>
          ) : (
            <ul>
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={`border-b border-border last:border-0 ${
                    !n.isRead ? "bg-primary/5" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleNotificationClick(n)}
                    disabled={n.tripId == null}
                    data-testid={`notification-item-${n.id}`}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                      n.tripId != null ? "hover:bg-accent cursor-pointer" : "cursor-default"
                    }`}
                  >
                  <NotifIcon type={n.type} />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs leading-snug ${
                        !n.isRead ? "font-semibold text-foreground" : "text-foreground/80"
                      }`}
                    >
                      {n.title}
                    </p>
                    {n.message && (
                      <p className="text-[11px] text-muted-foreground leading-snug mt-0.5 line-clamp-2">
                        {n.message}
                      </p>
                    )}
                    <p className="text-[10px] text-muted-foreground/60 mt-1">
                      {timeAgo(n.createdAt, t)}
                    </p>
                  </div>
                  {!n.isRead && (
                    <div className="w-2 h-2 rounded-full bg-primary shrink-0 mt-1.5" />
                  )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {unreadCount > 0 && (
          <div className="border-t border-border p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-xs h-8 text-muted-foreground hover:text-foreground"
              onClick={handleMarkAllRead}
            >
              {t.cards.notifications.markAllRead}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
