import { useInfiniteListTrips } from "@workspace/api-client-react";
import type { Trip } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SkeletonBone } from "@/components/SkeletonBone";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";

type TripStatus = "ALL" | "DRAFT" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "CLEARED" | "REJECTED" | "OVER_BUDGET";

const FILTERS: { label: string; value: TripStatus }[] = [
  { label: "ທັງໝົດ", value: "ALL" },
  { label: "ກຳລັງເດີນທາງ", value: "ACTIVE" },
  { label: "ລໍຖ້າອະນຸມັດ", value: "SUBMITTED" },
  { label: "ສະສາງສຳເລັດ", value: "CLEARED" },
  { label: "ຕ້ອງແກ້ໄຂ", value: "REJECTED" },
  { label: "ເກີນງົບ", value: "OVER_BUDGET" },
];

function formatLak(amount: number): string {
  return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
}

function statusColor(
  status: string,
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>
): string {
  switch (status) {
    case "ACTIVE":    return "#3b82f6";
    case "SUBMITTED": return colors.warning;
    case "APPROVED":  return "#ca8a04";
    case "CLEARED":   return colors.success;
    case "REJECTED":  return colors.destructive ?? "#ef4444";
    default:          return colors.mutedForeground;
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case "DRAFT":     return "ຮ່າງ";
    case "ACTIVE":    return "ກຳລັງເດີນທາງ";
    case "SUBMITTED": return "ລໍຖ້າອະນຸມັດ";
    case "APPROVED":  return "ລໍຖ້າສະສາງ";
    case "CLEARED":   return "ສະສາງສຳເລັດ";
    case "REJECTED":  return "ຕ້ອງແກ້ໄຂ";
    default:          return status;
  }
}

function TripCardSkeleton() {
  const colors = useColors();

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 14,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, marginBottom: 10 }}>
        <View style={{ flex: 1, gap: 6 }}>
          <SkeletonBone height={14} width="55%" />
          <SkeletonBone height={11} width="35%" />
        </View>
        <SkeletonBone height={22} width={60} />
      </View>

      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, marginBottom: 10 }}>
        <SkeletonBone height={20} width={110} />
        <SkeletonBone height={13} width={70} />
      </View>

      <SkeletonBone height={3} width="100%" style={{ borderRadius: 2, marginBottom: 10 }} />

      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <SkeletonBone height={11} width="45%" />
        <SkeletonBone height={11} width={30} />
      </View>
    </View>
  );
}

const SKELETON_COUNT = 4;

function TripListSkeleton() {
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 10 }}>
      {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
        <TripCardSkeleton key={i} />
      ))}
    </View>
  );
}

