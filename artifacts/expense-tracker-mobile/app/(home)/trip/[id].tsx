import {
  useGetTrip,
  useGetTripTimeline,
  useDeleteExpense,
  useTransitionTripStatus,
  useGetTripSummary,
  useGetCurrentUser,
  getGetTripQueryKey,
  getGetTripTimelineQueryKey,
  getGetTripSummaryQueryKey,
  customFetch,
  getInfiniteListTripsQueryKey,
} from "@workspace/api-client-react";
import type { Expense, TripDetail, TripSummarySettlement } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { formatLocalDate } from "@/utils/date";
import { AddExpenseSheet } from "@/components/AddExpenseSheet";
import { AndroidActionSheet } from "@/components/AndroidActionSheet";
import { TripDetailSkeleton } from "@/components/TripDetailSkeleton";

const HINT_KEY = "hint_longpress_expense_shown";
const HINT_DURATION_MS = 4000;

const CATEGORY_DOT_COLORS = [
  "#3B82F6",
  "#8B5CF6",
  "#F59E0B",
  "#10B981",
  "#F43F5E",
  "#06B6D4",
  "#F97316",
  "#EC4899",
  "#14B8A6",
  "#6366F1",
];

function buildCategoryColorMap(trip: Pick<TripDetail, "categories">): Map<number, string> {
  const map = new Map<number, string>();
  if (!trip.categories) return map;
  trip.categories.forEach((cat, idx) => {
    map.set(cat.id, CATEGORY_DOT_COLORS[idx % CATEGORY_DOT_COLORS.length]);
  });
  return map;
}


function formatLakCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}₭${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}₭${Math.round(abs / 1_000)}K`;
  return `${sign}₭${Math.round(abs).toLocaleString("en-US")}`;
}


function LongPressHint({ colors }: { colors: ReturnType<typeof import("@/hooks/useColors").useColors> }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const [visible, setVisible] = useState(false);

  const dismiss = useCallback(() => {
    Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver: true }).start(() =>
      setVisible(false)
    );
    AsyncStorage.setItem(HINT_KEY, "1");
  }, [opacity]);

  useEffect(() => {
    AsyncStorage.getItem(HINT_KEY).then((val) => {
      if (val) return;
      setVisible(true);
      Animated.timing(opacity, { toValue: 1, duration: 300, useNativeDriver: true }).start();
      const timer = setTimeout(dismiss, HINT_DURATION_MS);
      return () => clearTimeout(timer);
    });
  }, [dismiss, opacity]);

  if (!visible) return null;

  return (
    <Pressable onPress={dismiss}>
      <Animated.View
        style={{
          opacity,
          marginTop: 8,
          marginBottom: 4,
          marginHorizontal: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          backgroundColor: colors.accent,
          borderRadius: colors.radius,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Feather name="info" size={14} color={colors.mutedForeground} />
        <Text
          style={{
            fontFamily: "NotoSansLao_400Regular",
            fontSize: 12,
            color: colors.mutedForeground,
            flex: 1,
          }}
        >
          ກົດຄ້າງໃສ່ລາຍຈ່າຍເພື່ອແກ້ໄຂ ຫຼື ລຶບ
        </Text>
        <Feather name="x" size={13} color={colors.mutedForeground} />
      </Animated.View>
    </Pressable>
  );
}

function formatLak(amount: number): string {
  return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
}

function formatAmount(amount: number, currency: string): string {
  if (currency === "LAK") return formatLak(amount);
  return `${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

function getCurrencySymbol(c: string): string {
  const m: Record<string, string> = {
    LAK: "₭", USD: "$", THB: "฿", EUR: "€", CNY: "¥",
    SGD: "S$", KRW: "₩", JPY: "¥", VND: "₫", MYR: "RM", GBP: "£",
  };
  return m[c] ?? c;
}

function formatAmountDecimals(amount: number, currency: string): string {
  const noDecimals = ["LAK", "VND", "KRW", "JPY"].includes(currency);
  return amount.toLocaleString("en-US", {
    maximumFractionDigits: noDecimals ? 0 : 2,
    minimumFractionDigits: 0,
  });
}

function SettlementBanner({
  settlement,
  currency,
  onViewFull,
  colors,
}: {
  settlement: NonNullable<TripSummarySettlement>;
  currency: string;
  onViewFull: () => void;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const direction =
    (settlement.settlementAmount ?? 0) > 0
      ? "REIMBURSE"
      : (settlement.settlementAmount ?? 0) < 0
      ? "RETURN"
      : "SETTLED";
  const directionColor =
    direction === "REIMBURSE"
      ? colors.warning
      : direction === "RETURN"
      ? colors.success
      : colors.mutedForeground;
  const directionLabel =
    direction === "REIMBURSE"
      ? "ບໍລິສັດຈ່າຍຄືນໃຫ້"
      : direction === "RETURN"
      ? "ສົ່ງເງິນຄືນບໍລິສັດ"
      : "ຕ່ຽງກັນ";

  const fcyCode = settlement.fcyCode;
  const hasUsd = (settlement.advanceUsd ?? 0) > 0;
  const hasFcy = (settlement.advanceFcy ?? 0) > 0 && fcyCode;

  return (
    <View
      testID="settlement-banner"
      style={{
        marginHorizontal: 16,
        marginBottom: 16,
        backgroundColor: colors.card,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 16,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12, gap: 8 }}>
        <View
          style={{
            backgroundColor: colors.success + "22",
            borderRadius: 4,
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <Text
            style={{
              fontFamily: "NotoSansLao_700Bold",
              fontSize: 11,
              color: colors.success,
              letterSpacing: 0.5,
            }}
          >
            ສຳເລັດການສະສາງ
          </Text>
        </View>
        <Text
          style={{
            fontFamily: "NotoSansLao_400Regular",
            fontSize: 12,
            color: colors.mutedForeground,
            flex: 1,
          }}
        >
          ສະຫຼຸບການສະສາງ
        </Text>
      </View>

      {hasUsd && (
        <View style={{ marginBottom: 8 }}>
          <Text
            style={{
              fontFamily: "NotoSansLao_500Medium",
              fontSize: 11,
              color: colors.mutedForeground,
              marginBottom: 4,
            }}
          >
            💵 USD
          </Text>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>ໄດ້</Text>
              <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 13, color: colors.foreground }} testID="banner-advance-usd">
                ${formatAmountDecimals(settlement.advanceUsd ?? 0, "USD")}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>ແລກໄປ</Text>
              <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 13, color: colors.warning }} testID="banner-exchanged-usd">
                ${formatAmountDecimals(settlement.exchangedUsd ?? 0, "USD")}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>ຍັງເຫຼືອ</Text>
              <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 13, color: colors.success }} testID="banner-remaining-usd">
                ${formatAmountDecimals(settlement.remainingUsd ?? 0, "USD")}
              </Text>
            </View>
          </View>
        </View>
      )}

      {hasFcy && fcyCode && (
        <View style={{ marginBottom: 8 }}>
          <Text
            style={{
              fontFamily: "NotoSansLao_500Medium",
              fontSize: 11,
              color: colors.mutedForeground,
              marginBottom: 4,
            }}
          >
            🌏 {fcyCode}
          </Text>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>ໄດ້</Text>
              <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 13, color: colors.foreground }} testID="banner-advance-fcy">
                {getCurrencySymbol(fcyCode)}{formatAmountDecimals(settlement.advanceFcy ?? 0, fcyCode)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>ໃຊ້</Text>
              <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 13, color: colors.warning }} testID="banner-spent-fcy">
                {getCurrencySymbol(fcyCode)}{formatAmountDecimals(settlement.spentFcy ?? 0, fcyCode)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>ຍັງເຫຼືອ</Text>
              <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 13, color: colors.success }} testID="banner-remaining-fcy">
                {getCurrencySymbol(fcyCode)}{formatAmountDecimals(settlement.remainingFcy ?? 0, fcyCode)}
              </Text>
            </View>
          </View>
        </View>
      )}

      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 10 }} />

      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <View>
          <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>
            ຍອດສຸດທິ ({currency})
          </Text>
          <Text
            style={{
              fontFamily: "NotoSansLao_700Bold",
              fontSize: 15,
              color: directionColor,
            }}
            testID="banner-settlement-amount"
          >
            {Math.round(Math.abs(settlement.settlementAmount ?? 0)).toLocaleString("en-US")} {currency}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
            <Text style={{ fontFamily: "NotoSansLao_500Medium", fontSize: 11, color: directionColor }}>
              {directionLabel}
            </Text>
            {direction !== "SETTLED" && (
              <View
                testID="banner-direction"
                // @ts-expect-error dataSet is a RN Web passthrough for data-* e2e assertions
                dataSet={{ direction }}
                style={{
                  backgroundColor: directionColor + "22",
                  borderRadius: 3,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                }}
              >
                <Text
                  style={{
                    fontFamily: "NotoSansLao_700Bold",
                    fontSize: 10,
                    color: directionColor,
                    letterSpacing: 0.5,
                  }}
                >
                  {direction}
                </Text>
              </View>
            )}
          </View>
        </View>
        <Pressable
          testID="btn-view-full-settlement"
          onPress={onViewFull}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ fontFamily: "NotoSansLao_500Medium", fontSize: 13, color: colors.primary }}>
            ລາຍລະອຽດ
          </Text>
          <Feather name="arrow-right" size={14} color={colors.primary} />
        </Pressable>
      </View>
    </View>
  );
}

