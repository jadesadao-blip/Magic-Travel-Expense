import {
  useListExternalTrips,
  useDeleteTrip,
  getListExternalTripsQueryKey,
  useGetCurrentUser,
} from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useClerk } from "@clerk/expo";
import { useRouter } from "expo-router";
import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showConfirm, showMenu } from "@/utils/alert";
import { useColors } from "@/hooks/useColors";
import { parseLocalDate } from "@/utils/date";
import { useI18n } from "@/i18n";
import { getCountryCode, getFlagImageUrl } from "@/constants/destinations";
import UserAvatar from "@/components/UserAvatar";
import { useQueryClient } from "@tanstack/react-query";

function fmtLak(n: number): string {
  return `₭${Math.round(n).toLocaleString("en-US")}`;
}

/**
 * Format a LAK amount in the trip's base currency (dividing by baseRate). When
 * the base currency is LAK (no baseRate) the Kip value is shown directly.
 */
function fmtBase(currency: string, lak: number, baseRate: number | null): string {
  if (baseRate && baseRate > 0) {
    return `${currency} ${(lak / baseRate).toLocaleString("en", { maximumFractionDigits: 2 })}`;
  }
  return fmtLak(lak);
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

  // Match the internal trips list (tabs/index.tsx): the web preview shell needs
  // a fixed top/bottom safe-area offset because RN-Web reports insets as 0.
  const topPad = Platform.OS === "web" ? 67 : insets.top + 12;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const { data: trips, isLoading, isError, refetch } = useListExternalTrips();
  const { data: user } = useGetCurrentUser();
  const { mutateAsync: deleteTrip } = useDeleteTrip();

  const signOutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (signOutTimer.current) clearTimeout(signOutTimer.current);
    };
  }, []);

  function handleSignOut() {
    const confirm = () =>
      showConfirm(t.signOut, t.signOutMessage, () => signOut(), {
        confirmText: t.signOutConfirm,
        cancelText: t.cancel,
        destructive: true,
      });
    if (Platform.OS === "web") {
      confirm();
    } else {
      // iOS/Android silently drop an Alert that is presented while the
      // avatar-menu Alert is still dismissing, which made sign-out appear to
      // do nothing. Defer the confirm until the menu has fully closed.
      if (signOutTimer.current) clearTimeout(signOutTimer.current);
      signOutTimer.current = setTimeout(confirm, 500);
    }
  }

  function handleAvatarMenu() {
    showMenu(user?.fullName ?? t.profile, undefined, [
      {
        text: t.profile,
        onPress: () => router.push("/(home)/external/profile" as never),
      },
      { text: t.signOut, style: "destructive", onPress: handleSignOut },
      { text: t.cancel, style: "cancel" },
    ]);
  }

  // Owner-only long-press menu on a plan card: jump straight into the full
  // plan editor (deep link the detail screen auto-opens via ?edit=plan, same
  // as the web list's three-dot menu) or delete the plan. Non-owners never
  // get here — onLongPress is only wired for cards with isOwner.
  function handleLongPress(tripId: number, tripName: string) {
    showMenu(tripName, undefined, [
      {
        text: t.editPlanButton,
        onPress: () =>
          router.push(`/(home)/external/${tripId}?edit=plan` as never),
      },
      {
        text: t.deleteTripLabel,
        style: "destructive",
        onPress: () => confirmDelete(tripId, tripName),
      },
      { text: t.cancel, style: "cancel" },
    ]);
  }

  function confirmDelete(tripId: number, tripName: string) {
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
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={s.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>{t.listTitle}</Text>
          <Text style={s.subtitle}>{t.listSubtitle}</Text>
        </View>
        <Pressable
          onPress={handleAvatarMenu}
          hitSlop={8}
          testID="external-profile-menu"
        >
          <UserAvatar
            userId={user?.id}
            name={user?.fullName ?? "?"}
            hasAvatar={!!user?.avatarUrl}
            size={40}
          />
        </Pressable>
      </View>

      {isLoading ? (
        <View style={s.center} testID="external-loading">
          <ActivityIndicator color={colors.primaryText} />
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
        <FlatList showsVerticalScrollIndicator={false}
          data={trips}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: bottomPad + 100 }}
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
                  <Image
                    source={{ uri: getFlagImageUrl(getCountryCode(item.destination)) }}
                    style={s.flag}
                  />
                  <Text style={s.metaText}>{item.destination}</Text>
                </View>
              ) : null}
              <View style={s.metaRow}>
                <Feather name="calendar" size={13} color={colors.mutedForeground} />
                <Text style={s.metaText}>
                  {fmtDate(item.startDate)} – {fmtDate(item.endDate)}
                </Text>
              </View>
              {(() => {
                const cash = item.totalCash;
                const spent = item.actualTotalLak;
                const remaining = cash != null ? cash - spent : null;
                const pctLeft =
                  cash != null && cash > 0
                    ? Math.round((remaining! / cash) * 100)
                    : null;
                return (
                  <View style={s.statsRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.statLabel}>{t.totalCashDisplay}</Text>
                      <Text style={s.statValue}>
                        {cash != null ? fmtBase(item.baseCurrency, cash, item.baseRate) : "—"}
                      </Text>
                      {cash != null && item.baseRate ? (
                        <Text style={s.statApprox}>{t.approxKip(fmtLak(cash).replace("₭", ""))}</Text>
                      ) : null}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.statLabel}>{t.cardSpent}</Text>
                      <Text style={s.statValue}>{fmtBase(item.baseCurrency, spent, item.baseRate)}</Text>
                      {item.baseRate ? (
                        <Text style={s.statApprox}>{t.approxKip(fmtLak(spent).replace("₭", ""))}</Text>
                      ) : null}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.statLabel}>{t.cardRemaining}</Text>
                      <Text style={s.statValue}>
                        {remaining != null ? fmtBase(item.baseCurrency, remaining, item.baseRate) : "—"}
                      </Text>
                      {remaining != null && item.baseRate ? (
                        <Text style={s.statApprox}>{t.approxKip(fmtLak(remaining).replace("₭", ""))}</Text>
                      ) : null}
                      {pctLeft != null ? (
                        <Text style={s.statPct}>{t.pctLeft(pctLeft)}</Text>
                      ) : null}
                    </View>
                  </View>
                );
              })()}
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
    flag: {
      width: 18,
      height: 12,
      borderRadius: 2,
      backgroundColor: colors.muted,
    },
    statsRow: {
      flexDirection: "row",
      gap: 10,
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
      fontSize: 14,
      color: colors.foreground,
      marginTop: 2,
    },
    statApprox: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      color: colors.mutedForeground,
      marginTop: 1,
    },
    statPct: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 10,
      color: colors.primaryText,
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
