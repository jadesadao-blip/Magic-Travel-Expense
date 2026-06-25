import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useGetCurrentUser,
  useListTrips,
  getListTripsQueryKey,
  type Trip,
} from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import { formatLak, statusColor, statusLabel } from "@/utils/trip";
import { waiting } from "@/constants/strings/waiting";

export default function WaitingScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const s = styles(colors);

  const { data: user } = useGetCurrentUser();
  const role = user?.role;
  const isSuperAdmin = role === "SUPER_ADMIN";
  const isManager = role === "PRESIDENT" || role === "ADMIN" || isSuperAdmin;
  const isFinance = role === "FINANCE" || role === "ADMIN" || isSuperAdmin;

  // Managers act on SUBMITTED trips; finance acts on APPROVED trips. A user who
  // is both (ADMIN/SUPER_ADMIN) must see both queues, so we run a query per
  // actionable status and merge the results.
  const wantsSubmitted = isManager;
  const wantsApproved = isFinance;
  const hasAction = wantsSubmitted || wantsApproved;

  const actionLabel =
    wantsSubmitted && wantsApproved
      ? waiting.actionLabelBoth
      : wantsSubmitted
        ? waiting.actionLabelSubmitted
        : wantsApproved
          ? waiting.actionLabelApproved
          : waiting.actionLabelNone;

  const submittedQuery = useListTrips(
    { status: "SUBMITTED" as never },
    {
      query: {
        enabled: wantsSubmitted,
        queryKey: getListTripsQueryKey({ status: "SUBMITTED" as never }),
      },
    },
  );
  const approvedQuery = useListTrips(
    { status: "APPROVED" as never },
    {
      query: {
        enabled: wantsApproved,
        queryKey: getListTripsQueryKey({ status: "APPROVED" as never }),
      },
    },
  );

  const trips = useMemo<Trip[]>(() => {
    const byId = new Map<Trip["id"], Trip>();
    if (wantsSubmitted) {
      for (const t of submittedQuery.data?.data ?? []) byId.set(t.id, t);
    }
    if (wantsApproved) {
      for (const t of approvedQuery.data?.data ?? []) byId.set(t.id, t);
    }
    return Array.from(byId.values());
  }, [wantsSubmitted, wantsApproved, submittedQuery.data, approvedQuery.data]);

  const isLoading =
    (wantsSubmitted && submittedQuery.isLoading) ||
    (wantsApproved && approvedQuery.isLoading);
  const isRefetching =
    (wantsSubmitted && submittedQuery.isRefetching) ||
    (wantsApproved && approvedQuery.isRefetching);
  const refetch = useCallback(() => {
    if (wantsSubmitted) void submittedQuery.refetch();
    if (wantsApproved) void approvedQuery.refetch();
  }, [wantsSubmitted, wantsApproved, submittedQuery, approvedQuery]);

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  if (!hasAction) {
    return (
      <View style={[s.empty, { paddingTop: topPad + 80 }]}>
        <View style={s.emptyIcon}>
          <Feather name="check-circle" size={36} color={colors.mutedForeground} />
        </View>
        <Text style={s.emptyTitle}>{waiting.noActionEmptyTitle}</Text>
        <Text style={s.emptySub}>{waiting.noActionEmptySub}</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[s.header, { paddingTop: topPad + 12 }]}>
        <Text style={s.title}>{waiting.title}</Text>
        <Text style={s.subtitle}>{actionLabel}</Text>
      </View>

      {isLoading ? (
        <View style={s.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : trips.length === 0 ? (
        <View style={[s.empty, { paddingTop: 60 }]}>
          <View style={s.emptyIcon}>
            <Feather name="inbox" size={36} color={colors.mutedForeground} />
          </View>
          <Text style={s.emptyTitle}>{waiting.emptyTitle}</Text>
          <Text style={s.emptySub}>{waiting.emptySub}</Text>
        </View>
      ) : (
        <FlatList
          data={trips}
          keyExtractor={(t) => String(t.id)}
          showsVerticalScrollIndicator={false}
          onRefresh={refetch}
          refreshing={isRefetching}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: bottomPad + 100,
            paddingTop: 4,
          }}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
              onPress={() => router.push(`/trip/${item.id}`)}
            >
              <View style={s.cardHeader}>
                <Text style={s.tripName} numberOfLines={1}>
                  {item.tripName}
                </Text>
                <View
                  style={[
                    s.statusBadge,
                    { borderColor: statusColor(item.status, colors) },
                  ]}
                >
                  <Text
                    style={[
                      s.statusText,
                      { color: statusColor(item.status, colors) },
                    ]}
                  >
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>

              {!!item.destination && (
                <View style={s.metaRow}>
                  <Feather name="map-pin" size={13} color={colors.mutedForeground} />
                  <Text style={s.metaText} numberOfLines={1}>
                    {item.destination}
                  </Text>
                </View>
              )}

              <View style={s.amountRow}>
                <Text style={s.spent}>{formatLak(item.totalSpent)}</Text>
                <Text style={s.budget}>/ {formatLak(item.totalBudget)}</Text>
              </View>

              <View style={s.cta}>
                <Feather name="arrow-right" size={14} color={colors.primary} />
                <Text style={s.ctaText}>
                  {item.status === "SUBMITTED"
                    ? waiting.ctaApprove
                    : waiting.ctaSettle}
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function styles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    header: {
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 26,
      color: colors.foreground,
    },
    subtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      marginBottom: 12,
    },
    cardHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    tripName: {
      flex: 1,
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      borderWidth: 1,
    },
    statusText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
    },
    metaRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      marginTop: 8,
    },
    metaText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      flex: 1,
    },
    amountRow: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 4,
      marginTop: 10,
    },
    spent: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    budget: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    cta: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    ctaText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.primary,
    },
    empty: {
      flex: 1,
      alignItems: "center",
      paddingHorizontal: 32,
    },
    emptyIcon: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 16,
    },
    emptyTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      textAlign: "center",
    },
    emptySub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      textAlign: "center",
      marginTop: 6,
    },
  });
}
