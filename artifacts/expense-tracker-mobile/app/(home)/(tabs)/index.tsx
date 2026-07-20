import {
  useInfiniteListTrips,
  useGetCurrentUser,
  useGetDashboard,
  useTransitionTripStatus,
  getInfiniteListTripsQueryKey,
} from "@workspace/api-client-react";
import type { Trip, CurrentUser, DashboardSummary } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useMemo, useState, useRef, useCallback, useEffect } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SkeletonBone } from "@/components/SkeletonBone";
import { PressableScale } from "@/components/PressableScale";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useQueryClient } from "@tanstack/react-query";
import { usePendingCount } from "@/hooks/usePendingCount";
import { AndroidActionSheet } from "@/components/AndroidActionSheet";
import NotificationsModal, { useUnreadNotificationsCount } from "@/components/NotificationsModal";
import { useI18n } from "@/i18n";

function initialsOf(name?: string | null): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

type TripStatus = "ALL" | "DRAFT" | "ACTIVE" | "SUBMITTED" | "APPROVED" | "CLEARED" | "REJECTED" | "OVER_BUDGET";

function formatLak(amount: number): string {
  return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
}

function statusColor(
  status: string,
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>
): string {
  switch (status) {
    case "ACTIVE":    return colors.statusActive;
    case "SUBMITTED": return colors.statusSubmitted;
    case "APPROVED":  return colors.statusApproved;
    case "CLEARED":   return colors.statusCleared;
    case "REJECTED":  return colors.statusRejected;
    case "DRAFT":     return colors.statusDraft;
    default:          return colors.mutedForeground;
  }
}

