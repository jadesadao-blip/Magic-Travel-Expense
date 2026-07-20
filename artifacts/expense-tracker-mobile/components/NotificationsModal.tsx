import React from "react";
import { Modal, View, Text, Pressable, FlatList, ActivityIndicator, StyleSheet } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { customFetch } from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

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

export function useUnreadNotificationsCount() {
  const { data } = useQuery<UnreadResponse>({
    queryKey: ["notifications", "unreadCount"],
    queryFn: () => customFetch<UnreadResponse>("/api/notifications?is_read=false&limit=1"),
    refetchInterval: 30_000,
  });
  return data?.unreadCount ?? 0;
}

// Keyed off the palette rather than fixed hexes so the icons stay legible in
// both schemes. TRIP_START had no semantic equivalent for its indigo, so it
// takes the brand accent ink — it is the one "your trip is happening" nudge.
const NOTIF_ICONS = (
  colors: ReturnType<typeof useColors>,
): Record<string, { name: React.ComponentProps<typeof Feather>["name"]; color: string }> => ({
  TRIP_APPROVED: { name: "check-circle", color: colors.success },
  TRIP_REJECTED: { name: "x-circle", color: colors.destructive },
  TRIP_SUBMITTED: { name: "clock", color: colors.warning },
  TRIP_CLEARED: { name: "credit-card", color: colors.info },
  TRIP_START: { name: "send", color: colors.primaryText },
  TRIP_END: { name: "bell", color: colors.warning },
});

export default function NotificationsModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const n = t.notifications;

  const unreadCount = useUnreadNotificationsCount();

  const { data: listData, isLoading } = useQuery<NotifListResponse>({
    queryKey: ["notifications", "list"],
    queryFn: () => customFetch<NotifListResponse>("/api/notifications?limit=20"),
    enabled: visible,
    staleTime: 0,
  });
  const items = listData?.notifications ?? [];

  function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60_000);
    if (mins < 1) return n.justNow;
    if (mins < 60) return n.minutesAgo(mins);
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return n.hoursAgo(hrs);
    return n.daysAgo(Math.floor(hrs / 24));
  }

  async function handleMarkAllRead() {
    try {
      await customFetch("/api/notifications/read-all", { method: "PATCH" });
    } finally {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    }
  }

  async function handlePress(item: Notification) {
    onClose();
    if (!item.isRead) {
      try {
        await customFetch(`/api/notifications/${item.id}/read`, { method: "PATCH" });
        queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } catch {
        // best-effort; still navigate
      }
    }
    if (item.tripId != null) {
      router.push(`/(home)/trip/${item.tripId}` as never);
    }
  }

  const s = makeStyles(colors);

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose}>
        <Pressable style={s.card} onPress={(e) => e.stopPropagation()}>
          <View style={s.header}>
            <Text style={s.headerTitle}>{n.title}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              {unreadCount > 0 && <Text style={s.unreadLabel}>{n.unreadCount(unreadCount)}</Text>}
              <Pressable testID="notifications-close" onPress={onClose} hitSlop={8}>
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
          </View>

          {isLoading ? (
            <View style={s.emptyWrap}>
              <ActivityIndicator color={colors.primaryText} />
              <Text style={s.emptyText}>{n.loading}</Text>
            </View>
          ) : items.length === 0 ? (
            <View style={s.emptyWrap}>
              <Feather name="bell" size={32} color={colors.mutedForeground} style={{ opacity: 0.4 }} />
              <Text style={s.emptyText}>{n.empty}</Text>
            </View>
          ) : (
            <FlatList showsVerticalScrollIndicator={false}
              data={items}
              keyExtractor={(item) => String(item.id)}
              style={{ maxHeight: 420 }}
              renderItem={({ item }) => {
                const icon = NOTIF_ICONS(colors)[item.type] ?? { name: "info" as const, color: colors.mutedForeground };
                return (
                  <Pressable
                    testID={`notification-item-${item.id}`}
                    onPress={() => handlePress(item)}
                    disabled={item.tripId == null && item.isRead}
                    style={({ pressed }) => [
                      s.row,
                      !item.isRead && { backgroundColor: colors.primarySoft },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <Feather name={icon.name} size={16} color={icon.color} style={{ marginTop: 2 }} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[s.rowTitle, !item.isRead && { fontFamily: "NotoSansLao_700Bold" }]}
                        numberOfLines={2}
                      >
                        {item.title}
                      </Text>
                      {item.message ? (
                        <Text style={s.rowMessage} numberOfLines={2}>
                          {item.message}
                        </Text>
                      ) : null}
                      <Text style={s.rowTime}>{timeAgo(item.createdAt)}</Text>
                    </View>
                    {!item.isRead && <View style={s.unreadDot} />}
                  </Pressable>
                );
              }}
            />
          )}

          {unreadCount > 0 && (
            <Pressable
              testID="notifications-mark-all-read"
              style={({ pressed }) => [s.markAllBtn, pressed && { opacity: 0.8 }]}
              onPress={handleMarkAllRead}
            >
              <Text style={s.markAllText}>{n.markAllRead}</Text>
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: "flex-start",
      alignItems: "center",
      paddingTop: 90,
      paddingHorizontal: 16,
    },
    card: {
      width: "100%",
      maxWidth: 420,
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerTitle: {
      fontSize: 15,
      fontFamily: "NotoSansLao_700Bold",
      color: colors.foreground,
    },
    unreadLabel: {
      fontSize: 11,
      fontFamily: "NotoSansLao_400Regular",
      color: colors.mutedForeground,
    },
    emptyWrap: {
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 40,
      gap: 8,
    },
    emptyText: {
      fontSize: 13,
      fontFamily: "NotoSansLao_400Regular",
      color: colors.mutedForeground,
    },
    row: {
      flexDirection: "row",
      gap: 10,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    rowTitle: {
      fontSize: 13,
      fontFamily: "NotoSansLao_400Regular",
      color: colors.foreground,
    },
    rowMessage: {
      fontSize: 11,
      fontFamily: "NotoSansLao_400Regular",
      color: colors.mutedForeground,
      marginTop: 2,
    },
    rowTime: {
      fontSize: 10,
      fontFamily: "NotoSansLao_400Regular",
      color: colors.mutedForeground,
      opacity: 0.7,
      marginTop: 4,
    },
    unreadDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
      marginTop: 6,
    },
    markAllBtn: {
      paddingVertical: 10,
      alignItems: "center",
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    markAllText: {
      fontSize: 12,
      fontFamily: "NotoSansLao_700Bold",
      color: colors.primaryText,
    },
  });
}
