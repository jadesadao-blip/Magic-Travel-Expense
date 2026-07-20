import {
  useListExchangeLogs,
  useDeleteExchangeLog,
  getListExchangeLogsQueryKey,
} from "@workspace/api-client-react";
import type { ExchangeLog, ExchangeLogSummaryItem } from "@workspace/api-client-react";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useNavigation } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { useColors } from "@/hooks/useColors";
import { showConfirm } from "@/utils/alert";
import { ExchangeLogSheet } from "@/components/ExchangeLogSheet";
import { AndroidActionSheet } from "@/components/AndroidActionSheet";
import { useI18n } from "@/i18n";

function formatAmount(amount: number, currency: string): string {
  if (currency === "LAK") {
    return `₭ ${Math.round(amount).toLocaleString("en-US")}`;
  }
  return `${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

function SummaryCard({
  item,
  colors,
}: {
  item: ExchangeLogSummaryItem;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const exchangeLog = useI18n().t.exchangeLog;
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 12,
        minWidth: 140,
      }}
    >
      <Text
        style={{
          fontFamily: "NotoSansLao_400Regular",
          fontSize: 11,
          color: colors.mutedForeground,
          marginBottom: 2,
        }}
      >
        {item.transactionCount} {exchangeLog.transactionLabel}
      </Text>
      <Text
        style={{
          fontFamily: "NotoSansLao_700Bold",
          fontSize: 16,
          color: colors.foreground,
          marginBottom: 2,
        }}
      >
        {formatAmount(item.totalToAmount, item.toCurrency)}
      </Text>
      <Text
        style={{
          fontFamily: "NotoSansLao_400Regular",
          fontSize: 12,
          color: colors.mutedForeground,
        }}
      >
        {exchangeLog.from}{" "}
        {item.totalFromAmount.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}{" "}
        {item.toCurrency === "LAK"
          ? item.toCurrency === "LAK"
            ? exchangeLog.foreignCurrency
            : item.toCurrency
          : item.toCurrency}
      </Text>
    </View>
  );
}

function LogRow({
  log,
  onLongPress,
  isDeleting,
  colors,
}: {
  log: ExchangeLog;
  onLongPress: () => void;
  isDeleting: boolean;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const exchangeLog = useI18n().t.exchangeLog;
  return (
    <Pressable
      style={[
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          opacity: isDeleting ? 0.5 : 1,
        },
      ]}
      onLongPress={isDeleting ? undefined : onLongPress}
      delayLongPress={400}
      disabled={isDeleting}
      testID={`exchange-log-row-${log.id}`}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: colors.radius,
          backgroundColor: colors.accent,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {isDeleting ? (
          <ActivityIndicator size="small" color={colors.primaryText} />
        ) : (
          <Feather name="repeat" size={18} color={colors.primaryText} />
        )}
      </View>

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text
            style={{
              fontFamily: "NotoSansLao_700Bold",
              fontSize: 14,
              color: colors.foreground,
            }}
          >
            {exchangeLog.currencyPair(log.fromCurrency, log.toCurrency)}
          </Text>
          {log.receiptUrl ? (
            <View
              testID={`exchange-log-receipt-badge-${log.id}`}
              style={{
                backgroundColor: colors.accent,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.border,
                width: 20,
                height: 20,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Feather name="camera" size={11} color={colors.primaryText} />
            </View>
          ) : null}
        </View>
        <Text
          style={{
            fontFamily: "NotoSansLao_400Regular",
            fontSize: 12,
            color: colors.mutedForeground,
          }}
        >
          {log.exchangeDate}
          {log.notes ? `  ·  ${log.notes}` : ""}
        </Text>
      </View>

      <View style={{ alignItems: "flex-end" }}>
        <Text
          style={{
            fontFamily: "NotoSansLao_700Bold",
            fontSize: 14,
            color: colors.foreground,
          }}
        >
          {formatAmount(log.toAmount, log.toCurrency)}
        </Text>
        <Text
          style={{
            fontFamily: "NotoSansLao_400Regular",
            fontSize: 11,
            color: colors.mutedForeground,
          }}
        >
          {log.fromAmount.toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}{" "}
          {log.fromCurrency}
        </Text>
      </View>
    </Pressable>
  );
}

export default function ExchangeLogScreen() {
  const colors = useColors();
  const exchangeLog = useI18n().t.exchangeLog;
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { tripId: tripIdParam } = useLocalSearchParams<{ tripId: string }>();
  const tripId = Number(tripIdParam);
  const queryClient = useQueryClient();

  const [sheetVisible, setSheetVisible] = useState(false);
  const [editingLog, setEditingLog] = useState<ExchangeLog | null>(null);
  const [deletingLogId, setDeletingLogId] = useState<number | null>(null);
  const [androidSheet, setAndroidSheet] = useState<{
    visible: boolean;
    log: ExchangeLog | null;
  }>({ visible: false, log: null });

  const {
    data,
    isLoading,
    isRefetching,
    refetch,
  } = useListExchangeLogs(tripId);

  const { mutate: deleteLog } = useDeleteExchangeLog({
    mutation: {
      onSuccess: () => {
        setDeletingLogId(null);
        queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });
      },
      onError: () => {
        setDeletingLogId(null);
        queryClient.invalidateQueries({ queryKey: getListExchangeLogsQueryKey(tripId) });
      },
    },
  });

  useEffect(() => {
    navigation.setOptions({ title: exchangeLog.screenTitle });
  }, [navigation]);

  function handleDeletePress(log: ExchangeLog) {
    showConfirm(
      exchangeLog.deleteConfirmTitle,
      exchangeLog.deleteConfirmMessage(log.fromCurrency, log.toCurrency, log.exchangeDate),
      () => {
        setDeletingLogId(log.id);
        deleteLog({ tripId, logId: log.id });
      },
      { destructive: true, confirmText: exchangeLog.deleteConfirmButton }
    );
  }

  function handleLongPress(log: ExchangeLog) {
    const effectivePlatform =
      typeof globalThis !== "undefined" &&
      (globalThis as unknown as Record<string, string>).__testPlatform
        ? (globalThis as unknown as Record<string, string>).__testPlatform
        : Platform.OS;

    if (effectivePlatform === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: exchangeLog.currencyPair(log.fromCurrency, log.toCurrency),
          options: exchangeLog.iosActionOptions,
          cancelButtonIndex: 0,
          destructiveButtonIndex: 2,
        },
        (buttonIndex) => {
          if (buttonIndex === 1) setEditingLog(log);
          else if (buttonIndex === 2) handleDeletePress(log);
        }
      );
    } else if (effectivePlatform === "android") {
      setAndroidSheet({ visible: true, log });
    } else {
      const wantDelete = Platform.OS === "web"
        ? window.confirm(exchangeLog.webDeleteConfirm(log.fromCurrency, log.toCurrency))
        : false;
      if (wantDelete) {
        handleDeletePress(log);
      }
    }
  }

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const s = makeStyles(colors);

  if (isLoading) {
    return (
      <View style={s.center}>
        <ActivityIndicator color={colors.primaryText} size="large" />
      </View>
    );
  }

  const logs = data?.logs ?? [];
  const summary = data?.summary ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottomPad + 100 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refetch}
            tintColor={colors.primaryText}
          />
        }
      >
        {summary.length > 0 && (
          <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 }}>
            <Text style={s.sectionTitle}>{exchangeLog.summaryTitle}</Text>
            <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {summary.map((item) => (
                  <SummaryCard key={item.toCurrency} item={item} colors={colors} />
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        <View style={{ paddingHorizontal: 16, paddingTop: summary.length > 0 ? 16 : 16 }}>
          <Text style={s.sectionTitle}>{exchangeLog.allTransactionsTitle}</Text>

          {logs.length === 0 ? (
            <View style={s.empty}>
              <Feather name="repeat" size={36} color={colors.mutedForeground} />
              <Text style={s.emptyTitle}>{exchangeLog.emptyTitle}</Text>
              <Text style={s.emptyHint}>{exchangeLog.emptyHint}</Text>
            </View>
          ) : (
            logs.map((log) => (
              <LogRow
                key={log.id}
                log={log}
                onLongPress={() => handleLongPress(log)}
                isDeleting={deletingLogId === log.id}
                colors={colors}
              />
            ))
          )}
        </View>
      </ScrollView>

      <Pressable
        testID="add-exchange-log-fab"
        style={({ pressed }) => [s.fab, pressed && { opacity: 0.85 }]}
        onPress={() => setSheetVisible(true)}
      >
        <Feather name="plus" size={22} color={colors.primaryForeground} />
        <Text style={s.fabText}>{exchangeLog.addButton}</Text>
      </Pressable>

      {sheetVisible && (
        <ExchangeLogSheet
          visible
          tripId={tripId}
          onClose={() => setSheetVisible(false)}
        />
      )}

      {editingLog && (
        <ExchangeLogSheet
          visible
          tripId={tripId}
          log={editingLog}
          onClose={() => setEditingLog(null)}
        />
      )}

      <AndroidActionSheet
        visible={androidSheet.visible}
        title={
          androidSheet.log
            ? exchangeLog.currencyPair(androidSheet.log.fromCurrency, androidSheet.log.toCurrency)
            : undefined
        }
        options={exchangeLog.androidActionOptions}
        cancelButtonIndex={2}
        destructiveButtonIndex={1}
        onPress={(index) => {
          const log = androidSheet.log;
          setAndroidSheet({ visible: false, log: null });
          if (!log) return;
          if (index === 0) setEditingLog(log);
          else if (index === 1) handleDeletePress(log);
        }}
      />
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
    sectionTitle: {
      fontFamily: "NotoSansLao_700Bold",
      fontSize: 15,
      color: colors.foreground,
      marginBottom: 12,
    },
    empty: {
      paddingVertical: 48,
      alignItems: "center",
      gap: 8,
    },
    emptyTitle: {
      fontFamily: "NotoSansLao_500Medium",
      fontSize: 15,
      color: colors.mutedForeground,
    },
    emptyHint: {
      fontFamily: "NotoSansLao_400Regular",
      fontSize: 12,
      color: colors.mutedForeground,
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
  });
}