function TripCard({ trip, onPress }: { trip: Trip; onPress: () => void }) {
  const colors = useColors();
  const s = cardStyles(colors);
  const pct = trip.totalBudget > 0 ? Math.min(trip.totalSpent / trip.totalBudget, 1) : 0;
  const budgetPct = trip.totalBudget > 0 ? Math.round((trip.totalSpent / trip.totalBudget) * 100) : 0;
  const isOver = trip.totalSpent > trip.totalBudget;

  const barColor = isOver
    ? colors.destructive
    : pct > 0.85
    ? colors.warning
    : colors.success;

  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
      onPress={onPress}
      testID={`trip-card-${trip.id}`}
    >
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.tripName} numberOfLines={1}>{trip.tripName}</Text>
          {trip.destination ? (
            <Text style={s.destination} numberOfLines={1}>{trip.destination}</Text>
          ) : null}
        </View>
        <View style={[s.statusBadge, { borderColor: statusColor(trip.status, colors) }]}>
          <Text style={[s.statusText, { color: statusColor(trip.status, colors) }]}>
            {statusLabel(trip.status)}
          </Text>
        </View>
      </View>

      <View style={s.amounts}>
        <Text style={s.spent}>{formatLak(trip.totalSpent)}</Text>
        <Text style={s.budget}>/ {formatLak(trip.totalBudget)}</Text>
      </View>

      <View style={s.progressBg}>
        <View style={[s.progressFill, { width: `${pct * 100}%` as `${number}%`, backgroundColor: barColor }]} />
      </View>

      {trip.totalBudget > 0 && (
        <View style={s.remainingRow}>
          <Text style={[s.remainingLabel, isOver && s.remainingLabelOver]}>
            {isOver
              ? `${formatLak(trip.totalSpent - trip.totalBudget)} ເກີນງົບ`
              : `${formatLak(trip.totalBudget - trip.totalSpent)} ຍັງໃຊ້ໄດ້`}
          </Text>
          <Text style={s.remainingSep}>·</Text>
          <Text style={[s.remainingPct, isOver && s.remainingLabelOver]}>
            {budgetPct}% {isOver ? "ເກີນ" : "ຂອງງົບ"}
          </Text>
        </View>
      )}

      <View style={s.footer}>
        <Text style={s.dates}>
          {trip.startDate} → {trip.endDate}
        </Text>
        <Text style={s.currency}>{trip.baseCurrency}</Text>
      </View>

      {trip.topCategory && !trip.topCategory.over && (
        <View
          style={[
            s.topCategoryBadge,
            trip.topCategory.pct >= 80
              ? { backgroundColor: `${colors.warning}1A` }
              : { backgroundColor: `${colors.primary}1A` },
          ]}
        >
          <Text
            style={[
              s.topCategoryText,
              trip.topCategory.pct >= 80
                ? { color: colors.warning }
                : { color: colors.primary },
            ]}
            numberOfLines={1}
          >
            {trip.topCategory.categoryName}
          </Text>
          <Text
            style={[
              s.topCategoryPct,
              trip.topCategory.pct >= 80
                ? { color: colors.warning }
                : { color: colors.primary },
            ]}
          >
            {trip.topCategory.pct}%
          </Text>
        </View>
      )}

      {trip.hasOverBudget && (
        <View style={s.overBudgetBadge}>
          <Feather name="alert-triangle" size={11} color={colors.destructive} />
          <Text style={s.overBudgetText} numberOfLines={1}>
            {trip.topCategory?.over
              ? `ເກີນງົບ · ${trip.topCategory.categoryName}`
              : "ເກີນງົບ"}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export default function TripsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [filter, setFilter] = useState<TripStatus>("ALL");

  const {
    data: paginatedData,
    isLoading,
    refetch,
    isRefetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteListTrips();

  const allTrips: Trip[] = useMemo(
    () => paginatedData?.pages.flatMap((page) => page.data) ?? [],
    [paginatedData]
  );

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const filtered =
    filter === "ALL"
      ? allTrips
      : filter === "OVER_BUDGET"
      ? allTrips.filter((t) => t.hasOverBudget)
      : allTrips.filter((t) => t.status === filter);

  const s = makeStyles(colors);

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={s.topBar}>
        <Text style={s.title}>ການເດີນທາງ</Text>
        <Pressable
          style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.8 }]}
          onPress={() => router.push("/(home)/trip/new")}
          testID="new-trip-btn"
        >
          <Feather name="plus" size={20} color={colors.primaryForeground} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.filterScroll}
        contentContainerStyle={s.filterBar}
      >
        {FILTERS.map((f) => {
          const isOverBudgetChip = f.value === "OVER_BUDGET";
          const isActive = filter === f.value;
          return (
            <Pressable
              key={f.value}
              testID={`filter-chip-${f.value.toLowerCase()}`}
              style={[
                s.filterChip,
                isActive && (isOverBudgetChip ? s.filterChipOverBudgetActive : s.filterChipActive),
                !isActive && isOverBudgetChip && s.filterChipOverBudget,
              ]}
              onPress={() => setFilter(f.value)}
            >
              {isOverBudgetChip && (
                <Feather
                  name="alert-triangle"
                  size={11}
                  color={isActive ? "#fff" : colors.destructive}
                  style={{ marginRight: 3 }}
                />
              )}
              <Text
                style={[
                  s.filterText,
                  isActive && (isOverBudgetChip ? s.filterTextOverBudgetActive : s.filterTextActive),
                  !isActive && isOverBudgetChip && s.filterTextOverBudget,
                ]}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {isLoading ? (
        <TripListSkeleton />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => (
            <TripCard
              trip={item}
              onPress={() => router.push(`/(home)/trip/${item.id}` as never)}
            />
          )}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: bottomPad + 100,
            gap: 10,
          }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor={colors.primary}
            />
          }
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) {
              fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            isFetchingNextPage ? (
              <ActivityIndicator
                size="small"
                color={colors.primary}
                style={{ paddingVertical: 16 }}
              />
            ) : null
          }
          scrollEnabled={!!filtered.length}
          ListEmptyComponent={
            <View style={s.emptyState}>
              <Feather name="briefcase" size={40} color={colors.mutedForeground} />
              <Text style={s.emptyTitle}>ຍັງບໍ່ມີການເດີນທາງ</Text>
              <Text style={s.emptySubtitle}>ກົດ + ເພື່ອສ້າງການເດີນທາງໃໝ່</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    topBar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    title: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 26,
      color: colors.foreground,
    },
    newBtn: {
      width: 40,
      height: 40,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
    },
    filterScroll: {
      flexGrow: 0,
      marginBottom: 4,
    },
    filterBar: {
      flexDirection: "row",
      paddingHorizontal: 16,
      gap: 8,
    },
    filterChip: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 2,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    filterChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    filterChipOverBudget: {
      borderColor: `${colors.destructive}66`,
    },
    filterChipOverBudgetActive: {
      backgroundColor: colors.destructive,
      borderColor: colors.destructive,
    },
    filterText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    filterTextActive: { color: colors.primaryForeground },
    filterTextOverBudget: { color: colors.destructive },
    filterTextOverBudgetActive: { color: "#fff" },
    emptyState: {
      paddingTop: 60,
      alignItems: "center",
      gap: 8,
    },
    emptyTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.mutedForeground,
      marginTop: 8,
    },
    emptySubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
  });
}

function cardStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
    },
    header: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 8,
      marginBottom: 10,
    },
    tripName: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
    },
    destination: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    statusBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 2,
      borderWidth: 1,
    },
    statusText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
    },
    amounts: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 4,
      marginBottom: 8,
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
    progressBg: {
      height: 3,
      backgroundColor: colors.border,
      borderRadius: 2,
      overflow: "hidden",
      marginBottom: 8,
    },
    progressFill: {
      height: 3,
      borderRadius: 2,
    },
    footer: {
      flexDirection: "row",
      justifyContent: "space-between",
    },
    dates: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    currency: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    remainingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: 4,
      marginBottom: 6,
    },
    remainingLabel: {
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    remainingLabelOver: {
      color: colors.destructive,
    },
    remainingSep: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 10,
      color: colors.mutedForeground,
      opacity: 0.6,
    },
    remainingPct: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    overBudgetBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: 2,
      alignSelf: "flex-start",
      backgroundColor: `${colors.destructive}1A`,
      borderRadius: 6,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    overBudgetText: {
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 11,
      color: colors.destructive,
    },
    topCategoryBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginTop: 6,
      alignSelf: "flex-start",
      borderRadius: 6,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    topCategoryText: {
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 11,
      flexShrink: 1,
    },
    topCategoryPct: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 11,
    },
  });
}
