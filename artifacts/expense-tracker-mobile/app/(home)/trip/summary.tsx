import {
  getGetSettlementPreviewQueryKey,
  getGetTripQueryKey,
  getGetTripSummaryQueryKey,
  getInfiniteListTripsQueryKey,
  useDeleteExpense,
  useGetSettlementPreview,
  useGetTrip,
  useGetTripSummary,
  type Expense,
} from "@workspace/api-client-react";
import { AddExpenseSheet } from "@/components/AddExpenseSheet";
import { formatLocalDate, parseLocalDate } from "@/utils/date";
import { formatRecordedBy } from "@/utils/participantName";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { ChevronDown } from "lucide-react-native";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useI18n } from "@/i18n";

const DETAIL_MAX_HEIGHT = 400;
const ANIM_DURATION = 220;

function CollapsiblePanel({
  visible,
  children,
  style,
}: {
  visible: boolean;
  children: React.ReactNode;
  style?: object;
}) {
  const anim = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: visible ? 1 : 0,
      duration: ANIM_DURATION,
      useNativeDriver: false,
    }).start();
  }, [visible]);

  const maxHeight = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, DETAIL_MAX_HEIGHT],
  });

  return (
    <Animated.View
      style={[{ overflow: "hidden", maxHeight, opacity: anim }, style]}
    >
      {children}
    </Animated.View>
  );
}

function AnimatedChevron({
  expanded,
  size,
  color,
}: {
  expanded: boolean;
  size: number;
  color: string;
}) {
  const anim = useRef(new Animated.Value(expanded ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: expanded ? 1 : 0,
      duration: ANIM_DURATION,
      useNativeDriver: true,
    }).start();
  }, [expanded]);

  const rotate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "180deg"],
  });

  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <ChevronDown size={size} color={color} />
    </Animated.View>
  );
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

function formatAmount(amount: number): string {
  return `${Math.round(amount).toLocaleString("en-US")}`;
}

/** Original-currency amount with its symbol, e.g. "$500" or "฿1,200.50". */
function fmtOrig(amount: number, currency: string): string {
  return `${getCurrencySymbol(currency)}${formatAmountDecimals(amount, currency)}`;
}

/** Kip amount with the ₭ symbol, matching the web `formatMoney` output. */
function fmtKip(lak: number): string {
  return `₭ ${formatAmount(lak)}`;
}

interface SettlementView {
  advanceUsd: number;
  exchangedUsd: number;
  remainingUsd: number;
  advanceFcy: number;
  spentFcy: number;
  remainingFcy: number;
  returnedFcy: number | null;
  fcyCode: string;
  isStored: boolean;
  returnedUsd: number | null;
  netExpenseUsd: number | null;
  closingRate: number | null;
  settlementAmount: number | null;
  paymentMethod: string | null;
  bankReference: string | null;
  paymentNote: string | null;
}