function ExpenseRow({
  expense,
  onPress,
  onLongPress,
  isDeleting,
  categoryColor,
  testID,
  dailyBudget,
  isOverBudget,
}: {
  expense: Expense;
  onPress: () => void;
  onLongPress: () => void;
  isDeleting?: boolean;
  categoryColor?: string;
  testID?: string;
  dailyBudget?: number;
  isOverBudget?: boolean;
}) {
  const colors = useColors();

  const expensePct =
    dailyBudget && dailyBudget > 0 ? expense.amountLak / dailyBudget : 0;
  const isCritical = expensePct > 0.8;
  const isHigh = !isCritical && expensePct > 0.5;
  const impactColor = isCritical
    ? colors.destructive
    : isHigh
    ? colors.warning
    : undefined;

  const s = StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      ...(impactColor
        ? {
            backgroundColor: impactColor + "22",
            borderLeftWidth: 3,
            borderLeftColor: impactColor,
            paddingLeft: 8,
            marginHorizontal: -8,
            paddingHorizontal: 8,
          }
        : {}),
    },
    icon: {
      width: 36,
      height: 36,
      borderRadius: colors.radius,
      backgroundColor: expense.isNoBill ? colors.secondary : colors.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    desc: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
      flex: 1,
    },
    sub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      flex: 1,
    },
    amount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
      textAlign: "right",
    },
    lak: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      textAlign: "right",
    },
  });

  return (
    <Pressable
      style={[s.row, isDeleting && { opacity: 0.5 }]}
      onPress={isDeleting ? undefined : onPress}
      onLongPress={isDeleting ? undefined : onLongPress}
      delayLongPress={400}
      disabled={isDeleting}
      accessibilityState={{ disabled: isDeleting }}
      testID={testID}
    >
      <View style={s.icon}>
        {isDeleting ? (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            testID={`expense-row-spinner-${expense.id}`}
          />
        ) : (
          <Feather
            name={expense.isNoBill ? "file-text" : "file"}
            size={16}
            color={expense.isNoBill ? colors.mutedForeground : colors.primary}
          />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {expense.isAutoGenerated && (
            <Feather
              name="lock"
              size={11}
              color={colors.mutedForeground}
              testID={`expense-auto-lock-${expense.id}`}
            />
          )}
          <Text style={s.desc} numberOfLines={1}>
            {expense.description}
          </Text>
        </View>
        {expense.isAutoGenerated && (
          <Text
            style={{
              fontFamily: "NotoSansLao_500Medium",
              fontSize: 10,
              color: "#d97706",
            }}
          >
            ອັດຕະໂນມັດ
          </Text>
        )}
        {expense.remark ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {categoryColor && (
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: categoryColor,
                }}
              />
            )}
            <Text style={s.sub} numberOfLines={1}>
              {expense.remark}
            </Text>
            {isOverBudget && (
              <View
                testID={`expense-over-budget-badge-${expense.id}`}
                style={{
                  backgroundColor: colors.destructive + "22",
                  borderRadius: 4,
                  paddingHorizontal: 5,
                  paddingVertical: 1,
                  borderWidth: 1,
                  borderColor: colors.destructive + "66",
                }}
              >
                <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 9, color: colors.destructive }}>
                  ເກີນງົບ
                </Text>
              </View>
            )}
          </View>
        ) : expense.categoryName ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {categoryColor && (
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: categoryColor,
                }}
              />
            )}
            <Text style={s.sub}>{expense.categoryName}</Text>
            {isOverBudget && (
              <View
                testID={`expense-over-budget-badge-${expense.id}`}
                style={{
                  backgroundColor: colors.destructive + "22",
                  borderRadius: 4,
                  paddingHorizontal: 5,
                  paddingVertical: 1,
                  borderWidth: 1,
                  borderColor: colors.destructive + "66",
                }}
              >
                <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 9, color: colors.destructive }}>
                  ເກີນງົບ
                </Text>
              </View>
            )}
          </View>
        ) : null}
      </View>
      <View>
        <Text
          style={s.amount}
          testID={expense.currency === "LAK" ? `expense-amount-lak-${expense.id}` : undefined}
        >
          {formatAmount(expense.amountPaid, expense.currency)}
        </Text>
        {expense.currency !== "LAK" && (
          <Text testID={`expense-amount-lak-${expense.id}`} style={s.lak}>{formatLak(expense.amountLak)}</Text>
        )}
      </View>
    </Pressable>
  );
}

interface TripStatusHistoryItem {
  id: number;
  tripId: number;
  fromStatus: string;
  toStatus: string;
  changedByName: string;
  createdAt: string;
  note?: string | null;
}

const STATUS_LABELS: Record<string, string> = {
  DRAFT:     "ຮ່າງ",
  ACTIVE:    "ກຳລັງເດີນທາງ",
  SUBMITTED: "ລໍຖ້າອະນຸມັດ",
  APPROVED:  "ລໍຖ້າສະສາງ",
  CLEARED:   "ສະສາງສຳເລັດ",
  REJECTED:  "ຕ້ອງແກ້ໄຂ",
};

function statusColor(
  status: string,
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>,
): string {
  switch (status) {
    case "ACTIVE":    return colors.primary;
    case "SUBMITTED": return colors.warning;
    case "APPROVED":  return "#FBBF24";
    case "CLEARED":   return colors.success;
    case "REJECTED":  return colors.destructive;
    default:          return colors.mutedForeground;
  }
}