function statusLabel(
  status: string,
  home: ReturnType<typeof useI18n>["t"]["home"],
): string {
  switch (status) {
    case "DRAFT":     return home.cardStatus.draft;
    case "ACTIVE":    return home.cardStatus.active;
    case "SUBMITTED": return home.cardStatus.submitted;
    case "APPROVED":  return home.cardStatus.approved;
    case "CLEARED":   return home.cardStatus.cleared;
    case "REJECTED":  return home.cardStatus.rejected;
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

function TripCard({
  trip,
  onPress,
  isManager,
  isFinance,
  onApprove,
  onReject,
  onClear,
  isTransitioning,
}: {
  trip: Trip;
  onPress: () => void;
  isManager: boolean;
  isFinance: boolean;
  onApprove?: (tripId: number) => void;
  onReject?: (tripId: number) => void;
  onClear?: (tripId: number) => void;
  isTransitioning?: boolean;
}) {
  const colors = useColors();
  const home = useI18n().t.home;
  const s = cardStyles(colors);
  const pct = trip.totalBudget > 0 ? Math.min(trip.totalSpent / trip.totalBudget, 1) : 0;
  const budgetPct = trip.totalBudget > 0 ? Math.round((trip.totalSpent / trip.totalBudget) * 100) : 0;
  const isOver = trip.totalSpent > trip.totalBudget;

  const barColor = isOver
    ? colors.destructive
    : pct > 0.85
    ? colors.warning
    : colors.success;

  const showApproveReject = isManager && trip.status === "SUBMITTED";
  const showClear = isFinance && trip.status === "APPROVED";

  return (
    <Pressable
      style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
      onPress={onPress}
      testID={`trip-card-${trip.id}`}
    >
      <View style={s.header}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.tripName} numberOfLines={1}>{trip.tripName}</Text>
          {trip.destination ? (
            <Text style={s.destination} numberOfLines={1}>{trip.destination}</Text>
          ) : null}
        </View>
        <View style={[s.statusBadge, { borderColor: statusColor(trip.status, colors) }]}>
          <Text style={[s.statusText, { color: statusColor(trip.status, colors) }]}>
            {statusLabel(trip.status, home)}
          </Text>
        </View>
      </View>

      <View style={s.amounts}>
        <Text style={s.spent} testID={`trip-card-spent-${trip.id}`}>{formatLak(trip.totalSpent)}</Text>
        <Text style={s.budget}>/ {formatLak(trip.totalBudget)}</Text>
      </View>

      <View style={s.progressBg}>
        <View style={[s.progressFill, { width: `${pct * 100}%` as `${number}%`, backgroundColor: barColor }]} />
      </View>

      {trip.totalBudget > 0 && (
        <View style={s.remainingRow}>
          <Text style={[s.remainingLabel, isOver && s.remainingLabelOver]}>
            {isOver
              ? home.remainingOver(formatLak(trip.totalSpent - trip.totalBudget))
              : home.remainingLeft(formatLak(trip.totalBudget - trip.totalSpent))}
          </Text>
          <Text style={s.remainingSep}>·</Text>
          <Text style={[s.remainingPct, isOver && s.remainingLabelOver]}>
            {budgetPct}% {isOver ? home.over : home.ofBudget}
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
              ? { backgroundColor: colors.warningSoft }
              : { backgroundColor: colors.primarySoft },
          ]}
        >
          <Text
            style={[
              s.topCategoryText,
              trip.topCategory.pct >= 80
                ? { color: colors.warning }
                : { color: colors.primaryText },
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
                : { color: colors.primaryText },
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
              ? home.overBudgetCategory(trip.topCategory.categoryName)
              : home.overBudget}
          </Text>
        </View>
      )}

      {(showApproveReject || showClear) && (
        <View style={s.actionRow}>
          {showApproveReject && (
            <>
              <Pressable
                testID={`btn-approve-trip-${trip.id}`}
                style={({ pressed }) => [
                  s.actionBtn,
                  s.actionBtnApprove,
                  (pressed || isTransitioning) && { opacity: 0.7 },
                ]}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onApprove?.(trip.id);
                }}
                disabled={isTransitioning}
              >
                {isTransitioning ? (
                  <ActivityIndicator size="small" color={colors.successForeground} />
                ) : (
                  <Feather name="check" size={13} color={colors.successForeground} />
                )}
                <Text style={[s.actionBtnText, { color: colors.successForeground }]}>{home.approve}</Text>
              </Pressable>
              <Pressable
                testID={`btn-reject-trip-${trip.id}`}
                style={({ pressed }) => [
                  s.actionBtn,
                  s.actionBtnReject,
                  (pressed || isTransitioning) && { opacity: 0.7 },
                ]}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onReject?.(trip.id);
                }}
                disabled={isTransitioning}
              >
                <Feather name="x" size={13} color={colors.destructiveForeground} />
                <Text style={[s.actionBtnText, { color: colors.destructiveForeground }]}>{home.reject}</Text>
              </Pressable>
            </>
          )}
          {showClear && (
            <Pressable
              testID={`btn-clear-trip-${trip.id}`}
              style={({ pressed }) => [
                s.actionBtn,
                s.actionBtnClear,
                (pressed || isTransitioning) && { opacity: 0.7 },
              ]}
              onPress={(e) => {
                e.stopPropagation?.();
                onClear?.(trip.id);
              }}
              disabled={isTransitioning}
            >
              {isTransitioning ? (
                <ActivityIndicator size="small" color={colors.warningForeground} />
              ) : (
                <Feather name="check-circle" size={13} color={colors.warningForeground} />
              )}
              <Text style={[s.actionBtnText, { color: colors.warningForeground }]}>{home.clear}</Text>
            </Pressable>
          )}
        </View>
      )}
    </Pressable>
  );
}

function StatusToast({
  message,
  opacity,
}: {
  message: string | null;
  opacity: Animated.Value;
}) {
  const colors = useColors();
  if (!message) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        bottom: 110,
        left: 24,
        right: 24,
        opacity,
        backgroundColor: colors.foreground,
        borderRadius: colors.radius,
        paddingHorizontal: 16,
        paddingVertical: 12,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        zIndex: 100,
      }}
    >
      <Feather name="check-circle" size={16} color={colors.background} />
      <Text
        style={{
          fontFamily: "NotoSansLao_500Medium",
          fontSize: 14,
          color: colors.background,
          flex: 1,
        }}
      >
        {message}
      </Text>
    </Animated.View>
  );
}