export default function TripSummaryScreen() {
  const colors = useColors();
  const strings = useI18n().t.summary;
  const formatPaymentMethod = (method: string | null): string | null => {
    if (!method) return null;
    const labels: Record<string, string> = {
      CASH: strings.paymentMethodCash,
      BANK_TRANSFER: strings.paymentMethodBankTransfer,
      SALARY_DEDUCTION: strings.paymentMethodSalaryDeduction,
    };
    return labels[method] ?? method;
  };
  const insets = useSafeAreaInsets();
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const queryClient = useQueryClient();

  const { data: summary, isLoading } = useGetTripSummary(Number(tripId));
  const { data: trip } = useGetTrip(Number(tripId));
  const isCleared = trip?.status === "CLEARED";
  const { data: previewData } = useGetSettlementPreview(Number(tripId), {
    query: {
      queryKey: getGetSettlementPreviewQueryKey(Number(tripId)),
      enabled: !isCleared,
    },
  });
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const [expandedDays, setExpandedDays] = useState<Set<number>>(new Set());
  const [dayActiveCategory, setDayActiveCategory] = useState<Map<number, string>>(new Map());
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<number | null>(null);

  const { mutate: deleteExpense } = useDeleteExpense({
    mutation: {
      onSuccess: () => {
        setDeletingExpenseId(null);
        queryClient.invalidateQueries({ queryKey: getGetTripSummaryQueryKey(Number(tripId)) });
        queryClient.invalidateQueries({ queryKey: getGetTripQueryKey(Number(tripId)) });
        queryClient.invalidateQueries({ queryKey: getGetSettlementPreviewQueryKey(Number(tripId)) });
        queryClient.invalidateQueries({ queryKey: getInfiniteListTripsQueryKey() });
      },
      onError: () => {
        setDeletingExpenseId(null);
        if (Platform.OS === "web") {
          window.alert(strings.deleteErrorMessage);
        } else {
          Alert.alert(strings.errorTitle, strings.deleteErrorMessage);
        }
      },
    },
  });

  function handleDeletePress(expense: Expense) {
    if (Platform.OS === "web") {
      const confirmed = window.confirm(
        strings.deleteConfirm(expense.description)
      );
      if (confirmed) {
        setDeletingExpenseId(expense.id);
        deleteExpense({ expenseId: expense.id });
      }
      return;
    }
    Alert.alert(
      strings.deleteTitle,
      strings.deleteConfirm(expense.description),
      [
        { text: strings.cancel, style: "cancel" },
        {
          text: strings.delete,
          style: "destructive",
          onPress: () => {
            setDeletingExpenseId(expense.id);
            deleteExpense({ expenseId: expense.id });
          },
        },
      ]
    );
  }

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const s = makeStyles(colors);

  function toggleExpand(id: number) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleDay(dayNumber: number) {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      if (next.has(dayNumber)) {
        next.delete(dayNumber);
      } else {
        next.add(dayNumber);
      }
      return next;
    });
  }

  function toggleDayCategory(dayNumber: number, categoryName: string) {
    setExpandedDays((prev) => {
      const next = new Set(prev);
      next.add(dayNumber);
      return next;
    });
    setDayActiveCategory((prev) => {
      const next = new Map(prev);
      if (next.get(dayNumber) === categoryName) next.delete(dayNumber);
      else next.set(dayNumber, categoryName);
      return next;
    });
  }

  if (isLoading || !summary) {
    return (
      <View style={s.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const balanceColor =
    summary.balanceType === "REFUND"
      ? colors.success
      : summary.balanceType === "REIMBURSE"
      ? colors.warning
      : colors.mutedForeground;

  const balanceLabel =
    summary.balanceType === "REFUND"
      ? strings.balanceRefund
      : summary.balanceType === "REIMBURSE"
      ? strings.balanceReimburse
      : strings.balanceEven;

  const currency = summary.baseCurrency;

  // Per-currency subtotals for the category card footer, mirroring the web
  // summary. Each category's original-currency figures are derived from its
  // LAK values using the category's own allocation rate.
  const grandBudgetLak = summary.categories.reduce((sum, c) => sum + c.allocatedAmountLak, 0);
  const grandSpentLak = summary.categories.reduce((sum, c) => sum + c.spentAmount, 0);
  const grandRemainingLak = summary.categories.reduce((sum, c) => sum + c.remaining, 0);

  const currencySubtotals = (() => {
    const map = new Map<
      string,
      {
        currency: string;
        budgetOrig: number;
        spentOrig: number;
        remainingOrig: number;
        budgetLak: number;
        spentLak: number;
        remainingLak: number;
      }
    >();
    for (const cat of summary.categories) {
      const rate = cat.allocatedAmount > 0 ? cat.allocatedAmountLak / cat.allocatedAmount : 0;
      let entry = map.get(cat.currency);
      if (!entry) {
        entry = {
          currency: cat.currency,
          budgetOrig: 0,
          spentOrig: 0,
          remainingOrig: 0,
          budgetLak: 0,
          spentLak: 0,
          remainingLak: 0,
        };
        map.set(cat.currency, entry);
      }
      entry.budgetOrig += cat.allocatedAmount;
      entry.spentOrig += rate > 0 ? cat.spentAmount / rate : 0;
      entry.remainingOrig += rate > 0 ? cat.remaining / rate : 0;
      entry.budgetLak += cat.allocatedAmountLak;
      entry.spentLak += cat.spentAmount;
      entry.remainingLak += cat.remaining;
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.currency === "LAK") return 1;
      if (b.currency === "LAK") return -1;
      return a.currency.localeCompare(b.currency);
    });
  })();
  const multiCurrency = currencySubtotals.length > 1;

  // For a cleared trip, show the figures locked in at clearing time (the stored
  // settlement record). For any other status, use the live preview.
  const stored = isCleared ? summary.settlement ?? null : null;
  const preview = previewData?.settlement ?? null;

  let settlementView: SettlementView | null = null;
  if (stored) {
    settlementView = {
      advanceUsd: stored.advanceUsd ?? 0,
      exchangedUsd: stored.exchangedUsd ?? 0,
      remainingUsd: stored.remainingUsd ?? 0,
      advanceFcy: stored.advanceFcy ?? 0,
      spentFcy: stored.spentFcy ?? 0,
      remainingFcy: stored.remainingFcy ?? 0,
      returnedFcy: stored.returnedFcy ?? null,
      fcyCode: stored.fcyCode ?? "FCY",
      isStored: true,
      returnedUsd: stored.returnedUsd ?? 0,
      netExpenseUsd: stored.netExpenseUsd ?? 0,
      closingRate: stored.closingRate ?? null,
      settlementAmount: stored.settlementAmount,
      paymentMethod: stored.paymentMethod ?? null,
      bankReference: stored.bankReference ?? null,
      paymentNote: stored.paymentNote ?? null,
    };
  } else if (preview) {
    settlementView = {
      advanceUsd: preview.advance_usd,
      exchangedUsd: preview.exchanged_usd,
      remainingUsd: preview.remaining_usd,
      advanceFcy: preview.advance_fcy,
      spentFcy: preview.spent_fcy,
      remainingFcy: preview.remaining_fcy,
      returnedFcy: null,
      fcyCode: preview.fcy_code ?? "FCY",
      isStored: false,
      returnedUsd: null,
      netExpenseUsd: null,
      closingRate: null,
      settlementAmount: null,
      paymentMethod: null,
      bankReference: null,
      paymentNote: null,
    };
  }
  if (
    settlementView &&
    settlementView.advanceUsd === 0 &&
    settlementView.advanceFcy === 0
  ) {
    settlementView = null;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    <ScrollView
      style={{ flex: 1, minWidth: 0 }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: bottomPad + 40,
        gap: 16,
      }}
    >
      <View style={s.brandedHeader}>
        <View style={s.badge}>
          <Text style={s.badgeText}>{strings.brandBadge}</Text>
        </View>
        <Text style={s.appName}>{strings.brandName}</Text>
        <Text style={s.tripTitle}>{summary.tripName}</Text>
        <Text style={s.tripSubtitle}>{strings.tripSubtitle}</Text>
      </View>

      <View style={s.card}>
        <Text style={s.sectionTitle}>{strings.overviewTitle}</Text>
        <View style={s.row}>
          <Text style={s.rowLabel}>{strings.totalBudget}</Text>
          <Text style={s.rowValue}>
            {formatAmount(summary.totalBudget)} {currency}
          </Text>
        </View>
        <View style={s.divider} />
        <View style={s.row}>
          <Text style={s.rowLabel}>{strings.totalSpent}</Text>
          <Text style={s.rowValue}>
            {formatAmount(summary.totalSpent)} {currency}
          </Text>
        </View>
        {summary.totalBudget > 0 && (() => {
          const pct = Math.min(summary.totalSpent / summary.totalBudget, 1);
          const isOver = summary.totalSpent > summary.totalBudget;
          const diff = Math.abs(summary.totalBudget - summary.totalSpent);
          const barColor = isOver
            ? colors.destructive
            : pct > 0.85
            ? colors.warning
            : colors.success;
          return (
            <>
              <View style={[s.progressBg, { marginTop: 8, marginBottom: 2 }]}>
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
              <Text
                style={[
                  s.dailyDate,
                  { marginBottom: 4, fontSize: 11 },
                  isOver ? { color: colors.destructive } : { color: colors.mutedForeground },
                ]}
                testID="trip-budget-remaining"
              >
                {isOver
                  ? strings.budgetOver(formatAmount(diff))
                  : strings.budgetRemaining(formatAmount(diff))}
              </Text>
            </>
          );
        })()}
        <View style={s.divider} />
        <View style={s.row}>
          <Text style={s.rowLabel}>{strings.totalAdvance}</Text>
          <Text style={s.rowValue}>
            ₭ {formatAmount(summary.totalAdvanceLak ?? 0)}
          </Text>
        </View>
        <View style={s.divider} />
        <View style={s.row}>
          <Text style={s.rowLabel}>{strings.remainingAdvance}</Text>
          <Text style={[s.rowValue, { color: (summary.remainingAdvanceLak ?? 0) < 0 ? colors.warning : colors.success }]}>
            ₭ {formatAmount(summary.remainingAdvanceLak ?? 0)}
          </Text>
        </View>
        <View style={s.divider} />
        <View style={s.row}>
          <Text style={s.rowLabel}>{balanceLabel}</Text>
          <Text style={[s.rowValue, { color: balanceColor }]}>
            {formatAmount(Math.abs(summary.balance))} {currency}
          </Text>
        </View>
        <View style={[s.balanceBadge, { borderColor: balanceColor }]}>
          <Text style={[s.balanceText, { color: balanceColor }]}>
            {balanceLabel}
          </Text>
        </View>
      </View>

      {settlementView && (
        <View style={s.card} testID="settlement-card">
          <Text
            style={s.sectionTitle}
            testID="settlement-title"
            // @ts-expect-error data-* passthrough for e2e assertions on web
            dataSet={{ stored: settlementView.isStored ? "true" : "false" }}
          >
            {settlementView.isStored ? strings.settlementStoredTitle : strings.settlementPreviewTitle}
          </Text>

          {settlementView.advanceUsd > 0 && (
            <View style={s.settlementBlock}>
              <Text style={s.settlementGroupLabel}>{strings.usdLabel}</Text>
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.received}</Text>
                <Text style={s.rowValue} testID="settlement-advance-usd">
                  ${formatAmountDecimals(settlementView.advanceUsd, "USD")}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.exchanged}</Text>
                <Text style={[s.rowValue, { color: colors.warning }]} testID="settlement-exchanged-usd">
                  ${formatAmountDecimals(settlementView.exchangedUsd, "USD")}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.remaining}</Text>
                <Text style={[s.rowValue, { color: colors.success }]} testID="settlement-remaining-usd">
                  ${formatAmountDecimals(settlementView.remainingUsd, "USD")}
                </Text>
              </View>
            </View>
          )}

          {settlementView.advanceFcy > 0 && (
            <View
              style={s.settlementBlock}
              testID="settlement-fcy-code"
              // @ts-expect-error data-* passthrough for e2e assertions on web
              dataSet={{ fcy: settlementView.fcyCode }}
            >
              <Text style={s.settlementGroupLabel}>
                {strings.fcyLabel(settlementView.fcyCode)}
              </Text>
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.received}</Text>
                <Text style={s.rowValue} testID="settlement-advance-fcy">
                  {getCurrencySymbol(settlementView.fcyCode)}
                  {formatAmountDecimals(
                    settlementView.advanceFcy,
                    settlementView.fcyCode,
                  )}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.used}</Text>
                <Text style={[s.rowValue, { color: colors.warning }]} testID="settlement-spent-fcy">
                  {getCurrencySymbol(settlementView.fcyCode)}
                  {formatAmountDecimals(
                    settlementView.spentFcy,
                    settlementView.fcyCode,
                  )}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.remaining}</Text>
                <Text style={[s.rowValue, { color: colors.success }]} testID="settlement-remaining-fcy">
                  {getCurrencySymbol(settlementView.fcyCode)}
                  {formatAmountDecimals(
                    settlementView.remainingFcy,
                    settlementView.fcyCode,
                  )}
                </Text>
              </View>
              {settlementView.isStored && (settlementView.returnedFcy ?? 0) > 0 && (
                <>
                  <View style={s.divider} />
                  <View style={s.row}>
                    <Text style={s.rowLabel}>{strings.returned}</Text>
                    <Text style={[s.rowValue, { color: colors.success }]} testID="settlement-returned-fcy">
                      {getCurrencySymbol(settlementView.fcyCode)}
                      {formatAmountDecimals(
                        settlementView.returnedFcy ?? 0,
                        settlementView.fcyCode,
                      )}
                    </Text>
                  </View>
                </>
              )}
            </View>
          )}

          {!settlementView.isStored &&
            (settlementView.remainingUsd < 0 ||
              settlementView.remainingFcy < 0) && (
              <View
                style={s.negativeWarning}
                testID="settlement-negative-warning"
              >
                <Text style={s.negativeWarningText}>
                  {strings.negativeWarning}
                </Text>
              </View>
            )}
          {settlementView.isStored && (
            <View style={[s.settlementBlock, s.settlementStoredBlock]}>
              <Text style={s.settlementGroupLabel}>{strings.settlementGroupLabel}</Text>
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.netExpense}</Text>
                <Text style={s.rowValue} testID="settlement-net-expense-usd">
                  ${formatAmountDecimals(settlementView.netExpenseUsd ?? 0, "USD")}
                </Text>
              </View>
              <View style={s.divider} />
              <View style={s.row}>
                <Text style={s.rowLabel}>{strings.returned}</Text>
                <Text style={[s.rowValue, { color: colors.success }]} testID="settlement-returned-usd">
                  ${formatAmountDecimals(settlementView.returnedUsd ?? 0, "USD")}
                </Text>
              </View>
              {settlementView.closingRate != null &&
                settlementView.closingRate > 0 && (
                  <>
                    <View style={s.divider} />
                    <View style={s.row}>
                      <Text style={s.rowLabel}>{strings.closingRate}</Text>
                      <Text style={s.rowValue} testID="settlement-closing-rate">
                        {formatAmountDecimals(settlementView.closingRate, "USD")}
                      </Text>
                    </View>
                  </>
                )}
              {settlementView.settlementAmount != null &&
                settlementView.settlementAmount !== 0 && (
                  <View
                    testID="settlement-direction"
                    // @ts-expect-error data-* passthrough for e2e assertions on web
                    dataSet={{
                      direction:
                        settlementView.settlementAmount > 0
                          ? "REIMBURSE"
                          : "RETURN",
                    }}
                    style={[
                      s.balanceBadge,
                      {
                        borderColor:
                          settlementView.settlementAmount > 0
                            ? colors.warning
                            : colors.success,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        s.balanceText,
                        {
                          color:
                            settlementView.settlementAmount > 0
                              ? colors.warning
                              : colors.success,
                        },
                      ]}
                    >
                      {settlementView.settlementAmount > 0
                        ? strings.reimburseDirection
                        : strings.returnDirection}
                    </Text>
                  </View>
                )}
              {settlementView.paymentMethod && (
                <>
                  <View style={s.divider} />
                  <View style={s.row}>
                    <Text style={s.rowLabel}>{strings.paymentMethodLabel}</Text>
                    <Text style={s.rowValue} testID="settlement-payment-method">
                      {formatPaymentMethod(settlementView.paymentMethod)}
                    </Text>
                  </View>
                </>
              )}
              {settlementView.bankReference ? (
                <>
                  <View style={s.divider} />
                  <View style={s.row}>
                    <Text style={s.rowLabel}>{strings.bankReferenceLabel}</Text>
                    <Text style={s.rowValue} testID="settlement-bank-reference">
                      {settlementView.bankReference}
                    </Text>
                  </View>
                </>
              ) : null}
              {settlementView.paymentNote ? (
                <>
                  <View style={s.divider} />
                  <View style={[s.row, { alignItems: "flex-start" }]}>
                    <Text style={s.rowLabel}>{strings.noteLabel}</Text>
                    <Text
                      style={[s.rowValue, { flex: 1, textAlign: "right" }]}
                      testID="settlement-payment-note"
                    >
                      {settlementView.paymentNote}
                    </Text>
                  </View>
                </>
              ) : null}
            </View>
          )}
        </View>
      )}

      {summary.days && summary.days.length > 0 && (
        <View style={s.card} testID="daily-breakdown">
          <Text style={s.sectionTitle}>{strings.dailyBreakdownTitle}</Text>
          {summary.days.map((day, idx) => {
            const isOver = day.dailyBudget > 0 && day.totalLak > day.dailyBudget;
            return (
              <View key={day.dayNumber}>
                {idx > 0 && <View style={s.divider} />}
                <View
                  style={[
                    s.dailyRow,
                    isOver && { backgroundColor: colors.destructive + "18" },
                  ]}
                  testID={`daily-row-${day.dayNumber}`}
                >
                  <View style={s.dailyLeft}>
                    <Text style={[s.dailyDayLabel, isOver && { color: colors.destructive }]}>
                      {day.dayNumber === 0 ? strings.prepaidLabel : strings.dayLabel(day.dayNumber)}
                    </Text>
                    <Text style={s.dailyDate}>{formatLocalDate(day.date)}</Text>
                  </View>
                  <View style={s.dailyRight}>
                    <Text style={[s.dailyAmount, isOver && { color: colors.destructive }]}>
                      ₭ {formatAmount(day.totalLak)}
                    </Text>
                    {isOver && (
                      <Text style={s.dailyOverBadge}>{strings.overBadge}</Text>
                    )}
                  </View>
                </View>
                {day.dailyBudget > 0 && (() => {
                  const pct = Math.min(day.totalLak / day.dailyBudget, 1);
                  const barColor = isOver
                    ? colors.destructive
                    : pct > 0.85
                    ? colors.warning
                    : colors.success;
                  const diff = Math.abs(day.dailyBudget - day.totalLak);
                  return (
                    <>
                      <View style={[s.progressBg, { marginHorizontal: 4, marginBottom: 2 }]}>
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
                      <Text
                        style={[
                          s.dailyDate,
                          { marginHorizontal: 4, marginBottom: 4, fontSize: 10 },
                          isOver ? { color: colors.destructive } : { color: colors.mutedForeground },
                        ]}
                      >
                        {isOver
                          ? strings.budgetOver(formatAmount(diff))
                          : strings.budgetRemaining(formatAmount(diff))}
                      </Text>
                    </>
                  );
                })()}
              </View>
            );
          })}
        </View>
      )}

      {summary.categories.length > 0 && (
        <View style={s.card}>
          <Text style={s.sectionTitle}>{strings.categoriesTitle}</Text>
          {summary.categories.map((cat) => {
            const rate = cat.allocatedAmount > 0 ? cat.allocatedAmountLak / cat.allocatedAmount : 0;
            const showOrig = cat.currency !== "LAK" && rate > 0;
            const spentOrig = rate > 0 ? cat.spentAmount / rate : 0;
            const remainingOrig = rate > 0 ? cat.remaining / rate : 0;
            const pct =
              cat.allocatedAmountLak > 0
                ? Math.min(cat.spentAmount / cat.allocatedAmountLak, 1)
                : 0;
            const isOver = cat.spentAmount > cat.allocatedAmountLak;
            const barColor = isOver
              ? colors.destructive
              : pct > 0.85
              ? colors.warning
              : colors.success;
            const remainingColor = cat.remaining < 0 ? colors.destructive : colors.success;

            return (
              <View key={cat.id} style={{ marginBottom: 16 }}>
                <View style={s.catHeader}>
                  <View style={s.catNameWrap}>
                    <Text style={s.catName}>{cat.categoryName}</Text>
                    {cat.subItem ? (
                      <Text style={s.catSubItem}>{cat.subItem}</Text>
                    ) : null}
                  </View>
                  <View style={s.catAmountWrap}>
                    <Text style={s.catAmount}>
                      {showOrig ? fmtOrig(spentOrig, cat.currency) : fmtKip(cat.spentAmount)}
                    </Text>
                    {showOrig ? (
                      <Text style={s.catAmountSub}>≈ {fmtKip(cat.spentAmount)}</Text>
                    ) : null}
                  </View>
                </View>
                <View style={s.catMetaRow}>
                  <Text style={s.catBudget}>
                    {strings.categoryBudgetLabel}{" "}
                    {showOrig ? fmtOrig(cat.allocatedAmount, cat.currency) : fmtKip(cat.allocatedAmountLak)}
                    {showOrig ? ` (≈ ${fmtKip(cat.allocatedAmountLak)})` : ""}
                  </Text>
                  <View style={s.catRemainingWrap}>
                    <Text style={[s.catRemaining, { color: remainingColor }]}>
                      {strings.remaining}{" "}
                      {showOrig ? fmtOrig(remainingOrig, cat.currency) : fmtKip(cat.remaining)}
                    </Text>
                    {showOrig ? (
                      <Text style={s.catRemainingSub}>≈ {fmtKip(cat.remaining)}</Text>
                    ) : null}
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
                {isOver && (
                  <Text style={s.overText}>
                    {strings.overBadge}{" "}
                    {showOrig
                      ? fmtOrig(spentOrig - cat.allocatedAmount, cat.currency)
                      : fmtKip(cat.spentAmount - cat.allocatedAmountLak)}
                  </Text>
                )}
              </View>
            );
          })}

          {multiCurrency && (
            <View style={s.catFooter} testID="category-subtotals">
              {currencySubtotals.map((sub) => {
                const isLak = sub.currency === "LAK";
                const remainingColor =
                  sub.remainingLak < 0 ? colors.destructive : colors.success;
                return (
                  <View
                    key={sub.currency}
                    style={s.catSubtotalBlock}
                    testID={`category-subtotal-${sub.currency}`}
                  >
                    <Text style={s.catSubtotalLabel}>{strings.subtotalLabel(sub.currency)}</Text>
                    <View style={s.catSubtotalRow}>
                      <Text style={s.catSubtotalColLabel}>{strings.categoryBudgetLabel}</Text>
                      <View style={s.catSubtotalColValue}>
                        <Text style={s.catSubtotalValue}>
                          {isLak ? fmtKip(sub.budgetLak) : fmtOrig(sub.budgetOrig, sub.currency)}
                        </Text>
                        {!isLak ? (
                          <Text style={s.catSubtotalValueSub}>≈ {fmtKip(sub.budgetLak)}</Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={s.catSubtotalRow}>
                      <Text style={s.catSubtotalColLabel}>{strings.totalSpent}</Text>
                      <View style={s.catSubtotalColValue}>
                        <Text style={s.catSubtotalValue}>
                          {isLak ? fmtKip(sub.spentLak) : fmtOrig(sub.spentOrig, sub.currency)}
                        </Text>
                        {!isLak ? (
                          <Text style={s.catSubtotalValueSub}>≈ {fmtKip(sub.spentLak)}</Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={s.catSubtotalRow}>
                      <Text style={s.catSubtotalColLabel}>{strings.remaining}</Text>
                      <View style={s.catSubtotalColValue}>
                        <Text style={[s.catSubtotalValue, { color: remainingColor }]}>
                          {isLak ? fmtKip(sub.remainingLak) : fmtOrig(sub.remainingOrig, sub.currency)}
                        </Text>
                        {!isLak ? (
                          <Text style={s.catSubtotalValueSub}>≈ {fmtKip(sub.remainingLak)}</Text>
                        ) : null}
                      </View>
                    </View>
                  </View>
                );
              })}
              <View
                style={s.catGrandTotalBlock}
                testID="category-grand-total"
              >
                <Text style={s.catGrandTotalLabel}>{strings.totalAll}</Text>
                <View style={s.catSubtotalRow}>
                  <Text style={s.catSubtotalColLabel}>{strings.categoryBudgetLabel}</Text>
                  <Text style={s.catGrandTotalValue}>{fmtKip(grandBudgetLak)}</Text>
                </View>
                <View style={s.catSubtotalRow}>
                  <Text style={s.catSubtotalColLabel}>{strings.totalSpent}</Text>
                  <Text style={s.catGrandTotalValue}>{fmtKip(grandSpentLak)}</Text>
                </View>
                <View style={s.catSubtotalRow}>
                  <Text style={s.catSubtotalColLabel}>{strings.remaining}</Text>
                  <Text
                    style={[
                      s.catGrandTotalValue,
                      { color: grandRemainingLak < 0 ? colors.destructive : colors.success },
                    ]}
                  >
                    {fmtKip(grandRemainingLak)}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </View>
      )}

      {summary.advanceCashRecords && summary.advanceCashRecords.length > 0 && (
        <View style={s.card}>
          <Text style={s.sectionTitle}>{strings.advanceCashTitle}</Text>
          {[...summary.advanceCashRecords]
            .sort((a, b) => {
              const dateDiff =
                parseLocalDate(a.givenAt).getTime() - parseLocalDate(b.givenAt).getTime();
              if (dateDiff !== 0) return dateDiff;
              return (a.currency ?? "").localeCompare(b.currency ?? "");
            })
            .map((rec, i) => {
            const isExpanded = expandedIds.has(rec.id);
            return (
              <View key={rec.id}>
                {i > 0 && <View style={s.divider} />}
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => toggleExpand(rec.id)}
                  style={s.advanceRow}
                  accessibilityRole="button"
                  accessibilityLabel={strings.advanceAccessibility(rec.givenByName ?? "—", formatAmount(rec.amountLak))}
                  accessibilityState={{ expanded: isExpanded }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.advanceGivenBy}>
                      {rec.givenByName ?? "—"}
                    </Text>
                    <Text style={s.advanceDate}>
                      {formatLocalDate(rec.givenAt)}
                    </Text>
                  </View>
                  <View style={s.advanceSummaryRight}>
                    <Text style={s.advanceLak}>
                      ₭ {formatAmount(rec.amountLak)}
                    </Text>
                    <AnimatedChevron expanded={isExpanded} size={16} color={colors.mutedForeground} />
                  </View>
                </TouchableOpacity>

                <CollapsiblePanel visible={isExpanded} style={s.advanceDetailWrapper}>
                  <View style={s.advanceDetail}>
                    <View style={s.detailRow}>
                      <Text style={s.detailLabel}>{strings.dateLabel}</Text>
                      <Text style={s.detailValue}>
                        {formatLocalDate(rec.givenAt)}
                      </Text>
                    </View>
                    <View style={s.detailRow}>
                      <Text style={s.detailLabel}>{strings.givenByLabel}</Text>
                      <Text style={s.detailValue}>{rec.givenByName ?? "—"}</Text>
                    </View>
                    <View style={s.detailRow}>
                      <Text style={s.detailLabel}>{strings.currencyLabel}</Text>
                      <Text style={s.detailValue}>{rec.currency}</Text>
                    </View>
                    <View style={s.detailRow}>
                      <Text style={s.detailLabel}>{strings.amountLabel}</Text>
                      <Text style={s.detailValue}>
                        {getCurrencySymbol(rec.currency)}{formatAmountDecimals(rec.amount, rec.currency)} {rec.currency}
                      </Text>
                    </View>
                    {rec.currency !== "LAK" && (
                      <View style={s.detailRow}>
                        <Text style={s.detailLabel}>{strings.exchangeRateLabel}</Text>
                        <Text style={s.detailValue}>
                          1 {rec.currency} = ₭ {formatAmount(rec.exchangeRate)}
                        </Text>
                      </View>
                    )}
                    <View style={s.detailRow}>
                      <Text style={s.detailLabel}>{strings.equalsLak}</Text>
                      <Text style={[s.detailValue, s.detailValueBold]}>
                        ₭ {formatAmount(rec.amountLak)}
                      </Text>
                    </View>
                    {rec.note ? (
                      <View style={s.detailNoteRow}>
                        <Text style={s.detailLabel}>{strings.noteLabel}</Text>
                        <Text style={[s.detailValue, s.detailNote]}>{rec.note}</Text>
                      </View>
                    ) : null}
                  </View>
                </CollapsiblePanel>
              </View>
            );
          })}
          {summary.advanceCashRecords.length >= 2 && (() => {
            const groups = summary.advanceCashRecords.reduce<
              Record<string, { amount: number; amountLak: number }>
            >((acc, rec) => {
              if (!acc[rec.currency]) acc[rec.currency] = { amount: 0, amountLak: 0 };
              acc[rec.currency].amount += rec.amount;
              acc[rec.currency].amountLak += rec.amountLak;
              return acc;
            }, {});
            const entries = Object.entries(groups).sort(([a], [b]) => {
              if (a === "LAK") return 1;
              if (b === "LAK") return -1;
              return a.localeCompare(b);
            });
            return (
              <>
                <View style={s.divider} />
                {entries.length >= 2 && entries.map(([cur, totals]) => (
                  <View key={cur}>
                    <View style={s.advanceCurrencyRow}>
                      {cur === "LAK" ? (
                        <Text style={s.advanceCurrencyLabel}>
                          ₭ {formatAmount(totals.amount)}
                        </Text>
                      ) : (
                        <Text style={s.advanceCurrencyLabel}>
                          {getCurrencySymbol(cur)}{formatAmountDecimals(totals.amount, cur)}
                          {"  →  "}₭ {formatAmount(totals.amountLak)}
                        </Text>
                      )}
                    </View>
                    <View style={s.divider} />
                  </View>
                ))}
                <View style={s.advanceTotalRow}>
                  <Text style={s.advanceTotalLabel}>{strings.totalAll}</Text>
                  <Text style={s.advanceTotalValue}>
                    ₭ {formatAmount(summary.totalAdvanceLak ?? 0)}
                  </Text>
                </View>
              </>
            );
          })()}
          {summary.advanceCashRecords.length >= 2 && (
            <>
              <View style={s.divider} />
              <View testID="advance-cash-total-row" style={s.advanceTotalRow}>
                <Text style={s.advanceTotalLabel}>{strings.totalAll}</Text>
                <Text testID="advance-cash-total-value" style={s.advanceTotalValue}>
                  ₭ {formatAmount(summary.totalAdvanceLak ?? 0)}
                </Text>
              </View>
            </>
          )}
        </View>
      )}

      {summary.days && summary.days.length > 0 && (
        <View style={s.card}>
          <Text style={s.sectionTitle}>{strings.daySummaryTitle}</Text>
          {summary.days.map((day, i) => {
            const isDayExpanded = expandedDays.has(day.dayNumber);
            const activeCategory = dayActiveCategory.get(day.dayNumber) ?? null;
            const visibleExpenses = activeCategory
              ? day.expenses.filter((exp) => (exp.categoryName ?? strings.other) === activeCategory)
              : day.expenses;
            return (
              <View key={day.dayNumber} testID={`summary-day-${day.dayNumber}`}>
                {i > 0 && <View style={s.divider} />}
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => toggleDay(day.dayNumber)}
                  style={s.dayRow}
                  accessibilityRole="button"
                  accessibilityLabel={strings.dayAccessibility(day.dayNumber === 0 ? strings.prepaidLabel : strings.dayLabel(day.dayNumber), day.date, Math.round(day.totalLak).toLocaleString("en-US"))}
                  accessibilityState={{ expanded: isDayExpanded }}
                  testID={`day-toggle-${day.dayNumber}`}
                >
                  <Text style={s.dayLabel}>{day.dayNumber === 0 ? strings.prepaidLabel : strings.dayLabel(day.dayNumber)}</Text>
                  <Text style={s.dayDate}>{day.date}</Text>
                  {day.expenses.length > 0 && (() => {
                    const totals = day.expenses.reduce<Record<string, number>>((acc, exp) => {
                      const k = exp.categoryName ?? strings.other;
                      acc[k] = (acc[k] ?? 0) + exp.amountLak;
                      return acc;
                    }, {});
                    const top = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => name);
                    return (
                      <View style={s.dayCategoryChips}>
                        {top.map((name) => {
                          const isActive = activeCategory === name;
                          return (
                            <TouchableOpacity
                              key={name}
                              onPress={(e) => { e.stopPropagation(); toggleDayCategory(day.dayNumber, name); }}
                              activeOpacity={0.7}
                              accessibilityRole="button"
                              accessibilityState={{ selected: isActive }}
                              accessibilityLabel={strings.categoryA11y(name)}
                              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                            >
                              <Text
                                style={[s.dayCategoryChip, isActive && s.dayCategoryChipActive]}
                                numberOfLines={1}
                              >
                                {name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    );
                  })()}
                  <View style={s.dayRight}>
                    {day.expenses.length > 0 && (
                      <Text style={s.dayCount}>{strings.itemCount(day.expenses.length)}</Text>
                    )}
                    <Text style={s.dayAmount}>
                      ₭ {Math.round(day.totalLak).toLocaleString("en-US")}
                    </Text>
                    <AnimatedChevron expanded={isDayExpanded} size={14} color={colors.mutedForeground} />
                  </View>
                </TouchableOpacity>

                {isDayExpanded && (
                  <View style={s.dayExpenseList}>
                    {day.expenses.length > 0 && (() => {
                      const CAT_COLORS = ["#E5FF00","#3B82F6","#8B5CF6","#10B981","#F59E0B","#EF4444","#06B6D4","#F97316"];
                      const totals = day.expenses.reduce<Record<string, number>>((acc, exp) => {
                        const k = exp.categoryName ?? strings.other;
                        acc[k] = (acc[k] ?? 0) + exp.amountLak;
                        return acc;
                      }, {});
                      const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]);
                      const total = sorted.reduce((s, [, v]) => s + v, 0);
                      if (total === 0) return null;
                      return (
                        <View style={s.dayCatChart} accessibilityLabel={strings.categoryChartA11y}>
                          <View style={s.dayCatBar}>
                            {sorted.map(([name, val], i) => (
                              <View
                                key={name}
                                style={[s.dayCatBarSegment, { flex: val / total, backgroundColor: CAT_COLORS[i % CAT_COLORS.length] }]}
                                accessibilityLabel={`${name} ${Math.round((val / total) * 100)}%`}
                              />
                            ))}
                          </View>
                          <View style={s.dayCatLegend}>
                            {sorted.map(([name, val], i) => (
                              <View key={name} style={s.dayCatLegendItem}>
                                <View style={[s.dayCatLegendDot, { backgroundColor: CAT_COLORS[i % CAT_COLORS.length] }]} />
                                <Text style={s.dayCatLegendText} numberOfLines={1}>{name}</Text>
                                <Text style={s.dayCatLegendPct}>{Math.round((val / total) * 100)}%</Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      );
                    })()}
                    {activeCategory && (
                      <View style={s.dayCategoryFilterBanner}>
                        <Text style={s.dayCategoryFilterLabel}>{strings.filterLabel}</Text>
                        <Text style={s.dayCategoryFilterValue}>{activeCategory}</Text>
                        <TouchableOpacity
                          onPress={() => setDayActiveCategory((prev) => { const next = new Map(prev); next.delete(day.dayNumber); return next; })}
                          accessibilityRole="button"
                          accessibilityLabel={strings.clearFilterA11y}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          style={s.dayCategoryFilterClear}
                        >
                          <Text style={s.dayCategoryFilterClearText}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    {visibleExpenses.length === 0 ? (
                      <Text style={s.dayNoExpenses}>{strings.noExpenses}</Text>
                    ) : (
                      visibleExpenses.map((exp, ei) => (
                        <Swipeable
                          key={exp.id}
                          enabled={!isCleared}
                          renderRightActions={() => (
                            <TouchableOpacity
                              style={s.swipeDeleteAction}
                              onPress={() => handleDeletePress(exp as unknown as Expense)}
                              disabled={deletingExpenseId === exp.id}
                              accessibilityRole="button"
                              accessibilityLabel={strings.deleteA11y(exp.description)}
                            >
                              <Text style={s.swipeDeleteText}>{strings.delete}</Text>
                            </TouchableOpacity>
                          )}
                        >
                          <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => setEditingExpense(exp as unknown as Expense)}
                            style={[s.dayExpenseRow, ei > 0 && s.dayExpenseRowBorder, deletingExpenseId === exp.id && s.dayExpenseRowDeleting]}
                            disabled={deletingExpenseId === exp.id}
                            accessibilityRole="button"
                            accessibilityLabel={strings.editA11y(exp.description)}
                          >
                            <View style={s.dayExpenseLeft}>
                              <Text style={s.dayExpenseCat}>
                                {exp.categoryName ?? strings.noCategory}
                              </Text>
                              <Text style={s.dayExpenseDesc} numberOfLines={1}>
                                {exp.description}
                              </Text>
                              {(() => {
                                const recordedByLabel = formatRecordedBy(
                                  exp.recordedByUser?.name ?? exp.recordedBy,
                                  exp.recordedByUser?.userId,
                                  trip?.participants
                                );
                                return recordedByLabel ? (
                                  <Text
                                    style={s.dayExpenseRecordedBy}
                                    numberOfLines={1}
                                    testID={`summary-expense-recorded-by-${exp.id}`}
                                  >
                                    {strings.recordedBy(recordedByLabel)}
                                  </Text>
                                ) : null;
                              })()}
                            </View>
                            <View style={s.dayExpenseRight}>
                              <Text style={s.dayExpenseAmount}>
                                {getCurrencySymbol(exp.currency)}{formatAmountDecimals(exp.amountPaid, exp.currency)} {exp.currency}
                              </Text>
                              {exp.currency !== "LAK" && (
                                <Text style={s.dayExpenseLak}>
                                  ≈ ₭ {Math.round(exp.amountLak).toLocaleString("en-US")}
                                </Text>
                              )}
                            </View>
                            {deletingExpenseId === exp.id ? (
                              <ActivityIndicator size="small" color={colors.mutedForeground} style={s.dayExpenseDeleteSpinner} />
                            ) : (
                              <Text style={s.dayExpenseChevron}>›</Text>
                            )}
                          </TouchableOpacity>
                        </Swipeable>
                      ))
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
    {editingExpense && trip && (
      <AddExpenseSheet
        visible={true}
        trip={trip}
        expense={editingExpense}
        onClose={() => setEditingExpense(null)}
      />
    )}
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
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
    },
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
      marginBottom: 16,
    },
    row: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 8,
    },
    rowLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 14,
      color: colors.mutedForeground,
    },
    rowValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    divider: { height: 1, backgroundColor: colors.border },
    balanceBadge: {
      alignSelf: "flex-end",
      marginTop: 12,
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 2,
      borderWidth: 1,
    },
    balanceText: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
    },
    settlementBlock: {
      marginTop: 4,
    },
    settlementStoredBlock: {
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    negativeWarning: {
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 6,
    },
    negativeWarningText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.warning,
      flex: 1,
    },
    settlementGroupLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 4,
    },
    catHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-end",
      marginBottom: 2,
    },
    catNameWrap: {
      flex: 1,
      paddingRight: 8,
    },
    catName: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    catSubItem: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    catAmount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    catAmountWrap: {
      alignItems: "flex-end",
    },
    catAmountSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 1,
    },
    catMetaRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      marginBottom: 6,
    },
    catBudget: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      flex: 1,
      paddingRight: 8,
    },
    catRemainingWrap: {
      alignItems: "flex-end",
    },
    catRemaining: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
    },
    catRemainingSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 1,
    },
    catFooter: {
      marginTop: 4,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 12,
    },
    catSubtotalBlock: {
      marginBottom: 12,
    },
    catSubtotalLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.foreground,
      textTransform: "uppercase",
      marginBottom: 4,
    },
    catSubtotalRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      paddingVertical: 2,
    },
    catSubtotalColLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      flex: 1,
      paddingRight: 8,
    },
    catSubtotalColValue: {
      alignItems: "flex-end",
    },
    catSubtotalValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 12,
      color: colors.foreground,
    },
    catSubtotalValueSub: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 1,
    },
    catGrandTotalBlock: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 10,
    },
    catGrandTotalLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
      textTransform: "uppercase",
      marginBottom: 4,
    },
    catGrandTotalValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    progressBg: {
      height: 4,
      backgroundColor: colors.border,
      borderRadius: 2,
      overflow: "hidden",
    },
    progressFill: {
      height: 4,
      borderRadius: 2,
    },
    overText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.destructive,
      marginTop: 3,
    },
    dailyRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 8,
      paddingHorizontal: 6,
      borderRadius: 6,
    },
    dailyLeft: {
      flex: 1,
    },
    dailyDayLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.foreground,
    },
    dailyDate: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 1,
    },
    dailyRight: {
      alignItems: "flex-end",
    },
    dailyAmount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    dailyOverBadge: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 10,
      color: colors.destructive,
      marginTop: 2,
    },
    dayRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 10,
      gap: 8,
    },
    dayLabel: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 13,
      color: colors.mutedForeground,
      width: 72,
    },
    dayDate: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      flex: 1,
    },
    dayRight: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    dayCount: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    dayCategoryChips: {
      flexDirection: "row",
      gap: 4,
      alignItems: "center",
    },
    dayCategoryChip: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 9,
      color: colors.mutedForeground,
      backgroundColor: colors.muted,
      paddingHorizontal: 5,
      paddingVertical: 2,
      borderRadius: 4,
      overflow: "hidden",
      maxWidth: 56,
    },
    dayCategoryChipActive: {
      color: colors.primary,
      backgroundColor: `${colors.primary}22`,
      borderWidth: 1,
      borderColor: `${colors.primary}55`,
    },
    dayCategoryFilterBanner: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: 4,
      gap: 4,
    },
    dayCategoryFilterLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      color: colors.mutedForeground,
    },
    dayCategoryFilterValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 10,
      color: colors.primary,
      backgroundColor: `${colors.primary}18`,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
      overflow: "hidden",
    },
    dayCategoryFilterClear: {
      marginLeft: "auto" as unknown as number,
    },
    dayCategoryFilterClearText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
    },
    dayAmount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    dayCatChart: {
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      marginBottom: 4,
    },
    dayCatBar: {
      flexDirection: "row",
      height: 6,
      borderRadius: 3,
      overflow: "hidden",
      gap: 1,
    },
    dayCatBarSegment: {
      height: "100%",
    },
    dayCatLegend: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginTop: 6,
    },
    dayCatLegendItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    dayCatLegendDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    dayCatLegendText: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 9,
      color: colors.mutedForeground,
      maxWidth: 60,
    },
    dayCatLegendPct: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 9,
      color: colors.mutedForeground,
      opacity: 0.6,
    },
    dayExpenseList: {
      backgroundColor: colors.muted,
      borderRadius: colors.radius / 2,
      paddingHorizontal: 12,
      paddingVertical: 4,
      marginBottom: 4,
    },
    dayNoExpenses: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
      paddingVertical: 8,
      textAlign: "center",
    },
    dayExpenseRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      paddingVertical: 8,
      backgroundColor: colors.card,
    },
    dayExpenseRowBorder: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    dayExpenseRowDeleting: {
      opacity: 0.4,
    },
    dayExpenseDeleteSpinner: {
      marginLeft: 4,
      alignSelf: "center",
    },
    dayExpenseLeft: {
      flex: 1,
      paddingRight: 8,
    },
    dayExpenseCat: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 12,
      color: colors.mutedForeground,
      marginBottom: 2,
    },
    dayExpenseDesc: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.foreground,
    },
    dayExpenseRecordedBy: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 10,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    dayExpenseRight: {
      alignItems: "flex-end",
    },
    dayExpenseChevron: {
      fontSize: 16,
      color: colors.mutedForeground,
      opacity: 0.5,
      marginLeft: 4,
      alignSelf: "center",
    },
    swipeDeleteAction: {
      backgroundColor: "#EF4444",
      justifyContent: "center",
      alignItems: "center",
      width: 80,
    },
    swipeDeleteText: {
      color: "#FFFFFF",
      fontFamily: "NotoSansLao_600SemiBold",
      fontSize: 14,
    },
    dayExpenseAmount: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 13,
      color: colors.foreground,
    },
    dayExpenseLak: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 11,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    advanceRow: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 10,
      gap: 12,
    },
    advanceSummaryRight: {
      alignItems: "flex-end",
      flexDirection: "row",
      gap: 6,
      alignSelf: "center",
    },
    advanceGivenBy: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 14,
      color: colors.foreground,
    },
    advanceDate: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    advanceLak: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    advanceDetailWrapper: {
      marginBottom: 4,
    },
    advanceDetail: {
      backgroundColor: colors.muted,
      borderRadius: colors.radius / 2,
      padding: 12,
      gap: 8,
    },
    detailRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
    },
    detailNoteRow: {
      flexDirection: "column",
      gap: 4,
    },
    detailLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
      flex: 1,
    },
    detailValue: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.foreground,
      flex: 2,
      textAlign: "right",
    },
    detailValueBold: {
      fontFamily: "NotoSansLao_700Bold",
    },
    detailNote: {
      textAlign: "left",
      fontStyle: "italic",
      flex: 0,
    },
    advanceCurrencyRow: {
      paddingVertical: 8,
      alignItems: "flex-end",
    },
    advanceCurrencyLabel: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 13,
      color: colors.mutedForeground,
    },
    advanceTotalRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 10,
    },
    advanceTotalLabel: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
    advanceTotalValue: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 14,
      color: colors.foreground,
    },
  });
}