function StatusHistoryEntry({
  item,
  isNewest,
  colors,
}: {
  item: TripStatusHistoryItem;
  isNewest: boolean;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const opacity    = useRef(new Animated.Value(isNewest ? 0 : 1)).current;
  const translateY = useRef(new Animated.Value(isNewest ? -6 : 0)).current;
  const bgOpacity  = useRef(new Animated.Value(isNewest ? 1 : 0)).current;

  useEffect(() => {
    if (!isNewest) return;
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 500,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(bgOpacity, {
        toValue: 0,
        duration: 800,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
      }),
    ]).start();
  }, []);

  const formattedDate = (() => {
    try {
      const raw = item.createdAt.includes("T") ? item.createdAt : item.createdAt + "T00:00:00";
      const d = new Date(raw);
      const dd   = String(d.getDate()).padStart(2, "0");
      const mm   = String(d.getMonth() + 1).padStart(2, "0");
      const yyyy = d.getFullYear();
      const hh   = String(d.getHours()).padStart(2, "0");
      const min  = String(d.getMinutes()).padStart(2, "0");
      return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    } catch {
      return item.createdAt;
    }
  })();

  const fromLabel = STATUS_LABELS[item.fromStatus] ?? item.fromStatus;
  const toLabel   = STATUS_LABELS[item.toStatus]   ?? item.toStatus;
  const fromClr   = statusColor(item.fromStatus, colors);
  const toClr     = statusColor(item.toStatus, colors);

  const bgColor = bgOpacity.interpolate({
    inputRange:  [0, 1],
    outputRange: ["rgba(232,255,0,0)", "rgba(232,255,0,0.12)"],
  });

  return (
    <Animated.View
      style={{
        opacity,
        transform: [{ translateY }],
        backgroundColor: bgColor,
        paddingVertical: 12,
        borderRadius: colors.radius,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
        <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 12, color: fromClr }}>{fromLabel}</Text>
        <Feather name="arrow-right" size={12} color={colors.mutedForeground} />
        <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 12, color: toClr }}>{toLabel}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <Text style={{ fontFamily: "NotoSansLao_500Medium", fontSize: 11, color: colors.foreground + "B3" }}>
          {item.changedByName}
        </Text>
        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>·</Text>
        <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground }}>
          {formattedDate}
        </Text>
      </View>
      {!!item.note && (
        <View
          style={{
            marginTop: 6,
            borderRadius: colors.radius,
            backgroundColor: colors.destructive + "14",
            borderWidth: 1,
            borderColor: colors.destructive + "33",
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <Text style={{ fontFamily: "NotoSansLao_400Regular", fontSize: 11, color: colors.mutedForeground, lineHeight: 16 }}>
            {item.note}
          </Text>
        </View>
      )}
    </Animated.View>
  );
}

