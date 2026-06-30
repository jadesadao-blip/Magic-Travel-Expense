import {
  useListExternalTrips,
  useDeleteTrip,
  getListExternalTripsQueryKey,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useClerk } from "@clerk/expo";
import { useRouter } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showConfirm } from "@/utils/alert";
import { useColors } from "@/hooks/useColors";
import { parseLocalDate } from "@/utils/date";
import { useI18n } from "@/i18n";
import { getDestinationEmoji } from "@/constants/destinations";
import { useQueryClient } from "@tanstack/react-query";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en-US")}`;
}

function fmtForeignAmount(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function fmtDate(d: string): string {
  const date = parseLocalDate(d);
  if (isNaN(date.getTime())) return d;
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function ExternalTripsList() {
  const colors = useColors();
  const t = useI18n().t.external;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { signOut } = useClerk();
  const s = makeStyles(colors);
  const qc = useQueryClient();

  const { data: trips, isLoading, isError, refetch } = useListExternalTrips();
  const { mutateAsync: deleteTrip } = useDeleteTrip();

  function handleSignOut() {
    showConfirm(t.signOut, t.signOutMessage, () => signOut(), {
      confirmText: t.signOutConfirm,
      cancelText: t.cancel,
      destructive: true,
    });
  }

  function handleLongPress(tripId: number, tripName: string) {
    if (Platform.OS === "web") {
      if (globalThis.confirm(`${t.deleteTripConfirmTitle}\n\n${t.deleteTripConfirmDesc(tripName)}`)) {
        performDelete(tripId, tripName);
      }
      return;
    }
    Alert.alert(
      t.deleteTripConfirmTitle,
      t.deleteTripConfirmDesc(tripName),
      [
        { text: t.cancel, style: "cancel" },
        {
          text: t.deleteTripLabel,
          style: "destructive",
          onPress: () => performDelete(tripId, tripName),
        },
      ],
    );
  }

  async function performDelete(tripId: number, _tripName: string) {
    try {
      await deleteTrip({ tripId });
      await qc.invalidateQueries({ queryKey: getListExternalTripsQueryKey() });
      if (Platform.OS === "web") {
        globalThis.alert(t.deleteTripSuccess);
      } else {
        Alert.alert(t.deleteTripSuccess);
      }
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const msg = status === 403 || status === 400
        ? t.deleteTripStatusError
        : t.deleteTripError;
      if (Platform.OS === "web") {
        globalThis.alert(msg);
      } else {
        Alert.alert(msg);
      }
    }
  }

  return (
    <View style={[s.container, { paddingTop: insets.top + 12 }]}>
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t.listTitle}</Text>
          <Text style={s.subtitle}>{t.listSubtitle}</Text>
        </View>
        <Pressable
          style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.7 }]}
          onPress={handleSignOut}
          hitSlop={8}
          testID="external-sign-out"
        >
          <Feather name="log-out" size={18} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {isLoading ? (
        <View style={s.center} testID="external-loading">
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : isError && (!trips || trips.length === 0) ? (
        <View style={s.center} testID="external-error">
          <View style={s.emptyIcon}>
            <Feather name="alert-triangle" size={28} color={colors.mutedForeground} />
          </View>
          <Text style={s.emptyTitle}>{t.loadFailedTitle}</Text>
          <Text style={s.emptySubtitle}>{t.loadFailedMessage}</Text>
          <Pressable
            style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
            onPress={() => refetch()}
            testID="external-retry"
          >
            <Feather name="refresh-cw" size={16} color={colors.primaryForeground} />
            <Text style={s.primaryBtnText}>{t.retry}</Text>
          </Pressable>
        </View>
      ) : !trips || trips.length === 0 ? (
        <View style={s.center}>
          <View style={s.emptyIcon}>
            <Feather name="map" size={28} color={colors.mutedForeground} />
          </View>
          <Text style={s.emptyTitle}>{t.emptyTitle}</Text>
          <Text style={s.emptySubtitle}>{t.emptySubtitle}</Text>
          <Pressable
            style={({ pressed }) => [s.primaryBtn, pressed && { opacity: 0.85 }]}
            onPress={() => router.push("/(home)/external/new" as never)}
            testID="external-empty-new-trip"
          >
            <Feather name="plus" size={16} color={colors.primaryForeground} />
            <Text style={s.primaryBtnText}>{t.createTrip}</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={trips}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 100 }}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [s.card, pressed && { opacity: 0.9 }]}
              onPress={() => router.push(`/(home)/external/${item.id}` as never)}
              onLongPress={item.isOwner ? () => handleLongPress(item.id, item.tripName) : undefined}
              delayLongPress={500}
              testID={`external-trip-card-${item.id}`}
            >
              <View style={s.cardHeader}>
                <Text style={[s.cardTitle, { flex: 1 }]} numberOfLines={1}>
                  {item.tripName}
                </Text>
                {item.isOwner && (
                  <View style={s.ownerBadge}>
                    <Feather name="user" size={10} color={colors.mutedForeground} />
                  </View>
                )}
              </View>
              {item.destination ? (
                <View style={s.metaRow}>
                  <Feather name="map-pin" size={13} color={colors.mutedForeground} />
                  <Text style={s.metaText}>
                    {getDestinationEmoji(item.destination)
                      ? `${getDestinationEmoji(item.destination)} ${item.destination}`
                      : item.destination}
                  </Text>
                </View>
              ) : null}
              <View style={s.metaRow}>
                <Feather name="calendar" size={13} color={colors.mutedForeground} />
                <Text style={s.metaText}>
                  {fmtDate(item.startDate)} – {fmtDate(item.endDate)}
                </Text>
              </View>
              <View style={s.statsRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.statLabel}>{t.planned}</Text>
                  <Text style={s.statValue}>{fmtLak(item.plannedTotal)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.statLabel}>{t.actualCount(item.expenseCount)}</Text>
                  <Text style={s.statValue}>{fmtLak(item.actualTotalLak)}</Text>
                </View>
              </View>
              {item.currencyTotals.filter((c) => c.currency !== "LAK").length > 0 && (
                <View style={s.currencyRow}>
                  {item.currencyTotals
                    .filter((c) => c.currency !== "LAK")
                    .map((c) => (
                      <View key={c.currency} style={s.currencyChip}>
                        <Text style={s.currencyChipText}>{fmtForeignAmount(c.currency, c.amount)}</Text>
                      </View>
                    ))}
                </View>
              )}
            </Pressable>
          )}
        />
      )}

      <Pressable
        style={({ pressed }) => [
          s.fab,
          { bottom: insets.bottom + 24 },
          pressed && { opacity: 0.9 },
        ]}
        onPress={() => router.push("/(home)/external/new" as never)}
        testID="external-new-trip"
      >
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    headerRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      paddingHorizontal: 20,
      paddingBottom: 8,
      gap: 12,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 24,
      color: colors.foreground,
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 4,
    },
    iconBtn: {
      width: 40,
      height: 40,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    center: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 40,
      gap: 8,
    },
    emptyIcon: {
      width: 64,
      height: 64,
      borderRadius: 18,
      backgroundColor: colors.card,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 8,
    },
    emptyTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    emptySubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
      marginBottom: 16,
    },
    primaryBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.primary,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: colors.radius,
    },
    primaryBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 6,
    },
    cardHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    cardTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 17,
      color: colors.foreground,
    },
    ownerBadge: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: colors.muted,
      alignItems: "center",
      justifyContent: "center",
    },
    metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    metaText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    statsRow: {
      flexDirection: "row",
      gap: 12,
      marginTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 12,
    },
    statLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    statValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
      marginTop: 2,
    },
    currencyRow: {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      gap: 6,
      marginTop: 8,
    },
    currencyChip: {
      backgroundColor: colors.muted,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    currencyChipText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    fab: {
      position: "absolute",
      right: 24,
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 12,
      elevation: 6,
    },
  });
}