function DashboardHeader({
  currentUser,
  dashboard,
  pendingTotal,
  unreadNotifications,
  showApprovals,
  filter,
  onFilterChange,
  onNotifications,
  onApprovals,
  onNewTrip,
}: {
  currentUser?: CurrentUser;
  dashboard?: DashboardSummary;
  pendingTotal: number;
  unreadNotifications: number;
  showApprovals: boolean;
  filter: TripStatus;
  onFilterChange: (f: TripStatus) => void;
  onNotifications: () => void;
  onApprovals: () => void;
  onNewTrip: () => void;
}) {
  const colors = useColors();
  const home = useI18n().t.home;
  const FILTERS: { label: string; value: TripStatus }[] = [
    { label: home.filters.all, value: "ALL" },
    { label: home.filters.active, value: "ACTIVE" },
    { label: home.filters.submitted, value: "SUBMITTED" },
    { label: home.filters.approved, value: "APPROVED" },
    { label: home.filters.cleared, value: "CLEARED" },
  ];
  const s = headerStyles(colors);

  const name = currentUser?.fullName ?? "";
  const roleLabel = currentUser?.role ? home.roleLabels[currentUser.role] ?? currentUser.role : "";
  const totalSpent = dashboard?.totalSpent ?? 0;
  const totalBudget = dashboard?.totalBudget ?? 0;
  const activeTrips = dashboard?.activeTrips ?? 0;
  const overCount = dashboard?.tripsWithOverBudget ?? 0;

  const quickActions = [
    { key: "new", icon: "plus" as const, label: home.quickNewTrip, onPress: onNewTrip, primary: true },
    ...(showApprovals
      ? [{ key: "approvals", icon: "check-square" as const, label: home.quickApprovals, onPress: onApprovals, badge: pendingTotal }]
      : []),
  ];

  return (
    <View style={s.wrap}>
      <View style={s.headerRow}>
        <View style={s.identity}>
          {currentUser?.avatarUrl ? (
            <Image source={{ uri: currentUser.avatarUrl }} style={s.avatar} />
          ) : (
            <View style={[s.avatar, s.avatarFallback]}>
              <Text style={s.avatarInitials}>{initialsOf(name)}</Text>
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.greeting}>{home.greeting}</Text>
            <Text style={s.name} numberOfLines={1}>{name || home.title}</Text>
            {roleLabel ? <Text style={s.role}>{roleLabel}</Text> : null}
          </View>
        </View>
        <PressableScale
          style={s.bell}
          onPress={onNotifications}
          accessibilityRole="button"
          accessibilityLabel={home.notificationsA11y}
          testID="notifications-btn"
        >
          <Feather name="bell" size={20} color={colors.foreground} />
          {unreadNotifications > 0 ? (
            <View style={s.bellBadge}>
              <Text style={s.bellBadgeText}>{unreadNotifications > 99 ? "99+" : unreadNotifications}</Text>
            </View>
          ) : null}
        </PressableScale>
      </View>

      <View style={s.summaryCard}>
        <View style={s.summaryAccent} />
        <View style={s.summaryBody}>
          <Text style={s.summaryLabel}>{home.summaryTitle}</Text>
          <View style={s.summaryAmountRow}>
            <Text style={s.summaryAmount}>{formatLak(totalSpent)}</Text>
            {totalBudget > 0 ? (
              <Text style={s.summaryBudget}>/ {formatLak(totalBudget)}</Text>
            ) : null}
          </View>
          <View style={s.summaryStats}>
            <View style={s.summaryStat}>
              <Text style={s.summaryStatValue}>{activeTrips}</Text>
              <Text style={s.summaryStatLabel}>{home.summaryActive}</Text>
            </View>
            <View style={s.summaryStatDivider} />
            <View style={s.summaryStat}>
              <Text style={s.summaryStatValue}>{pendingTotal}</Text>
              <Text style={s.summaryStatLabel}>{home.summaryPending}</Text>
            </View>
            <View style={s.summaryStatDivider} />
            <View style={s.summaryStat}>
              <Text style={[s.summaryStatValue, overCount > 0 && { color: colors.destructive }]}>{overCount}</Text>
              <Text style={s.summaryStatLabel}>{home.summaryOver}</Text>
            </View>
          </View>
        </View>
      </View>

      {pendingTotal > 0 ? (
        <PressableScale style={s.pendingBanner} onPress={onApprovals} testID="pending-banner">
          <View style={s.pendingIcon}>
            <Feather name="clock" size={15} color={colors.warning} />
          </View>
          <Text style={s.pendingText} numberOfLines={1}>{home.pendingBanner(pendingTotal)}</Text>
          <Text style={s.pendingCta}>{home.pendingBannerCta}</Text>
          <Feather name="chevron-right" size={16} color={colors.warning} />
        </PressableScale>
      ) : null}

      <View style={s.quickRow}>
        {quickActions.map((a) => (
          <PressableScale
            key={a.key}
            style={s.quickAction}
            onPress={a.onPress}
            testID={`quick-action-${a.key}`}
          >
            <View style={[s.quickCircle, a.primary && s.quickCirclePrimary]}>
              <Feather
                name={a.icon}
                size={20}
                color={a.primary ? colors.primaryForeground : colors.foreground}
              />
              {a.badge && a.badge > 0 ? (
                <View style={s.quickBadge}>
                  <Text style={s.quickBadgeText}>{a.badge > 99 ? "99+" : a.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={s.quickLabel}>{a.label}</Text>
          </PressableScale>
        ))}
      </View>

      <Text style={s.sectionTitle}>{home.recentTripsTitle}</Text>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.filterScroll}
        contentContainerStyle={s.filterBar}
      >
        {FILTERS.map((f) => {
          const isActive = filter === f.value;
          return (
            <Pressable
              key={f.value}
              testID={`filter-chip-${f.value.toLowerCase()}`}
              style={[s.filterChip, isActive && s.filterChipActive]}
              onPress={() => onFilterChange(f.value)}
            >
              <Text style={[s.filterText, isActive && s.filterTextActive]}>{f.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function TripsScreen() {
  const colors = useColors();
  const home = useI18n().t.home;
  const STATUS_LABELS: Record<string, string> = {
    DRAFT:     home.statusLabels.DRAFT,
    ACTIVE:    home.statusLabels.ACTIVE,
    SUBMITTED: home.statusLabels.SUBMITTED,
    APPROVED:  home.statusLabels.APPROVED,
    CLEARED:   home.statusLabels.CLEARED,
    REJECTED:  home.statusLabels.REJECTED,
  };
  const PAYMENT_OPTIONS = [
    { label: home.paymentOptions.cash, value: "CASH" as const },
    { label: home.paymentOptions.bankTransfer, value: "BANK_TRANSFER" as const },
    { label: home.paymentOptions.salaryDeduction, value: "SALARY_DEDUCTION" as const },
  ];
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<TripStatus>("ALL");

  const { data: currentUser } = useGetCurrentUser();
  const { data: dashboard } = useGetDashboard();
  const pending = usePendingCount();
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const isManager = currentUser?.role === "PRESIDENT" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const isFinance = currentUser?.role === "FINANCE" || currentUser?.role === "ADMIN" || isSuperAdmin;

  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback(
    (label: string) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToastMessage(label);
      toastOpacity.setValue(0);
      Animated.timing(toastOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      toastTimerRef.current = setTimeout(() => {
        Animated.timing(toastOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
      }, 3000);
    },
    [toastOpacity],
  );

  useEffect(() => () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }, []);

  const [clearSheetTripId, setClearSheetTripId] = useState<number | null>(null);
  const [clearSheetVisible, setClearSheetVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const unreadNotifications = useUnreadNotificationsCount();

  const [rejectSheetTripId, setRejectSheetTripId] = useState<number | null>(null);
  const [rejectSheetVisible, setRejectSheetVisible] = useState(false);
  const [rejectNote, setRejectNote] = useState("");

  const { mutate: transitionStatus, isPending: isTransitioning } = useTransitionTripStatus({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.invalidateQueries({ queryKey: getInfiniteListTripsQueryKey() });
        const toStatus = (variables as { data: { status: string } }).data.status;
        showToast(STATUS_LABELS[toStatus] ?? toStatus);
      },
    },
  });

  function handleApprove(tripId: number) {
    transitionStatus({ tripId, data: { status: "APPROVED" } });
  }

  function handleReject(tripId: number) {
    const effectivePlatform =
      typeof globalThis !== "undefined" &&
      (globalThis as unknown as Record<string, string>).__testPlatform
        ? (globalThis as unknown as Record<string, string>).__testPlatform
        : Platform.OS;

    if (effectivePlatform === "ios") {
      Alert.prompt(
        home.rejectReasonTitle,
        home.rejectReasonPrompt,
        [
          { text: home.cancel, style: "cancel" },
          {
            text: home.reject,
            style: "destructive",
            onPress: (note?: string) => {
              transitionStatus({
                tripId,
                data: { status: "REJECTED", reason: note?.trim() || undefined },
              });
            },
          },
        ],
        "plain-text",
        "",
      );
    } else {
      setRejectNote("");
      setRejectSheetTripId(tripId);
      setRejectSheetVisible(true);
    }
  }

  function handleRejectConfirm() {
    if (!rejectSheetTripId) return;
    const tripId = rejectSheetTripId;
    const note = rejectNote.trim() || undefined;
    setRejectSheetVisible(false);
    setRejectSheetTripId(null);
    setRejectNote("");
    transitionStatus({ tripId, data: { status: "REJECTED", reason: note } });
  }

  function handleRejectCancel() {
    setRejectSheetVisible(false);
    setRejectSheetTripId(null);
    setRejectNote("");
  }

  function handleClear(tripId: number) {
    setClearSheetTripId(tripId);
    const effectivePlatform =
      typeof globalThis !== "undefined" &&
      (globalThis as unknown as Record<string, string>).__testPlatform
        ? (globalThis as unknown as Record<string, string>).__testPlatform
        : Platform.OS;

    if (effectivePlatform === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: home.paymentMethodTitle,
          options: home.paymentSheetOptions,
          cancelButtonIndex: 0,
        },
        (idx) => {
          if (idx === 0) { setClearSheetTripId(null); return; }
          const method = PAYMENT_OPTIONS[idx - 1]?.value;
          if (method) {
            transitionStatus({ tripId, data: { status: "CLEARED", paymentMethod: method } });
          }
          setClearSheetTripId(null);
        },
      );
    } else {
      setClearSheetVisible(true);
    }
  }

  function handleClearSheetSelect(index: number) {
    setClearSheetVisible(false);
    if (index === 0 || !clearSheetTripId) {
      setClearSheetTripId(null);
      return;
    }
    const method = PAYMENT_OPTIONS[index - 1]?.value;
    if (method && clearSheetTripId) {
      transitionStatus({
        tripId: clearSheetTripId,
        data: { status: "CLEARED", paymentMethod: method },
      });
    }
    setClearSheetTripId(null);
  }

  const {
    data: paginatedData,
    isLoading,
    isError,
    error,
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

  const listHeader = (
    <DashboardHeader
      currentUser={currentUser}
      dashboard={dashboard}
      pendingTotal={pending.total}
      unreadNotifications={unreadNotifications}
      showApprovals={isManager || isFinance}
      filter={filter}
      onFilterChange={setFilter}
      onNotifications={() => setNotificationsVisible(true)}
      onApprovals={() => router.push("/(home)/(tabs)/waiting" as never)}
      onNewTrip={() => router.push("/(home)/trip/new")}
    />
  );

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.id)}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={listHeader}
        renderItem={({ item }) => (
          <TripCard
            trip={item}
            onPress={() => router.push(`/(home)/trip/${item.id}` as never)}
            isManager={isManager}
            isFinance={isFinance}
            onApprove={handleApprove}
            onReject={handleReject}
            onClear={handleClear}
            isTransitioning={isTransitioning}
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
            tintColor={colors.primaryText}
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
              color={colors.primaryText}
              style={{ paddingVertical: 16 }}
            />
          ) : null
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={{ gap: 10 }}>
              {Array.from({ length: SKELETON_COUNT }).map((_, i) => (
                <TripCardSkeleton key={i} />
              ))}
            </View>
          ) : isError ? (
            <View style={s.emptyState} testID="trips-error">
              <Feather name="alert-triangle" size={40} color={colors.mutedForeground} />
              <Text style={s.emptyTitle}>{home.loadFailedTitle}</Text>
              <Text style={s.emptySubtitle}>
                {error instanceof Error && error.message
                  ? error.message
                  : home.loadFailedMessage}
              </Text>
              <Pressable
                style={({ pressed }) => [s.retryBtn, pressed && { opacity: 0.85 }]}
                onPress={() => refetch()}
                testID="trips-retry"
              >
                <Feather name="refresh-cw" size={16} color={colors.primaryForeground} />
                <Text style={s.retryText}>{home.retry}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={s.emptyState}>
              <Feather name="briefcase" size={40} color={colors.mutedForeground} />
              <Text style={s.emptyTitle}>{home.emptyTitle}</Text>
              <Text style={s.emptySubtitle}>{home.emptySubtitle}</Text>
            </View>
          )
        }
      />

      <Pressable
        style={({ pressed }) => [
          s.fab,
          { bottom: bottomPad + 76 },
          pressed && { opacity: 0.85 },
        ]}
        onPress={() => router.push("/(home)/trip/new")}
        testID="new-trip-btn"
      >
        <Feather name="plus" size={20} color={colors.primaryForeground} />
        <Text style={s.fabText}>{home.fab}</Text>
      </Pressable>

      <StatusToast message={toastMessage} opacity={toastOpacity} />

      <AndroidActionSheet
        visible={clearSheetVisible}
        title={home.paymentMethodTitle}
        options={home.paymentSheetOptions}
        cancelButtonIndex={0}
        onPress={handleClearSheetSelect}
      />

      <Modal
        transparent
        visible={rejectSheetVisible}
        animationType="slide"
        onRequestClose={handleRejectCancel}
        statusBarTranslucent
      >
        <KeyboardAvoidingView
          style={{ flex: 1, minWidth: 0 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={{ flex: 1, backgroundColor: colors.overlay }}
            onPress={handleRejectCancel}
          />
          <View
            style={{
              backgroundColor: colors.card,
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              borderTopWidth: 1,
              borderLeftWidth: 1,
              borderRightWidth: 1,
              borderColor: colors.border,
              paddingTop: 12,
              paddingHorizontal: 20,
              paddingBottom: insets.bottom + 16,
            }}
          >
            <View
              style={{
                alignSelf: "center",
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: colors.border,
                marginBottom: 16,
              }}
            />
            <Text
              style={{
                fontFamily: "NotoSansLao_700Bold",
                fontSize: 16,
                color: colors.foreground,
                marginBottom: 6,
              }}
            >
              {home.rejectReasonTitle}
            </Text>
            <Text
              style={{
                fontFamily: "NotoSansLao_400Regular",
                fontSize: 13,
                color: colors.mutedForeground,
                marginBottom: 12,
              }}
            >
              {home.rejectReasonPrompt}
            </Text>
            <TextInput
              testID="reject-note-input"
              value={rejectNote}
              onChangeText={setRejectNote}
              placeholder={home.rejectNotePlaceholder}
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={3}
              style={{
                backgroundColor: colors.background,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: colors.radius,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontFamily: "NotoSansLao_400Regular",
                fontSize: 14,
                color: colors.foreground,
                minHeight: 80,
                textAlignVertical: "top",
                marginBottom: 16,
              }}
              autoFocus
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                testID="reject-cancel-btn"
                onPress={handleRejectCancel}
                style={({ pressed }) => ({
                  flex: 1,
                  paddingVertical: 13,
                  borderRadius: colors.radius,
                  backgroundColor: colors.secondary,
                  alignItems: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text
                  style={{
                    fontFamily: "NotoSansLao_500Medium",
                    fontSize: 15,
                    color: colors.foreground,
                  }}
                >
                  {home.cancel}
                </Text>
              </Pressable>
              <Pressable
                testID="reject-confirm-btn"
                onPress={handleRejectConfirm}
                style={({ pressed }) => ({
                  flex: 1,
                  paddingVertical: 13,
                  borderRadius: colors.radius,
                  backgroundColor: colors.destructive,
                  alignItems: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text
                  style={{
                    fontFamily: "NotoSansLao_500Medium",
                    fontSize: 15,
                    color: colors.destructiveForeground,
                  }}
                >
                  {home.reject}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <NotificationsModal
        visible={notificationsVisible}
        onClose={() => setNotificationsVisible(false)}
      />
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
    fab: {
      position: "absolute",
      right: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 18,
      height: 52,
      backgroundColor: colors.primary,
      borderRadius: 999,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 8,
      elevation: 6,
    },
    fabText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.primaryForeground,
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
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    filterChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    filterText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    filterTextActive: { color: colors.primaryForeground },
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
      textAlign: "center",
      paddingHorizontal: 24,
    },
    retryBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 14,
      minHeight: 44,
      paddingHorizontal: 20,
      borderRadius: 999,
      backgroundColor: colors.primary,
    },
    retryText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
  });
}

function cardStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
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
      borderRadius: 999,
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
      backgroundColor: colors.destructiveSoft,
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
    actionRow: {
      flexDirection: "row",
      gap: 8,
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    actionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: colors.radius,
      flex: 1,
      justifyContent: "center",
    },
    actionBtnApprove: {
      backgroundColor: colors.success,
    },
    actionBtnReject: {
      backgroundColor: colors.destructive,
    },
    actionBtnClear: {
      backgroundColor: colors.warning,
    },
    // Color is supplied per-button, since each action sits on a different
    // filled surface and needs that fill's own foreground token.
    actionBtnText: {
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 13,
    },
  });
}

function headerStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    wrap: {
      paddingBottom: 4,
    },
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingBottom: 16,
    },
    identity: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      flex: 1,
    },
    avatar: {
      width: 46,
      height: 46,
      borderRadius: 23,
    },
    avatarFallback: {
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitials: {
      // NotoSansLao covers Lao AND Latin; Inter has no Lao glyphs, so Lao
      // initials rendered as overflowing fallback text on native.
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 17,
      color: colors.primaryForeground,
    },
    greeting: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    name: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    role: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 11,
      color: colors.primaryText,
      marginTop: 1,
    },
    bell: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    bellBadge: {
      position: "absolute",
      top: 7,
      right: 7,
      minWidth: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: colors.destructive,
      borderWidth: 1.5,
      borderColor: colors.card,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 3,
    },
    bellBadgeText: {
      fontFamily: "Inter_700Bold",
      fontSize: 9,
      color: colors.destructiveForeground,
    },
    summaryCard: {
      flexDirection: "row",
      backgroundColor: colors.card,
      borderRadius: colors.radiusCard,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
      marginBottom: 14,
    },
    summaryAccent: {
      width: 5,
      backgroundColor: colors.primary,
    },
    summaryBody: {
      flex: 1,
      padding: 18,
    },
    summaryLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 6,
    },
    summaryAmountRow: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 6,
      marginBottom: 16,
    },
    summaryAmount: {
      fontFamily: "Inter_700Bold",
      fontSize: 28,
      color: colors.foreground,
    },
    summaryBudget: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    summaryStats: {
      flexDirection: "row",
      alignItems: "center",
    },
    summaryStat: {
      flex: 1,
      alignItems: "center",
    },
    summaryStatValue: {
      fontFamily: "Inter_700Bold",
      fontSize: 18,
      color: colors.foreground,
    },
    summaryStatLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    summaryStatDivider: {
      width: 1,
      height: 28,
      backgroundColor: colors.border,
    },
    pendingBanner: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: colors.warningSoft,
      borderWidth: 1,
      borderColor: `${colors.warning}40`,
      borderRadius: colors.radius,
      paddingVertical: 11,
      paddingHorizontal: 14,
      marginBottom: 16,
    },
    pendingIcon: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: `${colors.warning}26`,
      alignItems: "center",
      justifyContent: "center",
    },
    pendingText: {
      flex: 1,
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    pendingCta: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.warning,
    },
    quickRow: {
      flexDirection: "row",
      justifyContent: "space-around",
      marginBottom: 22,
    },
    quickAction: {
      alignItems: "center",
      gap: 8,
      flex: 1,
    },
    quickCircle: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    quickCirclePrimary: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    quickBadge: {
      position: "absolute",
      top: -2,
      right: -2,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: colors.destructive,
      borderWidth: 2,
      borderColor: colors.background,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 3,
    },
    quickBadgeText: {
      fontFamily: "Inter_700Bold",
      fontSize: 9,
      color: colors.destructiveForeground,
    },
    quickLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 17,
      color: colors.foreground,
      marginBottom: 12,
    },
    filterScroll: {
      flexGrow: 0,
      marginHorizontal: -16,
    },
    filterBar: {
      flexDirection: "row",
      paddingHorizontal: 16,
      gap: 8,
    },
    filterChip: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
    },
    filterChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    filterText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    filterTextActive: { color: colors.primaryForeground },
  });
}