export default function TripDetailScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const tripId = Number(id);
  const queryClient = useQueryClient();

  const [sheetVisible, setSheetVisible] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<number | null>(null);
  const [androidSheet, setAndroidSheet] = useState<{
    visible: boolean;
    expense: Expense | null;
  }>({ visible: false, expense: null });
  const [rejectNoteVisible, setRejectNoteVisible] = useState(false);
  const [rejectNoteInput, setRejectNoteInput] = useState("");
  const [clearModalVisible, setClearModalVisible] = useState(false);
  const [clearPaymentMethod, setClearPaymentMethod] = useState<"CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION" | "">("");

  const {
    data: trip,
    isLoading: tripLoading,
    refetch: refetchTrip,
  } = useGetTrip(tripId);

  const {
    data: timeline,
    isLoading: timelineLoading,
    refetch: refetchTimeline,
    isRefetching,
  } = useGetTripTimeline(tripId);

  const { data: currentUser } = useGetCurrentUser();
  const canDeleteAuto =
    currentUser?.role === "ADMIN" ||
    currentUser?.role === "SUPER_ADMIN" ||
    currentUser?.role === "FINANCE";
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const isManager = currentUser?.role === "PRESIDENT" || currentUser?.role === "ADMIN" || isSuperAdmin;
  const isFinance = currentUser?.role === "FINANCE" || currentUser?.role === "ADMIN" || isSuperAdmin;

  const isCleared = trip?.status === "CLEARED";
  const isSubmittable = trip?.status === "ACTIVE" || trip?.status === "DRAFT";
  const { data: summary } = useGetTripSummary(tripId, {
    query: {
      queryKey: getGetTripSummaryQueryKey(tripId),
      enabled: isCleared || isSubmittable,
    },
  });

  const { data: statusHistory = [] } = useQuery<TripStatusHistoryItem[]>({
    queryKey: ["trip-status-history", tripId],
    enabled: !!tripId,
    refetchInterval: 10_000,
    queryFn: () => customFetch<TripStatusHistoryItem[]>(`/api/trips/${tripId}/history`),
  });

  const latestRejectionNote = useMemo(() => {
    const entries = statusHistory.filter(
      (item) => item.toStatus === "REJECTED" && item.note,
    );
    return entries.length > 0 ? (entries[entries.length - 1].note ?? null) : null;
  }, [statusHistory]);

  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showStatusToast = useCallback(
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

  const { mutate: transitionStatus, isPending: isTransitioning } = useTransitionTripStatus({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(tripId) });
        queryClient.invalidateQueries({ queryKey: getInfiniteListTripsQueryKey() });
        const toStatus = (variables as { data: { status: string } }).data.status;
        showStatusToast(STATUS_LABELS[toStatus] ?? toStatus);
      },
      onError: () => {
        Alert.alert("ຂໍ້ຜິດພາດ", "ບໍ່ສາມາດປ່ຽນສະຖານະໄດ້");
      },
    },
  });

  const { mutate: deleteExpense } = useDeleteExpense({
    mutation: {
      onSuccess: () => {
        setDeletingExpenseId(null);
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(tripId) });
        queryClient.invalidateQueries({
          queryKey: getGetTripTimelineQueryKey(tripId),
        });
        queryClient.invalidateQueries({
          queryKey: getGetTripSummaryQueryKey(tripId),
        });
        queryClient.invalidateQueries({
          queryKey: getInfiniteListTripsQueryKey(),
        });
        if (Platform.OS !== "web") {
          Alert.alert("ສຳເລັດ", "ລຶບລາຍຈ່າຍແລ້ວ");
        }
      },
      onError: () => {
        setDeletingExpenseId(null);
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(tripId) });
        queryClient.invalidateQueries({
          queryKey: getGetTripTimelineQueryKey(tripId),
        });
        queryClient.invalidateQueries({
          queryKey: getGetTripSummaryQueryKey(tripId),
        });
        queryClient.invalidateQueries({
          queryKey: getInfiniteListTripsQueryKey(),
        });
        if (Platform.OS === "web") {
          window.alert("ບໍ່ສາມາດລຶບລາຍຈ່າຍໄດ້");
        } else {
          Alert.alert("ຂໍ້ຜິດພາດ", "ບໍ່ສາມາດລຶບລາຍຈ່າຍໄດ້");
        }
      },
    },
  });

  function handleRejectPress() {
    setRejectNoteInput("");
    setRejectNoteVisible(true);
  }

  function confirmReject() {
    setRejectNoteVisible(false);
    transitionStatus({
      tripId,
      data: { status: "REJECTED", reason: rejectNoteInput.trim() || undefined },
    });
  }

  function confirmClear() {
    if (!clearPaymentMethod) return;
    setClearModalVisible(false);
    transitionStatus({
      tripId,
      data: { status: "CLEARED", paymentMethod: clearPaymentMethod },
    });
  }

  function handleDeletePress(expense: Expense) {
    if (expense.isAutoGenerated && !canDeleteAuto) {
      const msg = "ອັດຕາກິນອັດຕະໂນມັດ ລຶບໄດ້ສະເພາະ Admin/ການເງິນ";
      if (Platform.OS === "web") {
        window.alert(msg);
      } else {
        Alert.alert("ບໍ່ສາມາດລຶບໄດ້", msg);
      }
      return;
    }
    // In Playwright/web test environments Alert.alert is a no-op stub
    // (react-native-web ships an empty implementation). When the test sets
    // globalThis.__testSkipDeleteConfirm we bypass the dialog and execute
    // the delete directly so the full action-sheet → mutation chain can be
    // exercised. This flag is never set in production builds.
    if (
      typeof globalThis !== "undefined" &&
      (globalThis as unknown as Record<string, unknown>)
        .__testSkipDeleteConfirm
    ) {
      setDeletingExpenseId(expense.id);
      deleteExpense({ expenseId: expense.id });
      return;
    }
    if (Platform.OS === "web") {
      const confirmed = window.confirm(
        `ທ່ານຕ້ອງການລຶບ "${expense.description}" ແທ້ບໍ?`
      );
      if (confirmed) {
        setDeletingExpenseId(expense.id);
        deleteExpense({ expenseId: expense.id });
      }
      return;
    }
    Alert.alert(
      "ລຶບລາຍຈ່າຍ",
      `ທ່ານຕ້ອງການລຶບ "${expense.description}" ແທ້ບໍ?`,
      [
        { text: "ຍົກເລີກ", style: "cancel" },
        {
          text: "ລຶບ",
          style: "destructive",
          onPress: () => {
            setDeletingExpenseId(expense.id);
            deleteExpense({ expenseId: expense.id });
          },
        },
      ]
    );
  }

  function handleLongPressMenu(expense: Expense) {
    const effectivePlatform =
      typeof globalThis !== "undefined" &&
      (globalThis as unknown as Record<string, string>).__testPlatform
        ? (globalThis as unknown as Record<string, string>).__testPlatform
        : Platform.OS;

    if (effectivePlatform === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: expense.description,
          options: ["ຍົກເລີກ", "ແກ້ໄຂ", "ລຶບ"],
          cancelButtonIndex: 0,
          destructiveButtonIndex: 2,
        },
        (buttonIndex) => {
          if (buttonIndex === 1) {
            setEditingExpense(expense);
          } else if (buttonIndex === 2) {
            handleDeletePress(expense);
          }
        }
      );
    } else if (effectivePlatform === "android") {
      setAndroidSheet({ visible: true, expense });
    } else {
      if (Platform.OS === "web") {
        // On web, react-native-web Alert.alert is a no-op stub so we use
        // window.confirm instead.  The first dialog is the action-sheet analog
        // (OK = Delete, Cancel = dismiss without action).  If the user accepts,
        // handleDeletePress shows a second confirm for final confirmation.
        const wantDelete = window.confirm(
          `${expense.description}\n\nລຶບລາຍຈ່າຍນີ້?`
        );
        if (wantDelete) {
          handleDeletePress(expense);
        }
      } else {
        Alert.alert(
          expense.description,
          undefined,
          [
            { text: "ຍົກເລີກ", style: "cancel" },
            { text: "ແກ້ໄຂ", onPress: () => setEditingExpense(expense) },
            {
              text: "ລຶບ",
              style: "destructive",
              onPress: () => handleDeletePress(expense),
            },
          ]
        );
      }
    }
  }

  useEffect(() => {
    if (trip) {
      navigation.setOptions({ title: trip.tripName });
    }
  }, [trip, navigation]);

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const s = makeStyles(colors);

  const categoryColorMap = useMemo(
    () => (trip ? buildCategoryColorMap(trip) : new Map<number, string>()),
    [trip],
  );

  const overBudgetCategoryIds = useMemo(() => {
    const s = new Set<number>();
    (trip?.categories ?? []).forEach((cat) => {
      if (cat.spentAmount > cat.allocatedAmountLak) {
        s.add(cat.id);
      }
    });
    return s;
  }, [trip]);

  const isLoading = tripLoading || timelineLoading;

  if (isLoading) {
    return <TripDetailSkeleton />;
  }

  if (!trip) {
    return (
      <View style={s.center}>
        <Text style={s.errorText}>ບໍ່ພົບຂໍ້ມູນ</Text>
      </View>
    );
  }

  const pct =
    trip.totalBudget > 0
      ? Math.min(trip.totalSpent / trip.totalBudget, 1)
      : 0;
  const isOver = trip.totalSpent > trip.totalBudget;
  const budgetPct = trip.totalBudget > 0 ? Math.round((trip.totalSpent / trip.totalBudget) * 100) : 0;
  const barColor = isOver
    ? colors.destructive
    : pct > 0.85
    ? colors.warning
    : colors.success;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: bottomPad + 100 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => {
              refetchTrip();
              refetchTimeline();
            }}
            tintColor={colors.primary}
          />
        }
      >
        <View style={s.brandedHeader}>
          <View style={s.badge}>
            <Text style={s.badgeText}>MT</Text>
          </View>
          <Text style={s.appName}>MagicTravel</Text>
          <Text style={s.tripTitle}>{trip.tripName}</Text>
          {trip.destination ? (
            <Text style={s.tripSubtitle}>{trip.destination}</Text>
          ) : (
            <Text style={s.tripSubtitle}>{trip.startDate} → {trip.endDate}</Text>
          )}
        </View>

        <View style={s.overview}>
          <View style={s.overviewRow}>
            <View>
              <Text style={s.overviewLabel}>ໃຊ້ຈ່າຍແລ້ວ</Text>
              <Text testID="trip-total-lak" style={s.overviewSpent}>{formatLak(trip.totalSpent)}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={s.overviewLabel}>ງົບປະມານ</Text>
              <Text style={s.overviewBudget}>
                {formatLak(trip.totalBudget)}
              </Text>
            </View>
          </View>
          <View style={s.progressBg}>
            <View
              style={[
                s.progressFill,
                {
                  width: `${pct * 100}%` as `${number}%`,
                  backgroundColor: barColor,
                },
              ]}
            />
          </View>
          {trip.totalBudget > 0 && (
            <View
              testID="budget-pct-row"
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <Text
                testID="budget-pct-label"
                style={{
                  fontFamily: "NotoSansLao_700Bold",
                  fontSize: 12,
                  color: barColor,
                }}
              >
                {budgetPct}% {isOver ? "ເກີນ" : "ຂອງງົບ"}
              </Text>
              <Text
                testID="budget-remaining-label"
                style={{
                  fontFamily: "NotoSansLao_400Regular",
                  fontSize: 12,
                  color: isOver ? colors.destructive : colors.success,
                }}
              >
                {isOver
                  ? `ເກີນ ${formatLakCompact(trip.totalSpent - trip.totalBudget)}`
                  : `ຍັງເຫຼືອ ${formatLakCompact(trip.totalBudget - trip.totalSpent)}`}
              </Text>
            </View>
          )}
          <View style={s.overviewFooter}>
            <Text style={s.overviewFooterText}>
              {trip.startDate} → {trip.endDate}
            </Text>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Pressable
                style={({ pressed }) => [s.summaryBtn, pressed && { opacity: 0.8 }]}
                onPress={() =>
                  router.push({
                    pathname: "/(home)/trip/exchange-log",
                    params: { tripId: tripId },
                  } as never)
                }
                testID="btn-exchange-log"
              >
                <Feather name="repeat" size={14} color={colors.primary} />
                <Text style={s.summaryBtnText}>ແລກເງິນ</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  s.summaryBtn,
                  pressed && { opacity: 0.8 },
                ]}
                onPress={() =>
                  router.push({
                    pathname: "/(home)/trip/summary",
                    params: { tripId: tripId },
                  } as never)
                }
              >
                <Text style={s.summaryBtnText}>ສະຫຼຸບ</Text>
                <Feather name="arrow-right" size={14} color={colors.primary} />
              </Pressable>
            </View>
          </View>
        </View>

        {trip.status === "REJECTED" && (
          <View testID="rejection-banner" style={s.rejectionBanner}>
            <View style={s.rejectionHeader}>
              <Feather name="alert-triangle" size={16} color={colors.destructive} />
              <Text style={s.rejectionTitle}>ຕ້ອງແກ້ໄຂ — Needs revision</Text>
            </View>
            {latestRejectionNote ? (
              <View style={s.rejectionNoteBox}>
                <Text style={s.rejectionNoteLabel}>ຄຳເຫັນຈາກຜູ້ອະນຸມັດ</Text>
                <Text testID="rejection-note-text" style={s.rejectionNoteText}>{latestRejectionNote}</Text>
              </View>
            ) : (
              <Text style={s.rejectionHint}>
                ກະລຸນາແກ້ໄຂລາຍການ ຫຼື ຂໍ້ມູນ ແລ້ວຍື່ນຂໍອະນຸມັດໃໝ່ອີກຄັ້ງ.
              </Text>
            )}
            <Pressable
              testID="btn-acknowledge-rejection"
              style={({ pressed }) => [s.rejectionBtn, pressed && { opacity: 0.8 }, isTransitioning && { opacity: 0.6 }]}
              onPress={() => transitionStatus({ tripId, data: { status: "ACTIVE" } })}
              disabled={isTransitioning}
            >
              <Feather name="rotate-ccw" size={15} color={colors.primaryForeground} />
              <Text style={s.rejectionBtnText}>ຮັບຊາບ ແລະ ໄປແກ້ໄຂ</Text>
            </Pressable>
          </View>
        )}

        {isCleared && summary?.settlement && (
          <SettlementBanner
            settlement={summary.settlement}
            currency={summary.baseCurrency}
            onViewFull={() =>
              router.push({
                pathname: "/(home)/trip/summary",
                params: { tripId },
              } as never)
            }
            colors={colors}
          />
        )}

        {(() => {
          const overBudgetCats = (trip.categories ?? []).filter(
            (cat) => cat.spentAmount > cat.allocatedAmountLak,
          );
          if (overBudgetCats.length === 0) return null;
          return (
            <View
              testID="over-budget-banner"
              style={{
                marginHorizontal: 16,
                marginBottom: 12,
                backgroundColor: colors.destructive + "12",
                borderRadius: colors.radius,
                borderWidth: 1,
                borderColor: colors.destructive + "55",
                paddingHorizontal: 14,
                paddingVertical: 12,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <Feather name="alert-triangle" size={16} color={colors.destructive} />
                <Text
                  style={{
                    fontFamily: "NotoSansLao_700Bold",
                    fontSize: 13,
                    color: colors.destructive,
                  }}
                >
                  ໝວດໝູ່ຕໍ່ໄປນີ້ເກີນງົບ
                </Text>
              </View>
              {overBudgetCats.map((cat) => (
                <View
                  key={cat.id}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 }}
                >
                  <View
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: colors.destructive,
                      marginLeft: 4,
                    }}
                  />
                  <Text
                    style={{
                      fontFamily: "NotoSansLao_400Regular",
                      fontSize: 12,
                      color: colors.destructive,
                      flex: 1,
                    }}
                  >
                    {cat.categoryName ?? "ໝວດທີ່ຖືກລຶບ"}
                    {cat.subItem ? ` (${cat.subItem})` : ""}
                  </Text>
                </View>
              ))}
            </View>
          );
        })()}

        {(() => {
          if (!trip.categories || trip.categories.length === 0) return null;
          const groups: {
            key: string;
            name: string;
            spent: number;
            allocLak: number;
          }[] = [];
          const idxMap = new Map<string, number>();
          trip.categories.forEach((cat) => {
            let gi = idxMap.get(cat.categoryName);
            if (gi === undefined) {
              gi = groups.length;
              idxMap.set(cat.categoryName, gi);
              groups.push({ key: cat.categoryName, name: cat.categoryName, spent: 0, allocLak: 0 });
            }
            groups[gi].spent += cat.spentAmount;
            groups[gi].allocLak += cat.allocatedAmountLak;
          });
          const totalSpent = groups.reduce((s, g) => s + g.spent, 0);
          const sortedGroups = [...groups].sort((a, b) => b.spent - a.spent);
          const maxSpent = sortedGroups[0]?.spent ?? 0;
          if (totalSpent === 0) return null;
          return (
            <View
              testID="category-breakdown"
              style={{
                marginHorizontal: 16,
                marginBottom: 16,
                backgroundColor: colors.card,
                borderRadius: colors.radius,
                borderWidth: 1,
                borderColor: colors.border,
                padding: 16,
              }}
            >
              <Text style={[s.sectionTitle, { marginBottom: 12 }]}>ສະຫຼຸບໝວດໝູ່</Text>
              {sortedGroups.map((g, idx) => {
                const pct = totalSpent > 0 ? (g.spent / totalSpent) * 100 : 0;
                const barWidth = maxSpent > 0 ? (g.spent / maxSpent) * 100 : 0;
                const isCatOver = g.spent > g.allocLak && g.allocLak > 0;
                const isCatWarn = !isCatOver && g.allocLak > 0 && g.spent / g.allocLak >= 0.8;
                const barColor = isCatOver
                  ? colors.destructive
                  : isCatWarn
                  ? colors.warning
                  : CATEGORY_DOT_COLORS[idx % CATEGORY_DOT_COLORS.length];
                return (
                  <View key={g.key} style={{ marginBottom: idx < sortedGroups.length - 1 ? 12 : 0 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 4, gap: 8 }}>
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: barColor,
                          flexShrink: 0,
                        }}
                      />
                      <Text
                        style={{
                          fontFamily: "NotoSansLao_500Medium",
                          fontSize: 13,
                          color: colors.foreground,
                          flex: 1,
                        }}
                        numberOfLines={1}
                      >
                        {g.name}
                      </Text>
                      {isCatOver && (
                        <View
                          style={{
                            backgroundColor: colors.destructive + "22",
                            borderRadius: 4,
                            paddingHorizontal: 5,
                            paddingVertical: 1,
                            borderWidth: 1,
                            borderColor: colors.destructive + "66",
                          }}
                        >
                          <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 9, color: colors.destructive }}>
                            ເກີນງົບ
                          </Text>
                        </View>
                      )}
                      <Text
                        style={{
                          fontFamily: "NotoSansLao_700Bold",
                          fontSize: 13,
                          color: isCatOver ? colors.destructive : colors.foreground,
                          textAlign: "right",
                        }}
                        testID={`cat-breakdown-amount-${idx + 1}`}
                      >
                        {formatLakCompact(g.spent)}
                      </Text>
                      <Text
                        style={{
                          fontFamily: "NotoSansLao_400Regular",
                          fontSize: 11,
                          color: colors.mutedForeground,
                          width: 36,
                          textAlign: "right",
                        }}
                        testID={`cat-breakdown-pct-${idx + 1}`}
                      >
                        {Math.round(pct)}%
                      </Text>
                    </View>
                    <View
                      style={{
                        height: 4,
                        backgroundColor: colors.border,
                        borderRadius: 2,
                        overflow: "hidden",
                      }}
                    >
                      <View
                        testID={`cat-breakdown-bar-${idx + 1}`}
                        style={{
                          height: 4,
                          borderRadius: 2,
                          width: `${barWidth}%` as `${number}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          );
        })()}

        {trip.categories && trip.categories.length > 0 && (
          <View style={{ paddingHorizontal: 16, marginBottom: 16 }}>
            <Text style={s.sectionTitle}>ໝວດໝູ່ງົບ</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {trip.categories.map((cat) => {
                  const catPctRaw =
                    cat.allocatedAmount > 0
                      ? cat.spentAmount / cat.allocatedAmount
                      : 0;
                  const catPct = Math.min(catPctRaw, 1);
                  const catOver = cat.spentAmount > cat.allocatedAmount;
                  const catBar = catOver
                    ? colors.destructive
                    : catPct > 0.85
                    ? colors.warning
                    : colors.success;

                  return (
                    <View key={cat.id} style={s.catCard}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2 }}>
                        <Text style={[s.catName, { marginBottom: 0, flex: 1 }]} numberOfLines={1}>
                          {cat.categoryName}
                        </Text>
                        {catOver && (
                          <View
                            style={{
                              backgroundColor: colors.destructive + "22",
                              borderRadius: 4,
                              paddingHorizontal: 5,
                              paddingVertical: 1,
                              borderWidth: 1,
                              borderColor: colors.destructive + "66",
                            }}
                          >
                            <Text style={{ fontFamily: "NotoSansLao_700Bold", fontSize: 9, color: colors.destructive }}>
                              ເກີນ
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text style={s.catSpent}>
                        {Math.round(cat.spentAmount).toLocaleString("en-US")}
                      </Text>
                      <Text style={s.catBudget}>
                        / {Math.round(cat.allocatedAmount).toLocaleString("en-US")}
                      </Text>
                      <View style={s.catBar}>
                        <View
                          style={[
                            s.catBarFill,
                            {
                              width: `${catPct * 100}%` as `${number}%`,
                              backgroundColor: catBar,
                            },
                          ]}
                        />
                      </View>
                      {cat.allocatedAmount > 0 && (
                        <Text
                          style={{
                            fontFamily: "NotoSansLao_400Regular",
                            fontSize: 10,
                            marginTop: 3,
                            color: catOver ? colors.destructive : colors.primary,
                          }}
                        >
                          {catOver
                            ? `${Math.round((catPctRaw - 1) * 100)}% ເກີນ`
                            : `${Math.round(catPctRaw * 100)}% ຂອງງົບ`}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        )}

        <View style={{ paddingHorizontal: 16 }}>
          <Text style={s.sectionTitle}>ໄທມ໌ລາຍ</Text>
          {!timeline || timeline.length === 0 ? (
            <View style={s.emptyTimeline}>
              <Feather name="calendar" size={32} color={colors.mutedForeground} />
              <Text style={s.emptyText}>ຍັງບໍ່ມີຄ່າໃຊ້ຈ່າຍ</Text>
            </View>
          ) : (
            <>
              <LongPressHint colors={colors} />
              {timeline.map((day) => {
                const hasbudget = day.dailyBudget > 0;
                const pctUsed = hasbudget
                  ? Math.min(day.totalLak / day.dailyBudget, 1)
                  : 0;
                const dayOver = day.totalLak > day.dailyBudget && hasbudget;
                const dayWarn = !dayOver && pctUsed > 0.8;
                const budgetBarColor = dayOver
                  ? colors.destructive
                  : dayWarn
                  ? colors.warning
                  : colors.success;
                const dotColor = budgetBarColor;
                const remaining = day.dailyBudget - day.totalLak;
                return (
                  <View key={day.dayNumber} style={s.dayBlock}>
                    <View style={s.dayHeader}>
                      <View style={s.dayPill}>
                        <Text style={s.dayNum}>ວັນທີ {day.dayNumber}</Text>
                      </View>
                      {hasbudget && (
                        <View
                          testID={`budget-dot-day-${day.dayNumber}`}
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 4,
                            backgroundColor: dotColor,
                          }}
                        />
                      )}
                      <Text style={s.dayDate}>{formatLocalDate(day.date)}</Text>
                      <Text style={[s.dayTotal, dayOver && { color: colors.destructive }]}>
                        {formatLak(day.totalLak)}
                      </Text>
                    </View>
                    {hasbudget && (
                      <View style={s.dayBudgetRow}>
                        <View style={s.dayBudgetBar}>
                          <View
                            testID={`budget-bar-fill-day-${day.dayNumber}`}
                            style={[
                              s.dayBudgetBarFill,
                              {
                                width: `${pctUsed * 100}%` as `${number}%`,
                                backgroundColor: budgetBarColor,
                              },
                            ]}
                          />
                        </View>
                        <Text
                          testID={`budget-label-day-${day.dayNumber}`}
                          style={[s.dayBudgetLabel, dayOver && { color: colors.destructive }]}
                        >
                          {remaining >= 0
                            ? `ເຫຼືອ ${formatLakCompact(remaining)}`
                            : `ເກີນ ${formatLakCompact(-remaining)}`}
                        </Text>
                      </View>
                    )}
                    {day.expenses.map((exp) => (
                      <ExpenseRow
                        key={exp.id}
                        expense={exp}
                        onPress={() => setEditingExpense(exp)}
                        onLongPress={() => handleLongPressMenu(exp)}
                        isDeleting={deletingExpenseId === exp.id}
                        categoryColor={exp.categoryId != null ? categoryColorMap.get(exp.categoryId) : undefined}
                        testID={`expense-row-${exp.id}`}
                        dailyBudget={hasbudget ? day.dailyBudget : undefined}
                        isOverBudget={exp.categoryId != null && overBudgetCategoryIds.has(exp.categoryId)}
                      />
                    ))}
                  </View>
                );
              })}
            </>
          )}
        </View>

        {statusHistory.length > 0 && (
          <View
            testID="trip-status-history"
            style={{
              marginHorizontal: 16,
              marginTop: 8,
              marginBottom: 16,
              borderRadius: colors.radius,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              paddingHorizontal: 14,
              paddingTop: 12,
              paddingBottom: 4,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
              <Feather name="clock" size={14} color={colors.mutedForeground} />
              <Text
                style={{
                  fontFamily: "NotoSansLao_700Bold",
                  fontSize: 13,
                  color: colors.foreground,
                }}
              >
                ປະຫວັດສະຖານະ
              </Text>
            </View>
            {[...statusHistory]
              .sort((a, b) => {
                const safeTs = (v: string | null | undefined): number => {
                  if (v == null) return 0;
                  const ms = new Date(v).getTime();
                  return isNaN(ms) ? 0 : ms;
                };
                return safeTs(a.createdAt) - safeTs(b.createdAt);
              })
              .map((item, idx, sorted) => (
              <View key={item.id}>
                {idx > 0 && (
                  <View style={{ height: 1, backgroundColor: colors.border + "33", marginVertical: 0 }} />
                )}
                <StatusHistoryEntry
                  item={item}
                  isNewest={idx === sorted.length - 1}
                  colors={colors}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {(trip.status === "ACTIVE" || trip.status === "DRAFT") && (
        <Pressable
          style={({ pressed }) => [s.fab, pressed && { opacity: 0.85 }]}
          onPress={() => setSheetVisible(true)}
          testID="add-expense-fab"
        >
          <Feather name="plus" size={24} color={colors.primaryForeground} />
          <Text style={s.fabText}>ເພີ່ມຄ່າໃຊ້ຈ່າຍ</Text>
        </Pressable>
      )}

      {isSubmittable && summary?.settlementDirection && (() => {
        type Dir = typeof summary.settlementDirection;
        const directionConfig: Record<NonNullable<Dir>, {
          bg: string;
          border: string;
          icon: React.ComponentProps<typeof Feather>["name"];
          iconColor: string;
          textColor: string;
          label: string;
        }> = {
          REIMBURSE: {
            bg: colors.warning + "22",
            border: colors.warning,
            icon: "arrow-down-circle",
            iconColor: colors.warning,
            textColor: colors.warning,
            label: "ບໍລິສັດຈ່າຍຄືນໃຫ້",
          },
          RETURN: {
            bg: colors.success + "22",
            border: colors.success,
            icon: "arrow-up-circle",
            iconColor: colors.success,
            textColor: colors.success,
            label: "ສົ່ງເງິນຄືນບໍລິສັດ",
          },
          SETTLED: {
            bg: colors.accent,
            border: colors.border,
            icon: "check-circle",
            iconColor: colors.mutedForeground,
            textColor: colors.mutedForeground,
            label: "ຕ່ຽງກັນ",
          },
        };
        const cfg = directionConfig[summary.settlementDirection!];
        if (!cfg) return null;
        return (
          <View
            testID="settlement-direction-label"
            style={{
              position: "absolute",
              bottom: Platform.OS === "web" ? 34 + 84 + 16 + 62 + 46 + 8 : 84 + 16 + 62 + 46 + 8,
              right: 20,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              backgroundColor: cfg.bg,
              borderWidth: 1,
              borderColor: cfg.border,
              borderRadius: colors.radius,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
          >
            <Feather name={cfg.icon} size={16} color={cfg.iconColor} />
            <Text
              style={{
                fontFamily: "NotoSansLao_500Medium",
                fontSize: 13,
                color: cfg.textColor,
              }}
            >
              {cfg.label}
              {(summary.settlementAmount ?? 0) !== 0
                ? ` · ${formatLakCompact(Math.abs(summary.settlementAmount ?? 0))}`
                : null}
            </Text>
          </View>
        );
      })()}

      {(trip.status === "ACTIVE" || trip.status === "DRAFT") && (
        <Pressable
          testID="btn-submit-trip"
          style={({ pressed }) => [
            s.submitFab,
            pressed && { opacity: 0.85 },
            isTransitioning && { opacity: 0.6 },
          ]}
          onPress={() => transitionStatus({ tripId, data: { status: "SUBMITTED" } })}
          disabled={isTransitioning}
        >
          <Feather name="send" size={18} color={colors.warning} />
          <Text style={s.submitFabText}>ສົ່ງຂໍອະນຸມັດ</Text>
        </Pressable>
      )}

      {isManager && trip.status === "SUBMITTED" && (
        <View style={s.managerActionRow}>
          <Pressable
            testID="btn-reject-trip"
            style={({ pressed }) => [s.managerBtn, s.managerBtnReject, pressed && { opacity: 0.8 }, isTransitioning && { opacity: 0.6 }]}
            onPress={handleRejectPress}
            disabled={isTransitioning}
          >
            <Feather name="x-circle" size={18} color={colors.destructive} />
            <Text style={[s.managerBtnText, { color: colors.destructive }]}>ປະຕິເສດ</Text>
          </Pressable>
          <Pressable
            testID="btn-approve-trip"
            style={({ pressed }) => [s.managerBtn, s.managerBtnApprove, pressed && { opacity: 0.8 }, isTransitioning && { opacity: 0.6 }]}
            onPress={() => transitionStatus({ tripId, data: { status: "APPROVED" } })}
            disabled={isTransitioning}
          >
            {isTransitioning ? (
              <ActivityIndicator size="small" color={colors.success} />
            ) : (
              <Feather name="check-circle" size={18} color={colors.success} />
            )}
            <Text style={[s.managerBtnText, { color: colors.success }]}>ອະນຸມັດ</Text>
          </Pressable>
        </View>
      )}

      {isFinance && trip.status === "APPROVED" && (
        <Pressable
          testID="btn-clear-trip"
          style={({ pressed }) => [s.clearFab, pressed && { opacity: 0.85 }, isTransitioning && { opacity: 0.6 }]}
          onPress={() => { setClearPaymentMethod(""); setClearModalVisible(true); }}
          disabled={isTransitioning}
        >
          <Feather name="check-square" size={18} color={colors.success} />
          <Text style={s.clearFabText}>ສະສາງ</Text>
        </Pressable>
      )}

      {rejectNoteVisible && (
        <Modal transparent animationType="fade" onRequestClose={() => setRejectNoteVisible(false)}>
          <View style={s.modalOverlay}>
            <View style={s.modalCard}>
              <Text style={s.modalTitle}>ປະຕິເສດການຍື່ນ</Text>
              <Text style={s.modalSubtitle}>ໃສ່ເຫດຜົນ (ທາງເລືອກ)</Text>
              <TextInput
                testID="reject-note-input"
                style={s.modalTextInput}
                value={rejectNoteInput}
                onChangeText={setRejectNoteInput}
                placeholder="ເຫດຜົນໃນການປະຕິເສດ..."
                placeholderTextColor={colors.mutedForeground}
                multiline
                numberOfLines={3}
                autoFocus
              />
              <View style={s.modalActions}>
                <Pressable
                  testID="btn-reject-cancel"
                  style={({ pressed }) => [s.modalActionBtn, s.modalActionBtnSecondary, pressed && { opacity: 0.8 }]}
                  onPress={() => setRejectNoteVisible(false)}
                >
                  <Text style={[s.modalActionBtnText, { color: colors.foreground }]}>ຍົກເລີກ</Text>
                </Pressable>
                <Pressable
                  testID="btn-reject-confirm"
                  style={({ pressed }) => [s.modalActionBtn, s.modalActionBtnDestructive, pressed && { opacity: 0.8 }]}
                  onPress={confirmReject}
                >
                  <Text style={[s.modalActionBtnText, { color: colors.primaryForeground }]}>ຢືນຢັນ</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {clearModalVisible && (
        <Modal transparent animationType="fade" onRequestClose={() => setClearModalVisible(false)}>
          <View style={s.modalOverlay}>
            <View style={s.modalCard}>
              <Text style={s.modalTitle}>ສະສາງການເດີນທາງ</Text>
              <Text style={s.modalSubtitle}>ເລືອກວິທີການຈ່າຍເງິນ</Text>
              {(["CASH", "BANK_TRANSFER", "SALARY_DEDUCTION"] as const).map((method) => {
                const labels: Record<string, string> = {
                  CASH: "💵  ເງິນສົດ",
                  BANK_TRANSFER: "🏦  ໂອນທະນາຄານ",
                  SALARY_DEDUCTION: "📋  ຫັກເງິນເດືອນ",
                };
                const isSelected = clearPaymentMethod === method;
                return (
                  <Pressable
                    key={method}
                    testID={`clear-method-${method.toLowerCase()}`}
                    style={({ pressed }) => [
                      s.paymentMethodOption,
                      isSelected && { borderColor: colors.primary, backgroundColor: colors.primary + "15" },
                      pressed && { opacity: 0.8 },
                    ]}
                    onPress={() => setClearPaymentMethod(method)}
                  >
                    <Text style={[s.paymentMethodText, isSelected && { color: colors.primary, fontFamily: "NotoSansLao_700Bold" }]}>
                      {labels[method]}
                    </Text>
                    {isSelected && <Feather name="check" size={16} color={colors.primary} />}
                  </Pressable>
                );
              })}
              <View style={[s.modalActions, { marginTop: 16 }]}>
                <Pressable
                  testID="btn-clear-cancel"
                  style={({ pressed }) => [s.modalActionBtn, s.modalActionBtnSecondary, pressed && { opacity: 0.8 }]}
                  onPress={() => setClearModalVisible(false)}
                >
                  <Text style={[s.modalActionBtnText, { color: colors.foreground }]}>ຍົກເລີກ</Text>
                </Pressable>
                <Pressable
                  testID="btn-clear-confirm"
                  style={({ pressed }) => [
                    s.modalActionBtn,
                    { backgroundColor: clearPaymentMethod ? colors.success : colors.border },
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={confirmClear}
                  disabled={!clearPaymentMethod}
                >
                  <Text style={[s.modalActionBtnText, { color: clearPaymentMethod ? colors.primaryForeground : colors.mutedForeground }]}>
                    ສະສາງ
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {sheetVisible && (
        <AddExpenseSheet
          visible={sheetVisible}
          trip={trip}
          onClose={() => setSheetVisible(false)}
        />
      )}

      {editingExpense && (
        <AddExpenseSheet
          visible={true}
          trip={trip}
          expense={editingExpense}
          onClose={() => setEditingExpense(null)}
        />
      )}

      <AndroidActionSheet
        visible={androidSheet.visible}
        title={androidSheet.expense?.description}
        options={["ແກ້ໄຂ", "ລຶບ", "ຍົກເລີກ"]}
        cancelButtonIndex={2}
        destructiveButtonIndex={1}
        onPress={(index) => {
          const expense = androidSheet.expense;
          setAndroidSheet({ visible: false, expense: null });
          if (!expense) return;
          if (index === 0) {
            setEditingExpense(expense);
          } else if (index === 1) {
            handleDeletePress(expense);
          }
        }}
      />

      <Animated.View
        testID="status-toast"
        pointerEvents="none"
        style={{
          position: "absolute",
          bottom: bottomPad + 80,
          left: 24,
          right: 24,
          opacity: toastOpacity,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          backgroundColor: colors.foreground,
          borderRadius: colors.radius,
          paddingHorizontal: 16,
          paddingVertical: 12,
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 2 },
          elevation: 6,
        }}
      >
        <Feather name="check-circle" size={16} color={colors.background} />
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: "NotoSansLao_700Bold",
              fontSize: 13,
              color: colors.background,
            }}
          >
            ສະຖານະອັບເດດແລ້ວ
          </Text>
          {toastMessage && (
            <Text
              style={{
                fontFamily: "NotoSansLao_400Regular",
                fontSize: 12,
                color: colors.background,
                opacity: 0.8,
              }}
            >
              {toastMessage}
            </Text>
          )}
        </View>
      </Animated.View>

    </View>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/hooks/useColors").useColors>) {
  return StyleSheet.create({
    center: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: "center",
      justifyContent: "center",
    },
    brandedHeader: {
      alignItems: "center",
      paddingHorizontal: 20,
      paddingTop: 24,
      paddingBottom: 8,
      marginBottom: 8,
    },
    badge: {
      width: 64,
      height: 64,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 16,
    },
    badgeText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 24,
      color: colors.primaryForeground,
    },
    appName: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      marginBottom: 8,
    },
    tripTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 26,
      color: colors.foreground,
      marginBottom: 6,
      textAlign: "center",
    },
    tripSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
      textAlign: "center",
    },
    errorText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    overview: {
      margin: 16,
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
    },
    overviewRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      marginBottom: 12,
    },
    overviewLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 2,
    },
    overviewSpent: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 22,
      color: colors.primary,
    },
    overviewBudget: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 22,
      color: colors.mutedForeground,
    },
    progressBg: {
      height: 4,
      backgroundColor: colors.border,
      borderRadius: 2,
      overflow: "hidden",
      marginBottom: 10,
    },
    progressFill: { height: 4, borderRadius: 2 },
    overviewFooter: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
    },
    overviewFooterText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    summaryBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
    summaryBtnText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.primary,
    },
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
      marginBottom: 12,
    },
    catCard: {
      width: 140,
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
    },
    catName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 4,
    },
    catSpent: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
    },
    catBudget: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginBottom: 8,
    },
    catBar: {
      height: 3,
      backgroundColor: colors.border,
      borderRadius: 2,
      overflow: "hidden",
    },
    catBarFill: { height: 3, borderRadius: 2 },
    emptyTimeline: {
      paddingVertical: 40,
      alignItems: "center",
      gap: 8,
    },
    emptyText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    dayBlock: { marginBottom: 16 },
    dayHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 8,
    },
    dayPill: {
      backgroundColor: colors.accent,
      borderRadius: 2,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    dayNum: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.primary,
    },
    dayDate: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      flex: 1,
    },
    dayTotal: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    dayBudgetRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 6,
    },
    dayBudgetBar: {
      flex: 1,
      height: 3,
      backgroundColor: colors.border,
      borderRadius: 2,
      overflow: "hidden",
    },
    dayBudgetBarFill: { height: 3, borderRadius: 2 },
    dayBudgetLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      minWidth: 60,
      textAlign: "right",
    },
    fab: {
      position: "absolute",
      bottom: Platform.OS === "web" ? 34 + 84 + 16 : 84 + 16,
      right: 20,
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingVertical: 14,
      gap: 8,
    },
    fabText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    submitFab: {
      position: "absolute",
      bottom: Platform.OS === "web" ? 34 + 84 + 16 + 62 : 84 + 16 + 62,
      right: 20,
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.warning + "80",
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 8,
    },
    submitFabText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.warning,
    },
    rejectionBanner: {
      marginHorizontal: 16,
      marginBottom: 16,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.destructive + "66",
      backgroundColor: colors.destructive + "0D",
      padding: 14,
      gap: 10,
    },
    rejectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    rejectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.destructive,
      flex: 1,
    },
    rejectionNoteBox: {
      borderRadius: colors.radius,
      backgroundColor: colors.destructive + "1A",
      borderWidth: 1,
      borderColor: colors.destructive + "40",
      paddingHorizontal: 12,
      paddingVertical: 8,
      gap: 4,
    },
    rejectionNoteLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 10,
      color: colors.destructive,
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    rejectionNoteText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.foreground,
      lineHeight: 18,
    },
    rejectionHint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
    },
    rejectionBtn: {
      backgroundColor: colors.primary,
      borderRadius: colors.radius,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 12,
      gap: 8,
    },
    rejectionBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.primaryForeground,
    },
    managerActionRow: {
      position: "absolute",
      bottom: Platform.OS === "web" ? 34 + 84 + 16 : 84 + 16,
      left: 20,
      right: 20,
      flexDirection: "row",
      gap: 12,
    },
    managerBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderRadius: colors.radius,
      borderWidth: 1,
      paddingVertical: 13,
      paddingHorizontal: 16,
      backgroundColor: colors.card,
    },
    managerBtnReject: {
      borderColor: colors.destructive + "80",
    },
    managerBtnApprove: {
      borderColor: colors.success + "80",
    },
    managerBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
    },
    clearFab: {
      position: "absolute",
      bottom: Platform.OS === "web" ? 34 + 84 + 16 : 84 + 16,
      right: 20,
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.success + "80",
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 8,
    },
    clearFabText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.success,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.5)",
      justifyContent: "center",
      alignItems: "center",
      padding: 24,
    },
    modalCard: {
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
      width: "100%",
      maxWidth: 400,
    },
    modalTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 16,
      color: colors.foreground,
      marginBottom: 6,
    },
    modalSubtitle: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      marginBottom: 14,
    },
    modalTextInput: {
      backgroundColor: colors.accent,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.foreground,
      minHeight: 80,
      textAlignVertical: "top",
    },
    modalActions: {
      flexDirection: "row",
      gap: 10,
      marginTop: 14,
    },
    modalActionBtn: {
      flex: 1,
      borderRadius: colors.radius,
      paddingVertical: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    modalActionBtnSecondary: {
      backgroundColor: colors.accent,
      borderWidth: 1,
      borderColor: colors.border,
    },
    modalActionBtnDestructive: {
      backgroundColor: colors.destructive,
    },
    modalActionBtnText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
    },
    paymentMethodOption: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.accent,
      paddingHorizontal: 14,
      paddingVertical: 13,
      marginBottom: 8,
    },
    paymentMethodText: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
  });
}
