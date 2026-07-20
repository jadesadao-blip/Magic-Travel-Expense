import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetCurrentUser,
  useListTrips,
  useTransitionTripStatus,
  getListTripsQueryKey,
  getInfiniteListTripsQueryKey,
  getGetDashboardQueryKey,
  type Trip,
} from "@workspace/api-client-react";
import { useColors } from "@/hooks/useColors";
import { SkeletonBone } from "@/components/SkeletonBone";
import { AndroidActionSheet } from "@/components/AndroidActionSheet";
import { formatLak, statusColor } from "@/utils/trip";
import { useI18n } from "@/i18n";

function WaitingCardSkeleton() {
  const colors = useColors();
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: colors.radiusCard,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 16,
        marginBottom: 12,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <SkeletonBone height={16} width="55%" />
        <SkeletonBone height={20} width={70} />
      </View>
      <SkeletonBone height={12} width="40%" style={{ marginTop: 10 }} />
      <SkeletonBone height={20} width={120} style={{ marginTop: 12 }} />
      <SkeletonBone
        height={1}
        width="100%"
        style={{ marginTop: 14, borderRadius: 0 }}
      />
      <SkeletonBone height={13} width="35%" style={{ marginTop: 12 }} />
    </View>
  );
}

export default function WaitingScreen() {
  const colors = useColors();
  const { t } = useI18n();
  const waiting = t.waiting;
  const home = t.home;
  const PAYMENT_OPTIONS = [
    { label: home.paymentOptions.cash, value: "CASH" as const },
    { label: home.paymentOptions.bankTransfer, value: "BANK_TRANSFER" as const },
    { label: home.paymentOptions.salaryDeduction, value: "SALARY_DEDUCTION" as const },
  ];
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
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

  const submittedTrips = useMemo<Trip[]>(
    () => (wantsSubmitted ? (submittedQuery.data?.data ?? []) : []),
    [wantsSubmitted, submittedQuery.data],
  );
  const approvedTrips = useMemo<Trip[]>(
    () => (wantsApproved ? (approvedQuery.data?.data ?? []) : []),
    [wantsApproved, approvedQuery.data],
  );

  // Build a single render list of typed rows: a pill section header followed by
  // its trip cards. Only non-empty groups contribute a header, so the list
  // reads as clean sections without empty placeholders.
  type Row =
    | { kind: "header"; status: "SUBMITTED" | "APPROVED"; count: number }
    | { kind: "trip"; trip: Trip };

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (submittedTrips.length > 0) {
      out.push({ kind: "header", status: "SUBMITTED", count: submittedTrips.length });
      for (const t of submittedTrips) out.push({ kind: "trip", trip: t });
    }
    if (approvedTrips.length > 0) {
      out.push({ kind: "header", status: "APPROVED", count: approvedTrips.length });
      for (const t of approvedTrips) out.push({ kind: "trip", trip: t });
    }
    return out;
  }, [submittedTrips, approvedTrips]);

  const totalCount = submittedTrips.length + approvedTrips.length;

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

  // --- Inline approve / reject / settle (mirrors the Home dashboard flow) ---
  const [clearSheetTripId, setClearSheetTripId] = useState<number | null>(null);
  const [clearSheetVisible, setClearSheetVisible] = useState(false);
  const [rejectSheetTripId, setRejectSheetTripId] = useState<number | null>(null);
  const [rejectSheetVisible, setRejectSheetVisible] = useState(false);
  const [rejectNote, setRejectNote] = useState("");

  const { mutate: transitionStatus, isPending: isTransitioning } =
    useTransitionTripStatus({
      mutation: {
        onSuccess: () => {
          // The trip leaves whichever queue it was in, so refresh the visible
          // lists plus the home dashboard / tab badge sources.
          void queryClient.invalidateQueries({
            queryKey: getListTripsQueryKey({ status: "SUBMITTED" as never }),
          });
          void queryClient.invalidateQueries({
            queryKey: getListTripsQueryKey({ status: "APPROVED" as never }),
          });
          void queryClient.invalidateQueries({
            queryKey: getInfiniteListTripsQueryKey(),
          });
          void queryClient.invalidateQueries({
            queryKey: getGetDashboardQueryKey(),
          });
        },
      },
    });

  const effectivePlatform = () =>
    typeof globalThis !== "undefined" &&
    (globalThis as unknown as Record<string, string>).__testPlatform
      ? (globalThis as unknown as Record<string, string>).__testPlatform
      : Platform.OS;

  function handleApprove(tripId: number) {
    transitionStatus({ tripId, data: { status: "APPROVED" } });
  }

  function handleReject(tripId: number) {
    if (effectivePlatform() === "ios") {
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
    if (effectivePlatform() === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: home.paymentMethodTitle,
          options: home.paymentSheetOptions,
          cancelButtonIndex: 0,
        },
        (idx) => {
          if (idx === 0) {
            setClearSheetTripId(null);
            return;
          }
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
        <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <WaitingCardSkeleton key={i} />
          ))}
        </View>
      ) : totalCount === 0 ? (
        <View style={[s.empty, { paddingTop: 60 }]}>
          <View style={s.emptyIcon}>
            <Feather name="inbox" size={36} color={colors.mutedForeground} />
          </View>
          <Text style={s.emptyTitle}>{waiting.emptyTitle}</Text>
          <Text style={s.emptySub}>{waiting.emptySub}</Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) =>
            row.kind === "header" ? `h-${row.status}` : `t-${row.trip.id}`
          }
          showsVerticalScrollIndicator={false}
          onRefresh={refetch}
          refreshing={isRefetching}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: bottomPad + 100,
            paddingTop: 4,
          }}
          renderItem={({ item: row }) => {
            if (row.kind === "header") {
              const tint = statusColor(row.status, colors);
              return (
                <View style={s.sectionHeader}>
                  <View style={[s.sectionPill, { backgroundColor: `${tint}1A` }]}>
                    <View style={[s.sectionDot, { backgroundColor: tint }]} />
                    <Text style={[s.sectionPillText, { color: tint }]}>
                      {row.status === "SUBMITTED"
                        ? waiting.sectionSubmitted
                        : waiting.sectionApproved}
                    </Text>
                  </View>
                  <View style={s.sectionCount}>
                    <Text style={s.sectionCountText}>{row.count}</Text>
                  </View>
                </View>
              );
            }

            const item = row.trip;
            const showApproveReject = isManager && item.status === "SUBMITTED";
            const showClear = isFinance && item.status === "APPROVED";
            return (
              <Pressable
                style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}
                onPress={() => router.push(`/trip/${item.id}`)}
                testID={`waiting-card-${item.id}`}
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
                      {(home.statusLabels as Record<string, string>)[
                        item.status
                      ] ?? item.status}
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

                {(showApproveReject || showClear) && (
                  <View style={s.actionRow}>
                    {showApproveReject && (
                      <>
                        <Pressable
                          testID={`btn-approve-trip-${item.id}`}
                          style={({ pressed }) => [
                            s.actionBtn,
                            s.actionBtnApprove,
                            (pressed || isTransitioning) && { opacity: 0.7 },
                          ]}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            handleApprove(item.id);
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
                          testID={`btn-reject-trip-${item.id}`}
                          style={({ pressed }) => [
                            s.actionBtn,
                            s.actionBtnReject,
                            (pressed || isTransitioning) && { opacity: 0.7 },
                          ]}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            handleReject(item.id);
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
                        testID={`btn-clear-trip-${item.id}`}
                        style={({ pressed }) => [
                          s.actionBtn,
                          s.actionBtnClear,
                          (pressed || isTransitioning) && { opacity: 0.7 },
                        ]}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleClear(item.id);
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
          }}
        />
      )}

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
                disabled={isTransitioning}
                style={({ pressed }) => ({
                  flex: 1,
                  paddingVertical: 13,
                  borderRadius: colors.radius,
                  backgroundColor: colors.destructive,
                  alignItems: "center",
                  opacity: pressed || isTransitioning ? 0.7 : 1,
                })}
              >
                <Text
                  style={{
                    fontFamily: "NotoSansLao_600SemiBold",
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
    sectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 8,
      marginBottom: 12,
    },
    sectionPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    sectionDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    sectionPillText: {
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 13,
    },
    sectionCount: {
      minWidth: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.secondary,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 6,
    },
    sectionCountText: {
      fontFamily: "Inter_700Bold",
      fontSize: 11,
      color: colors.mutedForeground,
    },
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
    actionRow: {
      flexDirection: "row",
      gap: 8,
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    actionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 9,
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
